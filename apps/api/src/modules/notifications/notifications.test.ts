import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { purgeOldNotifications } from "../../lib/notifications.js";
import { autoCloseExpiredSessions } from "../cash/cash-auto-close.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Notifications : déclencheurs, destinataires (permissions), anti-doublon, lecture, nettoyage. */

const app = createApp();
let admin: string;
let adminId: string;
let registerId: string;
let methods: Record<string, string>;

const call = (token: string) => ({
  get: (p: string) => request(app).get(p).set("Authorization", token),
  post: (p: string) => request(app).post(p).set("Authorization", token),
  patch: (p: string) => request(app).patch(p).set("Authorization", token),
});
const CASHIER = ["sales.create", "sales.view", "sales.cancel", "cash.open_close", "cash.collect", "cash.view"] as const;
const typesOf = async (userId: string) =>
  (await prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" } })).map((n) => n.type);
const userId = async (username: string) => (await prisma.user.findUniqueOrThrow({ where: { username } })).id;

async function product(name: string, quantity: number, alertThreshold: number) {
  return (await call(admin).post("/api/v1/products").send({ name, salePrice: 1000, purchasePrice: 700, alertThreshold, initialStock: { quantity, unitCost: 700 } })).body.id as string;
}
async function sell(token: string, productId: string, quantity: number) {
  const cart = (await call(token).post(`/api/v1/carts/${(await call(token).get("/api/v1/carts/current")).body.id}/items`).send({ productId, quantity })).body;
  const res = await call(token).post(`/api/v1/carts/${cart.id}/checkout`).send({ expectedTotal: cart.totals.total, payments: [{ paymentMethodId: methods["Espèces"], amount: cart.totals.total }] });
  expect(res.status).toBe(201);
  return res.body;
}

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  adminId = user.id;
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  const branch = await prisma.branch.findFirstOrThrow();
  registerId = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } })).id;
  methods = Object.fromEntries((await prisma.paymentMethod.findMany({ where: { companyId: user.companyId } })).map((m) => [m.name, m.id]));
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Notifications : déclencheurs et destinataires", () => {
  it("stock faible puis rupture : aux acheteurs (permission retirée = pas de notification), sans doublon tant que non lue", async () => {
    await createUser({ username: "vendeur", permissions: [...CASHIER] });
    await createUser({ username: "acheteur", permissions: ["purchases.view", "purchases.create"] });
    const retire = await createUser({ username: "retire", permissions: ["purchases.view", "purchases.create"] });
    await prisma.userPermissionOverride.create({ data: { userId: retire.id, permission: "purchases.create", granted: false } });
    const vendeur = await bearerFor(app, "vendeur", "Utilisateur2026");
    await call(vendeur).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId });

    const riz = await product("Riz 25 kg", 7, 5);
    await sell(vendeur, riz, 1); // 6 : encore au-dessus du seuil
    expect(await typesOf(await userId("acheteur"))).toEqual([]);
    await sell(vendeur, riz, 2); // 4 : sous le seuil
    await sell(vendeur, riz, 1); // 3 : déjà sous le seuil, pas de nouvelle alerte
    await sell(vendeur, riz, 3); // 0 : rupture
    expect(await typesOf(await userId("acheteur"))).toEqual(["stock_low", "stock_out"]);
    expect(await typesOf(adminId)).toEqual(["stock_low", "stock_out"]);
    expect(await typesOf(await userId("vendeur"))).toEqual([]);
    expect(await typesOf(retire.id)).toEqual([]);

    const out = await prisma.notification.findFirstOrThrow({ where: { userId: adminId, type: "stock_out" } });
    expect(out).toMatchObject({ title: "Rupture : Riz 25 kg", link: `/produits/${riz}` });
    const low = await prisma.notification.findFirstOrThrow({ where: { userId: adminId, type: "stock_low" } });
    expect(low.body).toBe("Il reste 4 (seuil d'alerte : 5).");

    // Réapprovisionné puis de nouveau en rupture : la première alerte n'est pas lue → pas de doublon.
    await call(admin).post("/api/v1/stock/entries").send({ productId: riz, quantity: 2, unitCost: 700, reason: "Achat" });
    await sell(vendeur, riz, 2);
    expect((await typesOf(adminId)).filter((t) => t === "stock_out")).toHaveLength(1);
  });

  it("commande passée, nouvelle prestation, attribution, paiement : bonnes personnes, jamais l'auteur", async () => {
    const magasinier = await createUser({ username: "magasinier", permissions: ["purchases.view", "purchases.receive"] });
    const tech = await createUser({ username: "tech", permissions: ["services.view", "services.update"] });
    const chef = await createUser({ username: "chef", permissions: ["services.view", "services.assign"] });
    const comptable = await createUser({ username: "comptable", permissions: ["finance.view"] });

    const riz = await product("Riz 25 kg", 10, 0);
    const supplierId = (await call(admin).post("/api/v1/suppliers").send({ name: "Grossiste" })).body.id;
    const order = (await call(admin).post("/api/v1/purchase-orders").send({ supplierId, items: [{ productId: riz, quantity: 5, unitCost: 700 }] })).body;
    await call(admin).post(`/api/v1/purchase-orders/${order.id}/order`);
    expect(await typesOf(magasinier.id)).toEqual(["purchase_order"]);
    expect(await typesOf(adminId)).toEqual([]);

    const serviceId = (await call(admin).post("/api/v1/services").send({ name: "Réparation écran", price: 50000 })).body.id;
    const assigned = (await call(admin).post("/api/v1/service-orders").send({ serviceId, assignedToId: tech.id })).body;
    const free = (await call(admin).post("/api/v1/service-orders").send({ serviceId })).body;
    expect(await typesOf(tech.id)).toEqual(["service_order"]);
    expect(await typesOf(chef.id)).toEqual(["service_order"]); // la prestation sans employé
    await call(admin).post(`/api/v1/service-orders/${free.id}/assign`).send({ assignedToId: tech.id });
    expect(await typesOf(tech.id)).toEqual(["service_order", "service_assigned"]);
    const n = await prisma.notification.findFirstOrThrow({ where: { userId: tech.id, type: "service_order" } });
    expect(n.link).toBe(`/services/prestations/${assigned.id}`);

    await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId });
    expect((await call(admin).post(`/api/v1/service-orders/${assigned.id}/payments`).send({ amount: 20000, paymentMethodId: methods["Espèces"] })).status).toBe(201);
    const paid = await prisma.notification.findFirstOrThrow({ where: { userId: comptable.id, type: "payment" } });
    expect(paid.title).toContain(assigned.number);
    expect(await typesOf(adminId)).toEqual([]);
  });

  it("dépense à valider, clôture avec écart important, annulations répétées : aux validateurs et administrateurs", async () => {
    await prisma.company.updateMany({ data: { expenseApprovalThreshold: 100000 } });
    expect((await call(admin).patch("/api/v1/settings").send({ cancellationAlertCount: 2, cashDifferenceAlert: 50000 })).status).toBe(200);
    expect((await call(admin).get("/api/v1/settings")).body).toMatchObject({ cancellationAlertCount: 2, cashDifferenceAlert: 50000 });

    const valideur = await createUser({ username: "valideur", permissions: ["finance.view", "finance.expense_validate"] });
    await createUser({ username: "gerant", permissions: ["finance.expense_create"] });
    const gerant = await bearerFor(app, "gerant", "Utilisateur2026");
    const categoryId = (await call(admin).post("/api/v1/finance/expense-categories").send({ name: "Loyer" })).body.id;
    const expense = (await call(gerant).post("/api/v1/finance/expenses").send({ categoryId, paymentMethodId: methods["Virement"], amount: 250000, description: "Loyer", expenseDate: new Date().toISOString().slice(0, 10), reference: "V" })).body;
    expect(expense.status).toBe("PENDING_APPROVAL");
    for (const id of [valideur.id, adminId]) {
      expect(await prisma.notification.findFirst({ where: { userId: id, type: "expense_pending" } })).toMatchObject({ link: `/finances/depenses?voir=${expense.id}` });
    }

    // Vendeur : 2 annulations dans la journée (seuil 2), puis clôture avec 60 000 de trop en espèces.
    await createUser({ username: "vendeur", permissions: [...CASHIER] });
    const vendeur = await bearerFor(app, "vendeur", "Utilisateur2026");
    const session = (await call(vendeur).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId })).body;
    const riz = await product("Riz 25 kg", 50, 0);
    for (let i = 0; i < 3; i++) {
      const sale = await sell(vendeur, riz, 1);
      expect((await call(vendeur).post(`/api/v1/sales/${sale.id}/cancel`).send({ reason: "Erreur" })).status).toBe(200);
    }
    // 2e annulation : alerte ; 3e : la précédente n'est pas lue → pas de doublon.
    expect((await typesOf(adminId)).filter((t) => t === "unusual_cancellations")).toHaveLength(1);
    expect(await typesOf(valideur.id)).toEqual(["expense_pending"]);

    const current = (await call(vendeur).get("/api/v1/cash/sessions/current")).body.session;
    const counts = current.methods.map((m: { paymentMethodId: string; name: string; expected: number }) => ({ paymentMethodId: m.paymentMethodId, declaredAmount: m.name === "Espèces" ? m.expected + 60000 : m.expected }));
    expect((await call(vendeur).post(`/api/v1/cash/sessions/${session.id}/close`).send({ counts })).status).toBe(200);
    expect(await typesOf(adminId)).toEqual(["expense_pending", "unusual_cancellations", "cash_to_validate", "unusual_cash_difference"]);
    const big = await prisma.notification.findFirstOrThrow({ where: { userId: adminId, type: "unusual_cash_difference" } });
    expect(big.body).toContain("Espèces");
    expect(big.link).toBe(`/ventes/sessions/${session.id}`);
  });
});

