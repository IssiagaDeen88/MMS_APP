/**
 * Données de démonstration (décisions 0002 et 0003) : BASE DE DÉVELOPPEMENT UNIQUEMENT.
 *
 *   pnpm --filter @micka/api db:seed-demo
 *
 * - Refuse de s'exécuter si NODE_ENV=production ou si la base contient déjà une vente.
 * - Tout passe par les routes de l'API (comme l'écran) : stock, coût moyen, soldes, numéros sans trou,
 *   trésorerie et permissions restent exacts.
 * - 30 jours d'activité : chaque opération est faite « maintenant », puis ses dates sont reculées au
 *   jour et à l'heure voulus (toutes les colonnes de date des lignes qu'elle vient de créer ou modifier).
 * - L'entreprise (nom, NIF, logo…) et le compte administrateur ne sont pas modifiés.
 */
import "./seed-demo-env.js";
import { randomBytes } from "node:crypto";
import request from "supertest";
import { ROLE_TEMPLATES, type PermissionCode } from "@micka/shared";
import { createApp } from "../app.js";
import { env } from "../config/env.js";
import { hashPassword } from "../lib/password.js";
import { prisma } from "../lib/prisma.js";
import { hashRefreshToken, signAccessToken } from "../lib/tokens.js";

const DEMO_PASSWORD = "Micka2026!";
const DAYS = 30;

// ---------------------------------------------------------------------------
// Garde-fous
// ---------------------------------------------------------------------------

async function guard() {
  if (env.NODE_ENV === "production") throw new Error("Refus : NODE_ENV=production. Les données de démonstration ne vont jamais en production.");
  const sales = await prisma.sale.count();
  if (sales > 0) throw new Error(`Refus : la base contient déjà ${sales} vente(s). La démonstration ne s'ajoute pas à des données existantes.`);
  const host = (() => {
    try {
      return new URL(process.env.DATABASE_URL ?? "").host;
    } catch {
      return "?";
    }
  })();
  console.log(`Base visée : ${host}`);
}

// ---------------------------------------------------------------------------
// Hasard reproductible
// ---------------------------------------------------------------------------

let seed = 2026;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
const chance = (p: number) => rand() < p;
const ref = (prefix: string) => `${prefix}-${int(100000, 999999)}`;
const round = (n: number, step = 500) => Math.round(n / step) * step;

// ---------------------------------------------------------------------------
// Appels à l'API au nom d'un utilisateur
// ---------------------------------------------------------------------------

const app = createApp();
interface Actor {
  id: string;
  companyId: string;
  sessionId: string;
  label: string;
}
const seedSessions: string[] = [];

async function actorFor(userId: string, label: string): Promise<Actor> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { companyId: true } });
  const session = await prisma.session.create({
    data: { userId, tokenHash: hashRefreshToken(randomBytes(32).toString("hex")), expiresAt: new Date(Date.now() + 86_400_000), userAgent: "seed-demo" },
  });
  seedSessions.push(session.id);
  return { id: userId, companyId: user.companyId, sessionId: session.id, label };
}

class ApiError extends Error {
  constructor(
    readonly path: string,
    readonly status: number,
    readonly code: string | undefined,
    message: string,
  ) {
    super(`${path} → ${status} ${code ?? ""} ${message}`);
  }
}

type Method = "get" | "post" | "patch" | "put";
async function api<T = any>(actor: Actor, method: Method, path: string, body?: unknown): Promise<T> {
  const { token } = await signAccessToken({ userId: actor.id, companyId: actor.companyId, sessionId: actor.sessionId });
  let req = request(app)[method](path).set("Authorization", `Bearer ${token}`);
  if (body !== undefined) req = req.send(body as object);
  const res = await req;
  if (res.status >= 400) throw new ApiError(path, res.status, res.body?.error?.code, `${res.body?.error?.message ?? ""}${res.body?.error?.details ? ` ${JSON.stringify(res.body.error.details)}` : ""}`);
  return res.body as T;
}

const warnings: string[] = [];
async function attempt<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    warnings.push(`${label} : ${(err as Error).message}`);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Recul des dates
// ---------------------------------------------------------------------------

/** Dates saisies (pas « maintenant ») ou techniques : jamais déplacées. */
const FIXED_COLUMNS = new Set(["expiresAt", "lockedUntil", "lastLoginAt", "invoiceDate", "expenseDate", "dueDate", "dueAt", "expectedAt"]);
// Sessions de caisse : datées à part (cashDates), une fois la journée clôturée. Reculées dès l'ouverture,
// elles seraient vues comme oubliées la veille et fermées par la clôture automatique de 23 h 55.
const FIXED_TABLES = new Set(["_prisma_migrations", "sessions", "cash_sessions"]);
let shiftSql: (since: string, deltaMs: number) => string;
let skewMs = 0;

async function prepareShift() {
  const cols = await prisma.$queryRaw<{ t: string; c: string }[]>`
    SELECT table_name AS "t", column_name AS "c" FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type LIKE 'timestamp%'`;
  const usable = cols.filter((x) => !FIXED_TABLES.has(x.t) && !FIXED_COLUMNS.has(x.c));
  shiftSql = (since, deltaMs) =>
    `DO $$ BEGIN ${usable.map(({ t, c }) => `UPDATE "${t}" SET "${c}" = "${c}" - interval '${deltaMs} milliseconds' WHERE "${c}" >= '${since}';`).join(" ")} END $$;`;
  const [{ now }] = (await prisma.$queryRaw<{ now: Date }[]>`SELECT now() AS "now"`) as [{ now: Date }];
  skewMs = Math.abs(now.getTime() - Date.now());
}

