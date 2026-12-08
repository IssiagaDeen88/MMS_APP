/**
 * API des tests de parcours du site (Playwright, apps/web/e2e), lancée par Playwright lui-même.
 *
 * - Base « micka_e2e » sur le même serveur que les tests automatiques (TEST_DATABASE_URL de .env.test,
 *   sinon le serveur du .env) : jamais la base de développement. Elle est vidée et remplie à chaque lancement.
 * - Jeu de départ : entreprise, administrateur, caissier (modèle « Caissier »), 2 caisses, articles, services,
 *   client à crédit, catégorie de dépense, seuil de validation des dépenses à 100 000 GNF,
 *   500 000 GNF sur le compte Orange Money.
 * - Port 4100 (E2E_API_PORT) : n'entre pas en conflit avec l'API de développement (4000).
 */
import { execSync } from "node:child_process";
import { PrismaPg } from "@prisma/adapter-pg";
import { E2E_DATABASE, buildTestEnv } from "./test-env.js";

export const E2E_USERS = {
  admin: { login: "admin", password: "AdminTest2026" },
  cashier: { login: "caissier", password: "Caissier2026" },
} as const;

const port = process.env.E2E_API_PORT ?? "4100";
const webOrigin = process.env.E2E_WEB_ORIGIN ?? "http://localhost:5174";

const { ADMIN_DIRECT_URL, ...env } = buildTestEnv(E2E_DATABASE);
Object.assign(process.env, env, { PORT: port, WEB_ORIGIN: webOrigin, LOG_LEVEL: "warn" });

// Création de la base et migrations, avant de charger le code de l'API (qui lit DATABASE_URL au chargement).
const { PrismaClient } = await import("../generated/prisma/client.js");
const admin = new PrismaClient({ adapter: new PrismaPg({ connectionString: ADMIN_DIRECT_URL! }) });
try {
  const existing = await admin.$queryRaw<unknown[]>`SELECT 1 FROM pg_database WHERE datname = ${E2E_DATABASE}`;
  if (existing.length === 0) await admin.$executeRawUnsafe(`CREATE DATABASE ${E2E_DATABASE}`);
} finally {
  await admin.$disconnect();
}
execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DIRECT_URL: env.DIRECT_URL } });

const { default: request } = await import("supertest");
const { ROLE_TEMPLATES } = await import("@micka/shared");
const { createApp } = await import("../app.js");
const { prisma } = await import("../lib/prisma.js");
const { resetDatabase, seedAdmin, createUser } = await import("./helpers.js");

await resetDatabase();
await seedAdmin();

const app = createApp();
const token = `Bearer ${(await request(app).post("/api/v1/auth/login").send({ login: E2E_USERS.admin.login, password: E2E_USERS.admin.password, client: "mobile" })).body.accessToken as string}`;
async function post<T = { id: string }>(path: string, body: object): Promise<T> {
  const res = await request(app).post(path).set("Authorization", token).send(body);
  if (res.status >= 300) throw new Error(`Jeu de départ : ${path} → ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as T;
}

const branch = await prisma.branch.findFirstOrThrow();
await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } });
await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 2" } });
const cashierTemplate = ROLE_TEMPLATES.find((t) => t.key === "cashier")!;
await createUser({ username: E2E_USERS.cashier.login, password: E2E_USERS.cashier.password, permissions: cashierTemplate.permissions.map((p) => p.code) });

const units = await post<{ units: { id: string; name: string }[] }>("/api/v1/units/common", {});
const piece = units.units.find((u) => u.name === "Pièce")!.id;
await post("/api/v1/products", { name: "Savon Lux", salePrice: 2500, purchasePrice: 1500, unitId: piece, barcode: "6001234567890", initialStock: { quantity: 50, unitCost: 1500 } });
await post("/api/v1/products", { name: "Riz parfumé 5 kg", salePrice: 45000, purchasePrice: 38000, unitId: piece, initialStock: { quantity: 20, unitCost: 38000 } });
const repair = await post("/api/v1/service-categories", { name: "Réparation" });
await post("/api/v1/services", { name: "Réparation écran", categoryId: repair.id, price: 150000 });
await post("/api/v1/services", { name: "Photocopie", price: 500 });
await post("/api/v1/customers", { name: "Awa Camara", phone: "622 11 22 33", creditLimit: 1_000_000 });
await post("/api/v1/finance/expense-categories", { name: "Carburant" });
const orangeMoney = await prisma.paymentMethod.findFirstOrThrow({ where: { name: "Orange Money" } });
await post("/api/v1/finance/adjustments", { paymentMethodId: orangeMoney.id, type: "opening_balance", direction: "in", amount: 500_000, reason: "Solde au démarrage" });
// Dépenses au-delà de 100 000 GNF : validées par un responsable (parcours « dépense »).
await prisma.company.updateMany({ data: { expenseApprovalThreshold: 100_000n } });

createApp().listen(Number(port), () => console.log(`API de test (parcours) prête sur http://localhost:${port}`));
