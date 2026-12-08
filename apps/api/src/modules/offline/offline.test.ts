import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Opérations hors ligne (mobile) : pas de doublon, revérification complète, prix affiché, caisse, dates. */

const app = createApp();
let admin: string;
let seller: string;
let sellerId: string;
let registerId: string;
let cash: string;
let coca: string;

const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const call = (token: string) => ({
  get: (p: string) => request(app).get(p).set("Authorization", token),
  post: (p: string) => request(app).post(p).set("Authorization", token),
  patch: (p: string) => request(app).patch(p).set("Authorization", token),
});
const SELLER = ["sales.view", "sales.create", "cash.open_close", "cash.collect", "services.view", "services.create"] as const;

/** Vente hors ligne de `quantity` cocas au prix `unitPrice`, payée en espèces. */
function offlineSale(token: string, overrides: Record<string, unknown> = {}, quantity = 2, unitPrice = 6000) {
  const total = quantity * unitPrice;
  return call(token)
    .post("/api/v1/offline/sales")
    .send({
      clientId: randomUUID(),
      occurredAt: ago(HOUR),
      items: [{ productId: coca, quantity, unitPrice }],
      payments: [{ paymentMethodId: cash, amount: total }],
      expectedTotal: total,
      ...overrides,
    });
}
const stockOf = async (productId: string) => Number((await prisma.productStock.findFirstOrThrow({ where: { productId } })).quantity);

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  const branch = await prisma.branch.findFirstOrThrow();
  registerId = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } })).id;
  cash = (await prisma.paymentMethod.findFirstOrThrow({ where: { companyId: user.companyId, name: "Espèces" } })).id;
  coca = (await call(admin).post("/api/v1/products").send({ name: "Coca-Cola 33 cl", salePrice: 6000, purchasePrice: 4500, initialStock: { quantity: 10, unitCost: 4500 } })).body.id;
  sellerId = (await createUser({ username: "vendeur", permissions: [...SELLER] })).id;
  seller = await bearerFor(app, "vendeur", "Utilisateur2026");
  expect((await call(seller).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId })).status).toBe(201);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Ventes hors ligne", () => {
  it("crée la vente à son heure réelle, dans la caisse ; renvoyée deux fois, une seule vente et une seule sortie de stock", async () => {
    const occurredAt = ago(2 * HOUR);
    const session = await prisma.cashSession.findFirstOrThrow({ where: { openedById: sellerId, status: "OPEN" } });
    const body = { clientId: randomUUID(), occurredAt, cashSessionId: session.id };
    const first = await offlineSale(seller, body);
    expect(first.status).toBe(201);
    expect(first.body.duplicate).toBe(false);
    expect(first.body.sale).toMatchObject({ total: 12000, paidAmount: 12000 });

    const sale = await prisma.sale.findFirstOrThrow({ include: { payments: true } });
    expect(sale.createdAt.toISOString()).toBe(new Date(occurredAt).toISOString());
    expect(sale.payments[0]!.createdAt.toISOString()).toBe(new Date(occurredAt).toISOString());
    expect(sale.sellerId).toBe(sellerId);
    expect(sale.cashSessionId).toBe(session.id);

    const again = await offlineSale(seller, body);
    expect(again.status).toBe(200);
    expect(again.body.duplicate).toBe(true);
    expect(again.body.sale.number).toBe(first.body.sale.number);
    expect(await prisma.sale.count()).toBe(1);
    expect(await stockOf(coca)).toBe(8);

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "sale.create" } });
    expect(audit.after).toMatchObject({ horsLigne: true });
  });

  it("prix affiché : accepté s'il était en vigueur au moment de la vente, refusé sinon (sauf droit de modifier les prix)", async () => {
    // Le prix passe de 6 000 à 7 000 après la vente faite hors ligne.
    expect((await call(admin).patch(`/api/v1/products/${coca}`).send({ salePrice: 7000 })).status).toBe(200);
    expect((await offlineSale(seller, {}, 1, 6000)).status).toBe(201);
    expect((await prisma.saleItem.findFirstOrThrow()).unitPrice).toBe(6000n);

    // Prix jamais en vigueur : refusé.
    const wrong = await offlineSale(seller, {}, 1, 5000);
    expect(wrong.status).toBe(409);
    expect(wrong.body.error.code).toBe("PRICE_CHANGED");

    // Vente faite APRÈS le changement de prix, avec l'ancien prix : refusée.
    const late = await offlineSale(seller, { occurredAt: new Date().toISOString() }, 1, 6000);
    expect(late.status).toBe(409);

    // Avec le droit de modifier les prix : accepté.
    const register2 = await prisma.cashRegister.create({ data: { branchId: (await prisma.branch.findFirstOrThrow()).id, name: "Caisse 2" } });
    await createUser({ username: "chef", permissions: [...SELLER, "sales.price_override"] });
    const chef = await bearerFor(app, "chef", "Utilisateur2026");
    expect((await call(chef).post("/api/v1/cash/sessions").send({ cashRegisterId: register2.id })).status).toBe(201);
    expect((await offlineSale(chef, {}, 1, 5000)).status).toBe(201);
  });

  it("revérifie tout : crédit, plafond de remise, droit retiré, dates hors limites", async () => {
    const credit = await offlineSale(seller, { payments: [{ paymentMethodId: cash, amount: 6000 }] });
    expect(credit.status).toBe(400);
    expect(credit.body.error.code).toBe("OFFLINE_CREDIT");

    await prisma.company.updateMany({ data: { defaultMaxDiscountPct: 5 } });
    const discount = await offlineSale(seller, { discount: { type: "percent", value: 20 }, payments: [{ paymentMethodId: cash, amount: 9600 }], expectedTotal: 9600 });
    expect(discount.status).toBe(403);
    expect(discount.body.error.code).toBe("DISCOUNT_APPROVAL_REQUIRED");

    expect((await offlineSale(seller, { occurredAt: new Date(Date.now() + HOUR).toISOString() })).status).toBe(400);
    expect((await offlineSale(seller, { occurredAt: ago(8 * 24 * HOUR) })).body.error.code).toBe("OFFLINE_TOO_OLD");

    // Droit d'encaisser retiré entre-temps.
    await prisma.rolePermission.deleteMany({ where: { role: { users: { some: { userId: sellerId } } }, permission: "cash.collect" } });
    await prisma.user.update({ where: { id: sellerId }, data: { permissionsVersion: { increment: 1 } } });
    expect((await offlineSale(seller)).status).toBe(403);
    expect(await prisma.sale.count()).toBe(0);
    expect(await stockOf(coca)).toBe(10);
  });

  it("caisse clôturée entre-temps : vente rattachée à la caisse ouverte actuelle ; sans caisse, elle attend", async () => {
    const old = await prisma.cashSession.findFirstOrThrow({ where: { openedById: sellerId } });
    await prisma.cashSession.update({ where: { id: old.id }, data: { status: "CLOSED", closedAt: new Date() } });

    const waiting = await offlineSale(seller, { cashSessionId: old.id });
    expect(waiting.status).toBe(409);
    expect(waiting.body.error.code).toBe("NO_CASH_SESSION");

    expect((await call(seller).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId })).status).toBe(201);
    expect((await offlineSale(seller, { cashSessionId: old.id })).status).toBe(201);
    const sale = await prisma.sale.findFirstOrThrow();
    expect(sale.cashSessionId).not.toBe(old.id);
  });

  it("stock insuffisant à l'arrivée : refusée, responsables prévenus une seule fois ; acceptée une fois le stock corrigé", async () => {
    const body = { clientId: randomUUID() };
    const refused = await offlineSale(seller, body, 12);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("INSUFFICIENT_STOCK");
    await offlineSale(seller, body, 12);
    const notes = await prisma.notification.findMany({ where: { type: "offline_refused" } });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ link: `/produits/${coca}` });
    expect(await prisma.notification.count({ where: { type: "offline_refused", userId: sellerId } })).toBe(0);

    await prisma.productStock.updateMany({ where: { productId: coca }, data: { quantity: 20 } });
    expect((await offlineSale(seller, body, 12)).status).toBe(201);
  });
});