/** Exécute une opération puis recule à `at` tout ce qu'elle a daté « maintenant ». */
async function at<T>(when: Date, fn: () => Promise<T>): Promise<T> {
  const since = new Date(Date.now() - skewMs - 60_000);
  try {
    return await fn();
  } finally {
    const delta = Date.now() - when.getTime();
    if (delta > 0) await prisma.$executeRawUnsafe(shiftSql(since.toISOString().replace("T", " ").replace("Z", ""), delta));
  }
}

/** Heures d'ouverture des sessions de caisse simulées, appliquées par cashDates. */
const openedAtById = new Map<string, Date>();

/** Ouvre une caisse à l'heure simulée `when` (la session elle-même reste datée de maintenant jusqu'à sa clôture). */
async function openCash(actor: Actor, cashRegisterId: string, openingFloat: number, when: Date): Promise<{ id: string } | null> {
  const s = await at(when, () => attempt("Ouverture de caisse", () => api<{ id: string }>(actor, "post", "/api/v1/cash/sessions", { cashRegisterId, openingFloat })));
  if (s) {
    openedAtById.set(s.id, when);
    // Session du jour : déjà dans la bonne journée, elle peut être datée tout de suite.
    if (ymd(when) === ymd(NOW)) await cashDates(s.id, {});
  }
  return s;
}

/** Date une session de caisse : ouverture simulée, et clôture / validation quand elles ont eu lieu. */
async function cashDates(id: string, dates: { closedAt?: Date; validatedAt?: Date }) {
  const openedAt = openedAtById.get(id);
  await prisma.cashSession.update({ where: { id }, data: { ...(openedAt && { openedAt }), ...dates } });
}

const NOW = new Date();
const dayAt = (daysAgo: number, hour: number, minute = 0) => {
  const d = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth(), NOW.getUTCDate() - daysAgo, hour, minute)); // Conakry = UTC
  return d;
};
const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** Aujourd'hui : rien après « maintenant − 20 min ». */
const inPast = (d: Date) => d.getTime() < NOW.getTime() - 20 * 60_000;

// ---------------------------------------------------------------------------
// Données de référence
// ---------------------------------------------------------------------------

type ProductDef = [name: string, category: string, unit: string, purchase: number, sale: number, alert: number, stock: number, weight: number];
const PRODUCTS: ProductDef[] = [
  ["Riz parfumé sac 25 kg", "Alimentation", "Sac", 260000, 285000, 3, 20, 2],
  ["Riz local au kilo", "Alimentation", "Kilogramme", 10500, 12000, 20, 150, 6],
  ["Huile végétale 1 L", "Alimentation", "Litre", 19000, 22000, 10, 60, 5],
  ["Huile végétale bidon 5 L", "Alimentation", "Pièce", 95000, 105000, 4, 15, 2],
  ["Sucre en poudre au kilo", "Alimentation", "Kilogramme", 10000, 12000, 15, 100, 5],
  ["Lait en poudre 400 g", "Alimentation", "Pièce", 30000, 35000, 6, 30, 3],
  ["Spaghetti 500 g", "Alimentation", "Paquet", 4800, 6000, 20, 120, 5],
  ["Tomate concentrée 70 g", "Alimentation", "Pièce", 2300, 3000, 30, 200, 5],
  ["Cubes d'assaisonnement (paquet)", "Alimentation", "Paquet", 8000, 10000, 10, 60, 4],
  ["Oignons au kilo", "Alimentation", "Kilogramme", 6000, 8000, 10, 80, 4],
  ["Eau minérale 1,5 L", "Boissons", "Pièce", 3500, 5000, 24, 150, 7],
  ["Pack d'eau 12 x 0,5 L", "Boissons", "Paquet", 20000, 25000, 5, 30, 2],
  ["Soda cola 33 cl", "Boissons", "Pièce", 4500, 6000, 24, 144, 6],
  ["Soda orange 33 cl", "Boissons", "Pièce", 4500, 6000, 24, 120, 5],
  ["Jus de fruits 25 cl", "Boissons", "Pièce", 2000, 3000, 24, 120, 4],
  ["Boisson maltée 33 cl", "Boissons", "Pièce", 5500, 7000, 12, 72, 3],
  ["Savon de Marseille", "Hygiène et entretien", "Pièce", 3800, 5000, 20, 100, 4],
  ["Lessive en poudre 500 g", "Hygiène et entretien", "Paquet", 12000, 15000, 10, 50, 3],
  ["Eau de Javel 1 L", "Hygiène et entretien", "Litre", 6000, 8000, 10, 40, 2],
  ["Dentifrice 75 ml", "Hygiène et entretien", "Pièce", 7500, 10000, 10, 40, 2],
  ["Papier hygiénique (4 rouleaux)", "Hygiène et entretien", "Paquet", 9000, 12000, 10, 40, 2],
  ["Carte de recharge Orange 10 000", "Téléphonie", "Pièce", 9500, 10000, 20, 100, 4],
  ["Carte de recharge Orange 5 000", "Téléphonie", "Pièce", 4750, 5000, 20, 100, 4],
  ["Carte de recharge MTN 10 000", "Téléphonie", "Pièce", 9500, 10000, 20, 80, 3],
  ["Chargeur USB-C", "Accessoires téléphone", "Pièce", 30000, 45000, 5, 25, 2],
  ["Câble USB", "Accessoires téléphone", "Pièce", 15000, 25000, 8, 40, 2],
  ["Écouteurs filaires", "Accessoires téléphone", "Pièce", 22000, 35000, 5, 20, 1],
  ["Coque de téléphone", "Accessoires téléphone", "Pièce", 18000, 30000, 5, 30, 1],
  ["Batterie externe 10 000 mAh", "Accessoires téléphone", "Pièce", 110000, 150000, 3, 5, 1],
  ["Carte mémoire 32 Go", "Accessoires téléphone", "Pièce", 48000, 70000, 4, 12, 1],
  ["Rame de papier A4", "Fournitures de bureau", "Paquet", 52000, 65000, 5, 30, 2],
  ["Stylo à bille bleu", "Fournitures de bureau", "Pièce", 1200, 2000, 30, 200, 4],
  ["Cahier 100 pages", "Fournitures de bureau", "Pièce", 4000, 6000, 20, 120, 3],
  ["Enveloppe A4", "Fournitures de bureau", "Pièce", 900, 1500, 30, 150, 2],
  ["Chemise cartonnée", "Fournitures de bureau", "Pièce", 1500, 2500, 20, 100, 2],
  ["Cartouche d'encre noire", "Informatique", "Pièce", 190000, 250000, 2, 4, 1],
  ["Clé USB 32 Go", "Informatique", "Pièce", 55000, 80000, 4, 15, 1],
  ["Souris optique USB", "Informatique", "Pièce", 40000, 60000, 3, 10, 1],
  ["Clavier USB", "Informatique", "Pièce", 60000, 90000, 2, 6, 1],
];
/** Produits réapprovisionnés chaque semaine (les autres finissent en stock faible ou en rupture). */
const RESTOCKED = new Set(PRODUCTS.filter((p) => p[7] >= 3).map((p) => p[0]));

