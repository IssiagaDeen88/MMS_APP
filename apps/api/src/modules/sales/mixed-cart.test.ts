import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

/**
 * Panier mixte (section 4.2) : produits et prestations dans le même panier. À la validation, chaque ligne
 * de prestation crée sa fiche de prestation, réglée par la facture (suivi : attribution, étapes, livraison).
 */

const app = createApp();
let admin: string;
let registerId: string;
let cash: string;
let soap: string;
let rice: string;
let repair: string;
let copy: string;

const CASHIER_PERMS = ["sales.create", "sales.view", "sales.cancel", "cash.open_close", "cash.collect", "cash.view", "customers.view", "products.view", "services.view", "services.update", "services.cancel", "sales.discount_override"] as const;

function call(token: string) {
  return {
    get: (path: string) => request(app).get(path).set("Authorization", token),
    post: (path: string) => request(app).post(path).set("Authorization", token),
    patch: (path: string) => request(app).patch(path).set("Authorization", token),
  };
}

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  const branch = await prisma.branch.findFirstOrThrow();
  registerId = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } })).id;
  cash = (await prisma.paymentMethod.findFirstOrThrow({ where: { companyId: user.companyId, kind: "CASH" } })).id;
  const units = (await call(admin).post("/api/v1/units/common").send({})).body.units as { name: string; id: string }[];
  const piece = units.find((u) => u.name === "Pièce")!.id;
  soap = (await call(admin).post("/api/v1/products").send({ name: "Savon", salePrice: 2500, purchasePrice: 1500, unitId: piece, initialStock: { quantity: 10, unitCost: 1500 } })).body.id;
  rice = (await call(admin).post("/api/v1/products").send({ name: "Riz", salePrice: 12000, purchasePrice: 9000, unitId: piece, initialStock: { quantity: 10, unitCost: 9000 } })).body.id;
  const category = (await call(admin).post("/api/v1/service-categories").send({ name: "Réparation" })).body;
  repair = (await call(admin).post("/api/v1/services").send({ name: "Réparation écran", categoryId: category.id, price: 150000 })).body.id;
  copy = (await call(admin).post("/api/v1/services").send({ name: "Photocopie", price: 500 })).body.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function cashier() {
  await createUser({ username: "caissier", permissions: [...CASHIER_PERMS] as never });
  const token = await bearerFor(app, "caissier", "Utilisateur2026");
  await call(token).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId, openingFloat: 0 });
  return token;
}