describe("Prestations hors ligne", () => {
  it("créée à son heure réelle ; renvoyée deux fois, une seule prestation", async () => {
    const service = (await call(admin).post("/api/v1/services").send({ name: "Saisie de document", price: 20000 })).body;
    const occurredAt = ago(26 * HOUR);
    const yesterday = occurredAt.slice(0, 10);
    const body = { clientId: randomUUID(), occurredAt, serviceId: service.id, description: "CV", dueAt: yesterday };

    const first = await call(seller).post("/api/v1/offline/service-orders").send(body);
    expect(first.status).toBe(201);
    expect(first.body.order).toMatchObject({ total: 20000 });
    const again = await call(seller).post("/api/v1/offline/service-orders").send(body);
    expect(again.status).toBe(200);
    expect(again.body.order.number).toBe(first.body.order.number);

    const order = await prisma.serviceOrder.findFirstOrThrow();
    expect(await prisma.serviceOrder.count()).toBe(1);
    expect(order.createdAt.toISOString()).toBe(new Date(occurredAt).toISOString());

    // Un autre utilisateur ne peut pas récupérer l'opération d'un collègue.
    await createUser({ username: "autre", permissions: [...SELLER] });
    const other = await bearerFor(app, "autre", "Utilisateur2026");
    expect((await call(other).post("/api/v1/offline/service-orders").send(body)).status).toBe(409);
  });
});

describe("Copie locale", () => {
  it("contient ce que l'utilisateur peut utiliser hors ligne, selon ses droits", async () => {
    await call(admin).post("/api/v1/customers").send({ name: "Mariama" });
    await call(admin).post("/api/v1/services").send({ name: "Saisie de document", price: 20000 });
    const archived = (await call(admin).post("/api/v1/products").send({ name: "Ancien article", salePrice: 1000 })).body.id;
    await prisma.product.update({ where: { id: archived }, data: { archivedAt: new Date() } });

    const c = (await call(seller).get("/api/v1/offline/catalog")).body;
    expect(c.products).toEqual([expect.objectContaining({ id: coca, salePrice: 6000, stock: 10, trackStock: true })]);
    expect(c.services).toEqual([expect.objectContaining({ name: "Saisie de document", price: 20000 })]);
    expect(c.customers).toEqual([]); // pas le droit de consulter les clients
    expect(c.assignees).toEqual([]); // pas le droit d'attribuer
    expect(c.paymentMethods.map((m: { id: string }) => m.id)).toContain(cash);
    expect(c.pricing).toMatchObject({ canOverrideDiscount: false, canOverridePrice: false });
    expect(c.cashSession).toMatchObject({ id: (await prisma.cashSession.findFirstOrThrow({ where: { openedById: sellerId } })).id });

    const full = (await call(admin).get("/api/v1/offline/catalog")).body;
    expect(full.customers).toEqual([expect.objectContaining({ name: "Mariama" })]);
    expect(full.assignees.length).toBeGreaterThan(0);
    expect((await request(app).get("/api/v1/offline/catalog")).status).toBe(401);
  });
});