const SUPPLIERS = [
  { name: "Grossiste Madina Distribution", phone: "622104512", address: "Marché de Madina, Conakry", cats: ["Alimentation"] },
  { name: "Boissons de Guinée SARL", phone: "624781203", address: "Matoto, Conakry", cats: ["Boissons"] },
  { name: "Hygiène Plus", phone: "628450917", address: "Kaloum, Conakry", cats: ["Hygiène et entretien"] },
  { name: "Télécom Accessoires Conakry", phone: "655302144", address: "Ratoma, Conakry", cats: ["Téléphonie", "Accessoires téléphone", "Informatique"] },
  { name: "Papeterie du Kaloum", phone: "621908833", address: "Avenue de la République, Kaloum", cats: ["Fournitures de bureau"] },
];

const CUSTOMERS: { name: string; phone: string; credit: number; address?: string }[] = [
  { name: "Mamadou Saliou Diallo", phone: "620114587", credit: 1000000, address: "Hamdallaye, Ratoma" },
  { name: "Kadiatou Barry", phone: "621452318", credit: 500000 },
  { name: "Ousmane Camara", phone: "622873041", credit: 0 },
  { name: "Hawa Soumah", phone: "623610294", credit: 300000 },
  { name: "Boubacar Sow", phone: "624098776", credit: 0 },
  { name: "Mariama Bangoura", phone: "625331908", credit: 800000, address: "Kipé, Ratoma" },
  { name: "Ibrahima Kaba", phone: "626745120", credit: 0 },
  { name: "Fanta Kourouma", phone: "627002659", credit: 0 },
  { name: "Thierno Bah", phone: "628519430", credit: 1500000 },
  { name: "Aminata Cissé", phone: "629874312", credit: 0 },
  { name: "Lansana Touré", phone: "655218743", credit: 0 },
  { name: "Djénabou Baldé", phone: "656903127", credit: 400000 },
  { name: "École Les Étoiles de Kipé", phone: "657120458", credit: 2000000, address: "Kipé, Ratoma" },
  { name: "Cabinet Conseil Horizon", phone: "660457812", credit: 1500000, address: "Kaloum, Conakry" },
  { name: "Mohamed Lamine Keïta", phone: "661380925", credit: 0 },
];

const SERVICE_CATALOG: [category: string, name: string, price: number, description?: string][] = [
  ["Bureautique", "Saisie de document (par page)", 10000],
  ["Bureautique", "Création de CV", 50000, "Mise en page et impression de 3 exemplaires."],
  ["Bureautique", "Plastification A4", 10000],
  ["Bureautique", "Reliure de document", 25000],
  ["Bureautique", "Impression de mémoire (relié)", 150000],
  ["Réparation", "Remplacement d'écran de smartphone", 350000],
  ["Réparation", "Changement de batterie de téléphone", 150000],
  ["Réparation", "Réparation de connecteur de charge", 80000],
  ["Informatique", "Installation de Windows et logiciels", 200000],
  ["Informatique", "Dépannage et nettoyage d'ordinateur", 150000],
];

const EXPENSE_CATEGORIES = ["Loyer", "Électricité", "Eau", "Carburant groupe électrogène", "Internet et téléphone", "Transport", "Entretien et réparations", "Salaires", "Fournitures internes"];

// ---------------------------------------------------------------------------
// Installation : rôles, utilisateurs, caisses, catalogue, partenaires
// ---------------------------------------------------------------------------

/** Ajouts au modèle « Caissier » pour la démonstration : ventes à crédit, retours, petites dépenses. */
const CASHIER_EXTRA: PermissionCode[] = ["sales.credit", "sales.cancel", "finance.expense_create"];