describe("Notifications : activité inhabituelle et clôture automatique", () => {
  it("remise autorisée au-delà du plafond ; caisse clôturée automatiquement à compter", async () => {
    await prisma.company.updateMany({ data: { defaultMaxDiscountPct: 5 } });
    await createUser({ username: "vendeur", permissions: [...CASHIER] });
    const gerant = await createUser({ username: "gerant", password: "Gerant2026x", permissions: ["sales.discount_override"] });
    const vendeur = await bearerFor(app, "vendeur", "Utilisateur2026");
    const session = (await call(vendeur).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId })).body;
    const riz = await product("Riz 25 kg", 10, 0);
    let cart = (await call(vendeur).post(`/api/v1/carts/${(await call(vendeur).get("/api/v1/carts/current")).body.id}/items`).send({ productId: riz, quantity: 2 })).body;
    cart = (await call(vendeur).patch(`/api/v1/carts/${cart.id}`).send({ discount: { type: "percent", value: 20 } })).body;
    expect(cart.discount.needsApproval).toBe(true);
    expect((await call(vendeur).post(`/api/v1/carts/${cart.id}/discount-approval`).send({ login: "gerant", password: "Gerant2026x" })).status).toBe(200);
    const discount = await prisma.notification.findFirstOrThrow({ where: { userId: adminId, type: "unusual_discount" } });
    expect(discount.title).toBe("Remise au-delà du plafond : 20 %");
    expect(discount.body).toContain("Autorisée par Utilisateur gerant pour Utilisateur vendeur");
    expect(await typesOf(gerant.id)).toEqual([]);

    // Session ouverte avant-hier : clôturée automatiquement, un administrateur doit compter le tiroir.
    await prisma.cashSession.update({ where: { id: session.id }, data: { openedAt: new Date(Date.now() - 2 * 86_400_000) } });
    expect(await autoCloseExpiredSessions()).toBe(1);
    const count = await prisma.notification.findFirstOrThrow({ where: { userId: adminId, type: "cash_to_count" } });
    expect(count).toMatchObject({ title: "Caisse à compter : Caisse 1", link: `/ventes/sessions/${session.id}` });
  });
});