async function add(token: string, cartId: string, body: object) {
  const res = await call(token).post(`/api/v1/carts/${cartId}/items`).send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

describe("Panier mixte", () => {
  it("2 produits et 1 prestation, mis en attente puis repris : toutes les lignes sont conservées", async () => {
    const c = await cashier();
    let cart = (await call(c).get("/api/v1/carts/current")).body;
    await add(c, cart.id, { productId: soap, quantity: 2 });
    await add(c, cart.id, { productId: rice });
    cart = await add(c, cart.id, { serviceId: repair });
    expect(cart.lines.map((l: { kind: string; product: { name: string } | null; service: { name: string } | null; quantity: number }) => [l.kind, l.product?.name ?? l.service?.name, l.quantity])).toEqual([
      ["product", "Savon", 2],
      ["product", "Riz", 1],
      ["service", "Réparation écran", 1],
    ]);
    expect(cart.totals.total).toBe(2 * 2500 + 12000 + 150000);
    const serviceLine = cart.lines[2];
    expect(serviceLine).toMatchObject({ available: null, insufficientStock: false });

    // Servir un autre client, puis reprendre le panier.
    await call(c).post("/api/v1/carts");
    await call(c).patch(`/api/v1/carts/${cart.id}`).send({ status: "OPEN" });
    const resumed = (await call(c).get("/api/v1/carts/current")).body;
    expect(resumed.id).toBe(cart.id);
    expect(resumed.lines).toHaveLength(3);
    expect(resumed.totals.total).toBe(167000);
  });

  it("produit OU prestation par ligne ; prestation en unités entières ; service désactivé refusé ; recherche caisse", async () => {
    const c = await cashier();
    const cart = (await call(c).get("/api/v1/carts/current")).body;
    expect((await call(c).post(`/api/v1/carts/${cart.id}/items`).send({ productId: soap, serviceId: repair })).status).toBe(400);
    expect((await call(c).post(`/api/v1/carts/${cart.id}/items`).send({})).status).toBe(400);
    expect((await call(c).post(`/api/v1/carts/${cart.id}/items`).send({ serviceId: copy, quantity: 1.5 })).body.error.code).toBe("INVALID_QUANTITY");

    // Même prestation ajoutée deux fois : la quantité augmente.
    await add(c, cart.id, { serviceId: copy, quantity: 20 });
    const twice = await add(c, cart.id, { serviceId: copy, quantity: 30 });
    expect(twice.lines).toHaveLength(1);
    expect(twice.totals.total).toBe(25000);

    // Tarif modifié au catalogue : repris dans le panier.
    await call(admin).patch(`/api/v1/services/${copy}`).send({ price: 400 });
    expect((await call(c).get(`/api/v1/carts/${cart.id}`)).body.totals.total).toBe(20000);

    await call(admin).patch(`/api/v1/services/${repair}`).send({ isActive: false });
    expect((await call(c).post(`/api/v1/carts/${cart.id}/items`).send({ serviceId: repair })).body.error.code).toBe("SERVICE_INACTIVE");

    const found = (await call(c).get("/api/v1/pos/products?q=photo")).body as { kind: string; name: string }[];
    expect(found.map((f) => [f.kind, f.name])).toEqual([["service", "Photocopie"]]);
  });

  it("validation : fiche de prestation créée et réglée par la facture, sans stock ni coût ; suivi normal", async () => {
    const c = await cashier();
    const customer = (await call(admin).post("/api/v1/customers").send({ name: "Awa Camara" })).body;
    const cart = (await call(c).get("/api/v1/carts/current")).body;
    await add(c, cart.id, { productId: soap, quantity: 2 });
    await call(c).patch(`/api/v1/carts/${cart.id}`).send({ customerId: customer.id, discount: { type: "amount", value: 5000 } });
    const full = await add(c, cart.id, { serviceId: repair });
    const total = full.totals.total;
    expect(total).toBe(5000 + 150000 - 5000);

    const res = await call(c).post(`/api/v1/carts/${cart.id}/checkout`).send({ payments: [{ paymentMethodId: cash, amount: total }], expectedTotal: total });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const sale = res.body;
    expect(sale.number).toMatch(/^FAC-/);
    const line = sale.items.find((i: { serviceId: string | null }) => i.serviceId === repair);
    expect(line.serviceOrder).toMatchObject({ status: "PENDING" });
    expect(Number((await prisma.saleItem.findUniqueOrThrow({ where: { id: line.id } })).unitCost)).toBe(0);
    // Stock : seuls les produits sortent.
    expect(await prisma.stockMovement.count({ where: { sourceId: sale.id } })).toBe(1);

    const order = (await call(admin).get(`/api/v1/service-orders/${line.serviceOrder.id}`)).body;
    expect(order).toMatchObject({
      status: "PENDING",
      customer: { id: customer.id },
      total: line.lineTotal,
      due: 0,
      sale: { id: sale.id, number: sale.number },
      canPay: false,
      canCancel: false,
      canEditPrice: false,
    });
    // Remise globale répartie : la fiche garde le net facturé.
    expect(order.price - order.discount).toBe(order.total);
    expect(await prisma.notification.count({ where: { type: "service_order" } })).toBeGreaterThan(0);

    // Prix et annulation passent par la vente.
    expect((await call(admin).patch(`/api/v1/service-orders/${order.id}`).send({ price: 1000 })).body.error.code).toBe("SOLD_IN_CART");
    expect((await call(admin).post(`/api/v1/service-orders/${order.id}/cancel`).send({ reason: "Erreur" })).body.error.code).toBe("SOLD_IN_CART");

    // Suivi normal jusqu'à la livraison, sans créance (déjà réglée).
    for (const status of ["IN_PROGRESS", "DONE", "DELIVERED"]) {
      expect((await call(admin).post(`/api/v1/service-orders/${order.id}/status`).send({ status })).status).toBe(200);
    }
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).balance).toBe(0n);
  });

  it("annulation de la vente : la fiche ouverte est annulée ; retour complet de la ligne : idem ; livrée : reste livrée", async () => {
    const c = await cashier();
    const sell = async () => {
      const cart = (await call(c).get("/api/v1/carts/current")).body;
      await add(c, cart.id, { productId: soap });
      const full = await add(c, cart.id, { serviceId: repair });
      return (await call(c).post(`/api/v1/carts/${cart.id}/checkout`).send({ payments: [{ paymentMethodId: cash, amount: full.totals.total }], expectedTotal: full.totals.total })).body;
    };
    const orderOf = (sale: { items: { serviceOrder: { id: string } | null }[] }) => sale.items.find((i) => i.serviceOrder)!.serviceOrder!.id;

    const first = await sell();
    expect((await call(c).post(`/api/v1/sales/${first.id}/cancel`).send({ reason: "Client parti" })).status).toBe(200);
    const cancelled = (await call(admin).get(`/api/v1/service-orders/${orderOf(first)}`)).body;
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.cancellation.reason).toContain("Client parti");

    const second = await sell();
    const serviceItem = second.items.find((i: { serviceId: string | null }) => i.serviceId);
    const ret = await call(c).post(`/api/v1/sales/${second.id}/returns`).send({ reason: "Réparation impossible", items: [{ saleItemId: serviceItem.id, quantity: 1, restock: true }], refund: { paymentMethodId: cash } });
    expect(ret.status, JSON.stringify(ret.body)).toBe(201);
    expect((await call(admin).get(`/api/v1/service-orders/${orderOf(second)}`)).body.status).toBe("CANCELLED");
    // Pas de remise en stock pour une prestation : 10 − 1 (1re vente, annulée : rendu) − 1 (2e vente) = 9.
    expect(Number((await prisma.productStock.findFirstOrThrow({ where: { productId: soap } })).quantity)).toBe(9);

    const third = await sell();
    for (const status of ["IN_PROGRESS", "DONE", "DELIVERED"]) await call(admin).post(`/api/v1/service-orders/${orderOf(third)}/status`).send({ status });
    const item = third.items.find((i: { serviceId: string | null }) => i.serviceId);
    await call(c).post(`/api/v1/sales/${third.id}/returns`).send({ reason: "Geste commercial", items: [{ saleItemId: item.id, quantity: 1, restock: false }], refund: { paymentMethodId: cash } });
    expect((await call(admin).get(`/api/v1/service-orders/${orderOf(third)}`)).body.status).toBe("DELIVERED");
  });

  it("devis : les prestations sont gardées, puis rechargées dans le panier à la transformation", async () => {
    const c = await cashier();
    const cart = (await call(c).get("/api/v1/carts/current")).body;
    await add(c, cart.id, { productId: soap });
    await add(c, cart.id, { serviceId: repair });
    const quote = await call(c).post(`/api/v1/carts/${cart.id}/quote`).send({});
    expect(quote.status, JSON.stringify(quote.body)).toBe(201);
    expect(quote.body.items.map((i: { description: string }) => i.description)).toEqual(["Savon", "Réparation écran"]);

    const converted = (await call(c).post(`/api/v1/quotes/${quote.body.id}/convert`)).body;
    expect(converted.lines.map((l: { kind: string }) => l.kind)).toEqual(["product", "service"]);
    expect(converted.totals.total).toBe(152500);
  });
});