async function setup(admin: Actor) {
  // Règles : plafond de remise et seuil de validation des dépenses (seulement s'ils ne sont pas réglés).
  const company = await prisma.company.findUniqueOrThrow({ where: { id: admin.companyId } });
  const rules: Record<string, number> = {};
  if (Number(company.defaultMaxDiscountPct) === 0) rules.defaultMaxDiscountPct = 10;
  if (Number(company.expenseApprovalThreshold) === 0) rules.expenseApprovalThreshold = 500000;
  if (Object.keys(rules).length) await api(admin, "patch", "/api/v1/settings", rules);

  // Rôles (modèles du cahier des charges).
  const roleIds: Record<string, string> = {};
  for (const t of ROLE_TEMPLATES) {
    const existing = await prisma.role.findFirst({ where: { companyId: admin.companyId, name: t.name } });
    // Droits ajoutés au caissier de la démonstration, sauf ceux que le modèle contient déjà (pas de doublon).
    const extra = t.key === "cashier" ? CASHIER_EXTRA.filter((code) => !t.permissions.some((p) => p.code === code)) : [];
    const permissions = [...t.permissions, ...extra.map((code) => ({ code, scope: "all" as const }))];
    roleIds[t.key] = existing?.id ?? (await api(admin, "post", "/api/v1/roles", { name: t.name, description: t.description, permissions })).id;
  }

  // Utilisateurs (mot de passe de démonstration, pas de changement forcé).
  const people: [username: string, fullName: string, role: string][] = [
    ["directeur", "Mamadou Bah", "director"],
    ["commercial", "Fatoumata Diallo", "sales_manager"],
    ["stock", "Ibrahima Camara", "stock_manager"],
    ["caissier1", "Aïssatou Sylla", "cashier"],
    ["caissier2", "Mariama Touré", "cashier"],
    ["technicien", "Sékou Kamano", "service_employee"],
  ];
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const users: Record<string, Actor> = {};
  for (const [username, fullName, role] of people) {
    let user = await prisma.user.findUnique({ where: { username } });
    if (!user) {
      const created = await api(admin, "post", "/api/v1/users", { fullName, username, roleIds: [roleIds[role]] });
      user = await prisma.user.update({ where: { id: created.user.id }, data: { passwordHash, mustChangePassword: false } });
    }
    users[username] = await actorFor(user.id, fullName);
  }

  // Caisses.
  const registers: string[] = [];
  for (const name of ["Caisse 1", "Caisse 2"]) {
    const existing = await prisma.cashRegister.findFirst({ where: { name, branch: { companyId: admin.companyId } } });
    registers.push(existing?.id ?? (await api(admin, "post", "/api/v1/cash-registers", { name })).id);
  }
  // Caisses attribuées : Caisse 1 → caissier 1, Caisse 2 → caissier 2.
  await api(admin, "put", `/api/v1/cash-registers/${registers[0]}/users`, { userIds: [users.caissier1!.id] });
  await api(admin, "put", `/api/v1/cash-registers/${registers[1]}/users`, { userIds: [users.caissier2!.id] });

  // Unités et catégories (réutilisées si elles existent déjà).
  const units = new Map((await prisma.unit.findMany({ where: { companyId: admin.companyId } })).map((u) => [u.name, u.id]));
  if (!units.has("Pièce")) for (const u of (await api(admin, "post", "/api/v1/units/common", {})).units as { name: string; id: string }[]) units.set(u.name, u.id);
  const categories = new Map((await prisma.category.findMany({ where: { companyId: admin.companyId } })).map((c) => [c.name, c.id]));
  for (const name of new Set(PRODUCTS.map((p) => p[1]))) if (!categories.has(name)) categories.set(name, (await api(admin, "post", "/api/v1/categories", { name })).id);

  // Produits avec stock de départ.
  const products = new Map<string, { id: string; def: ProductDef }>();
  for (const def of PRODUCTS) {
    const [name, cat, unit, purchasePrice, salePrice, alertThreshold, stock] = def;
    const existing = await prisma.product.findFirst({ where: { companyId: admin.companyId, name } });
    const id =
      existing?.id ??
      (await api(admin, "post", "/api/v1/products", { name, categoryId: categories.get(cat), unitId: units.get(unit), purchasePrice, salePrice, alertThreshold, initialStock: { quantity: stock, unitCost: purchasePrice } })).id;
    products.set(name, { id, def });
  }

  const suppliers = new Map<string, string>();
  for (const s of SUPPLIERS) suppliers.set(s.name, (await api(admin, "post", "/api/v1/suppliers", { name: s.name, phone: s.phone, address: s.address, allowDuplicatePhone: true })).id);
  const customers: { id: string; name: string; credit: number }[] = [];
  for (const c of CUSTOMERS) customers.push({ id: (await api(admin, "post", "/api/v1/customers", { name: c.name, phone: c.phone, address: c.address, creditLimit: c.credit, allowDuplicatePhone: true })).id, name: c.name, credit: c.credit });

  // Catalogue des services.
  const serviceCategories = new Map<string, string>();
  for (const name of new Set(SERVICE_CATALOG.map((s) => s[0]))) serviceCategories.set(name, (await api(admin, "post", "/api/v1/service-categories", { name })).id);
  const services: { id: string; name: string; price: number }[] = [];
  for (const [cat, name, price, description] of SERVICE_CATALOG) services.push({ id: (await api(admin, "post", "/api/v1/services", { name, categoryId: serviceCategories.get(cat), price, description })).id, name, price });

  // Catégories de dépenses et modes de paiement.
  const expenseCategories = new Map<string, string>();
  for (const name of EXPENSE_CATEGORIES) expenseCategories.set(name, (await api(admin, "post", "/api/v1/finance/expense-categories", { name })).id);
  const methods = Object.fromEntries((await prisma.paymentMethod.findMany({ where: { companyId: admin.companyId, isActive: true } })).map((m) => [m.name, m.id])) as Record<string, string>;

  return { users, registers, products, suppliers, customers, services, expenseCategories, methods };
}