describe("Notifications : consultation", () => {
  it("liste, compteur, lecture d'une ou de toutes ; chacun ne touche que les siennes ; nettoyage des anciennes lues", async () => {
    const other = await createUser({ username: "autre", permissions: [] });
    const make = (userId: string, title: string, extra: object = {}) => prisma.notification.create({ data: { userId, type: "payment", title, ...extra } });
    const a = await make(adminId, "Premier");
    await make(adminId, "Deuxième");
    const theirs = await make(other.id, "Pas pour l'admin");

    expect((await call(admin).get("/api/v1/notifications/unread-count")).body).toEqual({ unread: 2 });
    const list = (await call(admin).get("/api/v1/notifications")).body;
    expect(list.items.map((i: { title: string }) => i.title)).toEqual(["Deuxième", "Premier"]);
    expect(list.items[0]).toMatchObject({ typeLabel: "Paiement enregistré", read: false });

    // L'identifiant d'un autre utilisateur est ignoré.
    expect((await call(admin).post("/api/v1/notifications/read").send({ ids: [a.id, theirs.id] })).body).toEqual({ updated: 1, unread: 1 });
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: theirs.id } })).readAt).toBeNull();
    expect((await call(admin).get("/api/v1/notifications?etat=non_lues")).body.items.map((i: { title: string }) => i.title)).toEqual(["Deuxième"]);
    expect((await call(admin).post("/api/v1/notifications/read").send({})).body).toEqual({ updated: 1, unread: 0 });

    const old = new Date(Date.now() - 100 * 86_400_000);
    await make(other.id, "Vieille lue", { readAt: old, createdAt: old });
    await make(other.id, "Vieille non lue", { createdAt: old });
    expect(await purgeOldNotifications()).toBe(1);
    expect(await prisma.notification.count({ where: { userId: other.id } })).toBe(2);
  });

  it("masquer : une notification (lue ou non) ou toutes les lues ; jamais celles d'un autre", async () => {
    const other = await createUser({ username: "autre", permissions: [] });
    const make = (userId: string, title: string, extra: object = {}) => prisma.notification.create({ data: { userId, type: "payment", title, ...extra } });
    const unreadOne = await make(adminId, "Non lue");
    const readOne = await make(adminId, "Lue", { readAt: new Date() });
    await make(adminId, "Autre lue", { readAt: new Date() });
    await make(adminId, "Gardée");
    const theirs = await make(other.id, "Pas pour l'admin", { readAt: new Date() });

    // Une notification précise, même non lue ; l'identifiant d'un autre utilisateur est ignoré.
    expect((await call(admin).post("/api/v1/notifications/hide").send({ ids: [unreadOne.id, theirs.id] })).body).toEqual({ deleted: 1, unread: 1 });
    expect(await prisma.notification.findUnique({ where: { id: theirs.id } })).not.toBeNull();

    // Sans liste : toutes les lues, les non lues restent.
    expect((await call(admin).post("/api/v1/notifications/hide").send({})).body).toEqual({ deleted: 2, unread: 1 });
    expect(await prisma.notification.findUnique({ where: { id: readOne.id } })).toBeNull();
    expect((await call(admin).get("/api/v1/notifications")).body.items.map((i: { title: string }) => i.title)).toEqual(["Gardée"]);
    expect(await prisma.notification.count({ where: { userId: other.id } })).toBe(1);

    expect((await call(admin).post("/api/v1/notifications/hide").send({ ids: ["pas-un-uuid"] })).status).toBe(400);
  });
});