// ---------------------------------------------------------------------------
// Simulation des journées
// ---------------------------------------------------------------------------

async function main() {
  await guard();
  await prepareShift();
  const adminUser = await prisma.user.findFirstOrThrow({ where: { roles: { some: { role: { isSystem: true } } } }, orderBy: { createdAt: "asc" } });
  const admin = await actorFor(adminUser.id, "Administrateur");

  console.log("1/3 Rôles, utilisateurs, caisses, catalogue, clients, fournisseurs…");
  const ctx = await at(dayAt(DAYS + 2, 9), () => setup(admin));
  const { users, registers, products, suppliers, customers, services, expenseCategories, methods } = ctx;
  const mobile = (m: string) => m !== "Espèces";
  const pay = (m: string, amount: number) => ({ paymentMethodId: methods[m]!, amount, ...(mobile(m) && { reference: ref(m === "Virement" ? "VIR" : m === "Chèque" ? "CHQ" : "TX") }) });

  // Stock suivi localement pour ne jamais vendre plus que disponible.
  const stock = new Map<string, number>([...products].map(([name, p]) => [name, p.def[6]]));
  const nameOf = new Map([...products].map(([name, p]) => [p.id, name]));
  const sellable = () => [...products.keys()].filter((n) => (stock.get(n) ?? 0) >= 1);
  const weighted = () => {
    const list = sellable().flatMap((n) => Array(products.get(n)!.def[7]).fill(n) as string[]);
    return pick(list);
  };

  console.log("2/3 Soldes de départ…");
  const OPENING: [string, number][] = [["Espèces", 2000000], ["Orange Money", 1500000], ["MTN MoMo", 800000], ["Virement", 15000000]];
  for (const [m, amount] of OPENING) {
    await at(dayAt(DAYS + 1, 8), () => attempt(`Solde de départ ${m}`, () => api(admin, "post", "/api/v1/finance/adjustments", { paymentMethodId: methods[m], type: "opening_balance", direction: "in", amount, reason: "Argent présent au démarrage" })));
  }

  const soldOnCredit: { saleId: string; customerId: string }[] = [];
  const recentSales: { id: string; seller: Actor; items: { id: string; quantity: number; name: string }[]; daysAgo: number; register: number }[] = [];
  const openOrders: { id: string; status: string; price: number; paid: number; customerId: string | null; createdDaysAgo: number }[] = [];
  let salesCount = 0;

  console.log("3/3 Trente jours d'activité (quelques minutes)…");
  for (let daysAgo = DAYS - 1; daysAgo >= 0; daysAgo--) {
    const day = dayAt(daysAgo, 0);
    const weekday = day.getUTCDay(); // 0 = dimanche
    if (weekday === 0) continue;
    const isToday = daysAgo === 0;
    const label = ymd(day);
    process.stdout.write(`  ${label} `);

    // Ouverture des caisses (Caisse 2 le vendredi et le samedi).
    const cashiers: { actor: Actor; register: string; index: number; session?: string }[] = [{ actor: users.caissier1!, register: registers[0]!, index: 0 }];
    if (weekday === 5 || weekday === 6 || isToday) cashiers.push({ actor: users.caissier2!, register: registers[1]!, index: 1 });
    for (const c of cashiers) {
      const t = dayAt(daysAgo, 8, c.index * 10);
      if (!inPast(t)) continue;
      const s = await openCash(c.actor, c.register, 200000, t);
      c.session = s?.id;
    }
    const active = cashiers.filter((c) => c.session);

    // Ventes du jour, réparties de 8 h 30 à 18 h.
    for (const c of active) {
      const n = weekday === 6 ? int(6, 8) : int(4, 6);
      for (let i = 0; i < n; i++) {
        const minutes = 30 + Math.floor(((i + rand()) / n) * 570);
        const t = dayAt(daysAgo, 8, minutes);
        if (!inPast(t)) break;
        await at(t, async () => {
          const cart = await api(c.actor, "get", "/api/v1/carts/current");
          try {
            const lines = int(1, 3);
            const chosen = new Set<string>();
            let body = cart;
            for (let l = 0; l < lines; l++) {
              const name = weighted();
              if (!name || chosen.has(name)) continue;
              chosen.add(name);
              const qty = Math.min(stock.get(name)!, products.get(name)!.def[4] > 100000 ? 1 : int(1, 3));
              body = await api(c.actor, "post", `/api/v1/carts/${cart.id}/items`, { productId: products.get(name)!.id, quantity: qty });
            }
            if (!body.lines?.length) return;
            const credit = chance(0.08);
            const customer = credit ? pick(customers.filter((x) => x.credit > 0)) : chance(0.25) ? pick(customers) : null;
            if (customer) body = await api(c.actor, "patch", `/api/v1/carts/${cart.id}`, { customerId: customer.id });
            if (chance(0.06)) body = await api(c.actor, "patch", `/api/v1/carts/${cart.id}`, { discount: { type: "percent", value: 5 } });
            const total: number = body.totals.total;
            const method = pick(["Espèces", "Espèces", "Espèces", "Espèces", "Espèces", "Espèces", "Orange Money", "Orange Money", "MTN MoMo"]);
            const paid = credit && customer ? round(total * pick([0, 0.3, 0.5]), 1000) : total;
            const sale = await api(c.actor, "post", `/api/v1/carts/${cart.id}/checkout`, { expectedTotal: total, payments: paid > 0 ? [pay(method, paid)] : [] });
            salesCount++;
            for (const item of sale.items as { productId: string; quantity: number }[]) {
              const name = nameOf.get(item.productId);
              if (name) stock.set(name, stock.get(name)! - Number(item.quantity));
            }
            if (credit && customer) soldOnCredit.push({ saleId: sale.id, customerId: customer.id });
            recentSales.push({ id: sale.id, seller: c.actor, daysAgo, register: c.index, items: (sale.items as { id: string; quantity: number; productId: string }[]).map((x) => ({ id: x.id, quantity: Number(x.quantity), name: nameOf.get(x.productId) ?? "" })) });
          } catch (err) {
            warnings.push(`Vente ${label} : ${(err as Error).message}`);
            await api(c.actor, "post", `/api/v1/carts/${cart.id}/abandon`).catch(() => undefined);
          }
        });
      }
    }

    // Retour ou annulation de temps en temps (vente du jour, même caisse).
    const todays = recentSales.filter((s) => s.daysAgo === daysAgo);
    if (todays.length > 2 && daysAgo % 6 === 3) {
      const s = todays[0]!;
      const item = s.items[0]!;
      const t = dayAt(daysAgo, 17, 10);
      if (inPast(t))
        await at(t, () => attempt("Retour", () => api(s.seller, "post", `/api/v1/sales/${s.id}/returns`, { reason: pick(["Produit défectueux", "Erreur de produit", "Emballage abîmé"]), items: [{ saleItemId: item.id, quantity: 1, restock: chance(0.5) }], refund: { paymentMethodId: methods["Espèces"] } })));
    }
    if (todays.length > 3 && daysAgo % 9 === 4) {
      const s = todays[todays.length - 1]!;
      const t = dayAt(daysAgo, 17, 30);
      if (inPast(t)) await at(t, () => attempt("Annulation", () => api(s.seller, "post", `/api/v1/sales/${s.id}/cancel`, { reason: "Erreur de saisie, vente refaite" })));
    }

    // Règlement de créances par les clients.
    if (daysAgo % 4 === 1 && active.length) {
      for (const debtor of [...new Set(soldOnCredit.map((x) => x.customerId))].slice(0, 2)) {
        const balance = Number((await prisma.customer.findUniqueOrThrow({ where: { id: debtor } })).balance);
        if (balance <= 0) continue;
        const t = dayAt(daysAgo, 16, int(0, 50));
        if (!inPast(t)) continue;
        await at(t, () => attempt("Règlement client", () => api(active[0]!.actor, "post", `/api/v1/customers/${debtor}/payments`, pay(pick(["Espèces", "Orange Money"]), Math.min(balance, round(balance * pick([0.5, 1]), 1000) || balance)))));
      }
    }

    // Devis (Responsable commercial).
    if (daysAgo % 7 === 2) {
      const t = dayAt(daysAgo, 11, 15);
      if (inPast(t))
        await at(t, async () => {
          const cart = await api(users.commercial!, "get", "/api/v1/carts/current");
          await attempt("Devis", async () => {
            for (const name of ["Rame de papier A4", "Stylo à bille bleu", "Cahier 100 pages"]) await api(users.commercial!, "post", `/api/v1/carts/${cart.id}/items`, { productId: products.get(name)!.id, quantity: name === "Rame de papier A4" ? 10 : 50 });
            await api(users.commercial!, "patch", `/api/v1/carts/${cart.id}`, { customerId: customers.find((x) => x.name.startsWith("École"))!.id });
            return api(users.commercial!, "post", `/api/v1/carts/${cart.id}/quote`, { validityDays: 15, note: "Fournitures de la rentrée" });
          });
        });
    }

    // Prestations : nouvelles demandes (créées par l'administrateur, attribuées au technicien).
    if (daysAgo % 2 === 0 || daysAgo <= 2) {
      const t = dayAt(daysAgo, 10, int(0, 50));
      if (inPast(t)) {
        const service = pick(services);
        const customer = chance(0.8) ? pick(customers) : null;
        const order = await at(t, () =>
          attempt("Prestation", () =>
            api(admin, "post", "/api/v1/service-orders", { serviceId: service.id, customerId: customer?.id ?? null, assignedToId: users.technicien!.id, description: pick(["Travail urgent", "Client régulier", "À faire avec soin", "Appeler le client à la fin"]) }),
          ),
        );
        if (order) {
          await prisma.serviceOrder.update({ where: { id: order.id }, data: { dueAt: dayAt(daysAgo - 3, 12) } });
          const o = { id: order.id, status: "PENDING", price: service.price, paid: 0, customerId: customer?.id ?? null, createdDaysAgo: daysAgo };
          openOrders.push(o);
          // Acompte de la moitié, encaissé à la caisse.
          if (active.length && service.price >= 50000 && chance(0.7)) {
            const deposit = round(service.price / 2, 5000);
            const ok = await at(new Date(t.getTime() + 5 * 60_000), () => attempt("Acompte", () => api(active[0]!.actor, "post", `/api/v1/service-orders/${order.id}/payments`, pay("Espèces", deposit))));
            if (ok) o.paid = deposit;
          }
        }
      }
    }
    // Avancement des prestations par le technicien ; livraison avec solde payé (ou à crédit).
    for (const o of openOrders.filter((x) => x.status !== "DELIVERED" && x.status !== "CANCELLED")) {
      if (o.createdDaysAgo === daysAgo || !chance(0.45)) continue;
      const next = o.status === "PENDING" ? "IN_PROGRESS" : o.status === "IN_PROGRESS" ? "DONE" : "DELIVERED";
      const t = dayAt(daysAgo, 14, int(0, 59));
      if (!inPast(t)) continue;
      if (next === "DELIVERED") {
        if (daysAgo <= 4 || chance(0.4)) continue; // quelques prestations restent « Terminé »
        const rest = o.price - o.paid;
        const debt = o.customerId ? Number((await prisma.customer.findUniqueOrThrow({ where: { id: o.customerId } })).balance) : 0;
        const onCredit = o.customerId && customers.find((x) => x.id === o.customerId)!.credit - debt >= rest && chance(0.3);
        if (rest > 0 && !onCredit) {
          if (!active.length) continue;
          const ok = await at(t, () => attempt("Solde de prestation", () => api(active[0]!.actor, "post", `/api/v1/service-orders/${o.id}/payments`, pay(pick(["Espèces", "Orange Money"]), rest))));
          if (!ok) continue;
          o.paid = o.price;
        }
      }
      // Livraison avec un reste à payer (à crédit) : réservée à qui a le droit de vendre à crédit.
      const by = next === "DELIVERED" && o.paid < o.price ? admin : users.technicien!;
      const done = await at(new Date(t.getTime() + 60_000), () => attempt("Statut de prestation", () => api(by, "post", `/api/v1/service-orders/${o.id}/status`, { status: next })));
      if (done) o.status = next;
    }
    // Une prestation annulée : acompte versé le matin, remboursé l'après-midi.
    if (daysAgo === 5 && active.length) {
      const service = services.find((x) => x.name.startsWith("Remplacement d'écran"))!;
      const order = await at(dayAt(daysAgo, 9, 30), () =>
        attempt("Prestation annulée", () => api(admin, "post", "/api/v1/service-orders", { serviceId: service.id, customerId: customers[4]!.id, assignedToId: users.technicien!.id, description: "Écran Samsung A12 cassé" })),
      );
      if (order) {
        await at(dayAt(daysAgo, 9, 35), () => attempt("Acompte", () => api(active[0]!.actor, "post", `/api/v1/service-orders/${order.id}/payments`, pay("Espèces", 100000))));
        // Le remboursement sort d'une caisse ouverte par celui qui annule (Caisse 2, libre ce jour-là).
        const own = await openCash(admin, registers[1]!, 100000, dayAt(daysAgo, 15, 15));
        await at(dayAt(daysAgo, 15, 20), () => attempt("Annulation de prestation", () => api(admin, "post", `/api/v1/service-orders/${order.id}/cancel`, { reason: "Le client a renoncé (pièce trop chère)", refund: { paymentMethodId: methods["Espèces"] } })));
        if (own) {
          const current = await api(admin, "get", "/api/v1/cash/sessions/current");
          const counts = (current.session.methods as { paymentMethodId: string; expected: number }[]).map((m) => ({ paymentMethodId: m.paymentMethodId, declaredAmount: Math.max(0, m.expected) }));
          await at(dayAt(daysAgo, 15, 30), () => attempt("Clôture", () => api(admin, "post", `/api/v1/cash/sessions/${own.id}/close`, { counts })));
          await cashDates(own.id, { closedAt: dayAt(daysAgo, 15, 30) });
        }
      }
    }

    // Achats : commande le lundi, réception le mardi, facture et règlement partiel.
    if (weekday === 1 && daysAgo > 0) {
      for (const s of SUPPLIERS) {
        const lines = [...products].filter(([name, p]) => s.cats.includes(p.def[1]) && RESTOCKED.has(name) && (stock.get(name) ?? 0) < p.def[6] * 0.8);
        if (!lines.length) continue;
        const items = lines.map(([name, p]) => ({ productId: p.id, quantity: Math.max(1, Math.round(p.def[6] - (stock.get(name) ?? 0))), unitCost: p.def[3] }));
        const po = await at(dayAt(daysAgo, 9, 10), () => attempt("Commande fournisseur", () => api(users.stock!, "post", "/api/v1/purchase-orders", { supplierId: suppliers.get(s.name), items })));
        if (!po) continue;
        await at(dayAt(daysAgo, 9, 40), () => attempt("Validation de commande", () => api(admin, "post", `/api/v1/purchase-orders/${po.id}/order`, {})));
        const detail = await api(admin, "get", `/api/v1/purchase-orders/${po.id}`);
        const receipt = await at(dayAt(daysAgo - 1, 10, 0), () =>
          attempt("Réception", () => api(users.stock!, "post", "/api/v1/goods-receipts", { purchaseOrderId: po.id, items: (detail.items as { id: string; quantity: number }[]).map((x) => ({ purchaseOrderItemId: x.id, quantity: Number(x.quantity) })) })),
        );
        if (!receipt) continue;
        for (const [name, p] of lines) stock.set(name, (stock.get(name) ?? 0) + Math.max(1, Math.round(p.def[6] - (stock.get(name) ?? 0))));
        const amount = items.reduce((sum, x) => sum + x.quantity * x.unitCost, 0);
        const invoiceDay = dayAt(daysAgo - 1, 15, 0);
        const invoice = await at(invoiceDay, () =>
          attempt("Facture fournisseur", () =>
            api(admin, "post", "/api/v1/supplier-invoices", { supplierId: suppliers.get(s.name), goodsReceiptId: receipt.id, reference: `F-${int(1000, 9999)}`, invoiceDate: ymd(invoiceDay), dueDate: ymd(dayAt(daysAgo - 15, 0)), amount }),
          ),
        );
        if (invoice && chance(0.75)) {
          const part = chance(0.5) ? amount : round(amount * 0.5, 1000);
          await at(dayAt(daysAgo - 1, 16, 0), () => attempt("Règlement fournisseur", () => api(admin, "post", "/api/v1/supplier-payments", { supplierId: suppliers.get(s.name), supplierInvoiceId: invoice.id, ...pay(pick(["Virement", "Orange Money"]), part) })));
        }
      }
    }

    // Dépenses (administrateur, hors caisse) et transferts.
    const expense = (cat: string, m: string, amount: number, description: string, hour = 12) => {
      const t = dayAt(daysAgo, hour, int(0, 50));
      if (!inPast(t)) return Promise.resolve(null);
      return at(t, () => attempt(`Dépense ${cat}`, () => api(admin, "post", "/api/v1/finance/expenses", { categoryId: expenseCategories.get(cat), ...pay(m, amount), description, expenseDate: ymd(t) })));
    };
    if (daysAgo % 3 === 0) await expense("Carburant groupe électrogène", "Espèces", pick([150000, 200000, 250000]), "Gasoil pour le groupe électrogène");
    if (daysAgo % 5 === 2) await expense("Transport", "Espèces", pick([30000, 50000, 75000]), "Transport de marchandises");
    if (daysAgo % 10 === 5) await expense("Fournitures internes", "Espèces", pick([40000, 60000]), "Fournitures pour le magasin");
    if (day.getUTCDate() === 1 || daysAgo === DAYS - 1) {
      await expense("Loyer", "Virement", 2500000, "Loyer mensuel du local", 10);
      await expense("Internet et téléphone", "Orange Money", 350000, "Abonnement internet mensuel", 11);
    }
    if (day.getUTCDate() === 5) await expense("Électricité", "Orange Money", 450000, "Facture d'électricité");
    if (day.getUTCDate() === 6) await expense("Eau", "Orange Money", 120000, "Facture d'eau");
    if (day.getUTCDate() === 30 || day.getUTCDate() === 31 || (daysAgo === DAYS - 2 && day.getUTCDate() >= 28)) await expense("Salaires", "Virement", 1200000, "Avance sur salaires", 17);
    if (daysAgo === 3) {
      // Dépenses au-delà du seuil, saisies par une caissière : en attente de validation.
      for (const [cat, amount, description] of [["Entretien et réparations", 750000, "Réparation du climatiseur"], ["Fournitures internes", 1800000, "Achat d'une imprimante laser"]] as const) {
        const t = dayAt(daysAgo, 13, int(0, 50));
        await at(t, () => attempt("Dépense à valider", () => api(users.caissier1!, "post", "/api/v1/finance/expenses", { categoryId: expenseCategories.get(cat), ...pay("Virement", amount), description, expenseDate: ymd(t) })));
      }
    }
    if (daysAgo % 8 === 3) {
      const t = dayAt(daysAgo, 12, 30);
      if (inPast(t)) await at(t, () => attempt("Transfert", () => api(admin, "post", "/api/v1/finance/transfers", { fromPaymentMethodId: methods["Orange Money"], toPaymentMethodId: methods["Espèces"], amount: 300000, reference: ref("RET"), note: "Retrait Orange Money" })));
    }

    // Clôture le soir (petits écarts parfois) et validation par l'administrateur. Aujourd'hui : caisses ouvertes.
    if (!isToday) {
      for (const c of active) {
        const current = await api(c.actor, "get", "/api/v1/cash/sessions/current");
        const diff = chance(0.15) ? pick([-5000, -2000, 1000]) : 0;
        const counts = (current.session.methods as { paymentMethodId: string; name: string; expected: number }[]).map((m) => ({ paymentMethodId: m.paymentMethodId, declaredAmount: Math.max(0, m.expected + (m.name === "Espèces" ? diff : 0)) }));
        const closedAt = dayAt(daysAgo, 18, 30 + c.index * 5);
        await at(closedAt, () => attempt("Clôture", () => api(c.actor, "post", `/api/v1/cash/sessions/${c.session}/close`, { counts, ...(diff !== 0 && { note: diff < 0 ? "Manque constaté au comptage" : "Surplus constaté au comptage" }) })));
        // Sans écart, la clôture est validée d'office ; avec un écart, le responsable la valide.
        const status = (await prisma.cashSession.findUnique({ where: { id: c.session! }, select: { status: true } }))?.status;
        const validatedAt = dayAt(daysAgo, 19, c.index * 5);
        if (status === "CLOSED") await at(validatedAt, () => attempt("Validation de clôture", () => api(admin, "post", `/api/v1/cash/sessions/${c.session}/validate`, { note: "Écart accepté" })));
        // Sans écart, la clôture vaut validation : même heure.
        const after = await prisma.cashSession.findUnique({ where: { id: c.session! }, select: { validatedAt: true } });
        await cashDates(c.session!, { closedAt, ...(after?.validatedAt && { validatedAt: status === "CLOSED" ? validatedAt : closedAt }) });
      }
    }
    process.stdout.write(`✓ (${salesCount} ventes)\n`);
  }

  await prisma.session.updateMany({ where: { id: { in: seedSessions } }, data: { revokedAt: new Date() } });

  console.log(`\nTerminé : ${salesCount} ventes, ${openOrders.length} prestations.`);
  console.log(`Comptes de démonstration (mot de passe « ${DEMO_PASSWORD} ») : directeur, commercial, stock, caissier1, caissier2, technicien.`);
  if (warnings.length) {
    console.log(`\n${warnings.length} opération(s) refusée(s) par les règles (normal en petit nombre) :`);
    for (const w of warnings.slice(0, 40)) console.log(`  - ${w}`);
  }
}

main()
  .catch(async (err) => {
    console.error(`\n${(err as Error).message}`);
    await prisma.session.updateMany({ where: { id: { in: seedSessions } }, data: { revokedAt: new Date() } }).catch(() => undefined);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
