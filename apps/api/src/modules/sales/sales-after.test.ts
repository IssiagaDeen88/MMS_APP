import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Étape B : annulations, retours (avoirs), règlements de créances, devis, export, paniers abandonnés. */

const app = createApp();
let admin: string;
let registerId: string;
let register2Id: string;
let methods: Record<string, string>;
let products: Record<string, string>;
const YEAR = new Date().getUTCFullYear();
const CASHIER = ["sales.create", "sales.view", "cash.open_close", "cash.collect", "cash.view", "customers.view", "sales.credit"] as const;

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  const branch = await prisma.branch.findFirstOrThrow();
  registerId = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } })).id;
  register2Id = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 2" } })).id;
  methods = Object.fromEntries((await prisma.paymentMethod.findMany({ where: { companyId: user.companyId } })).map((m) => [m.name, m.id]));
  const units = (await call(admin).post("/api/v1/units/common").send({})).body.units as { name: string; id: string }[];
  const unit = (n: string) => units.find((u) => u.name === n)!.id;
  products = {};
  for (const [name, price, cost, qty, u] of [
    ["Coca-Cola 33 cl", 6000, 4500, 48, "Pièce"],
    ["Riz parfumé", 12000, 9000, 50, "Kilogramme"],
  ] as const) {
    products[name] = (await call(admin).post("/api/v1/products").send({ name, salePrice: price, purchasePrice: cost, unitId: unit(u), initialStock: { quantity: qty, unitCost: cost } })).body.id;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

function call(token: string) {
  return {
    get: (path: string) => request(app).get(path).set("Authorization", token),
    post: (path: string) => request(app).post(path).set("Authorization", token),
    patch: (path: string) => request(app).patch(path).set("Authorization", token),
  };
}
async function cashier(username = "caissier", extra: string[] = []) {
  await createUser({ username, permissions: [...CASHIER, ...extra] as never });
  return bearerFor(app, username, "Utilisateur2026");
}
const open = (token: string, register = registerId, openingFloat = 0) => call(token).post("/api/v1/cash/sessions").send({ cashRegisterId: register, openingFloat });

/** Vente complète : articles, client éventuel, paiements. */
async function sell(token: string, lines: [string, number][], payments: [string, number][], customerId?: string, discount?: object) {
  let cart = (await call(token).get("/api/v1/carts/current")).body;
  for (const [name, quantity] of lines) cart = (await call(token).post(`/api/v1/carts/${cart.id}/items`).send({ productId: products[name], quantity })).body;
  if (customerId) cart = (await call(token).patch(`/api/v1/carts/${cart.id}`).send({ customerId })).body;
  if (discount) cart = (await call(token).patch(`/api/v1/carts/${cart.id}`).send({ discount })).body;
  const res = await call(token)
    .post(`/api/v1/carts/${cart.id}/checkout`)
    .send({ expectedTotal: cart.totals.total, payments: payments.map(([m, amount]) => ({ paymentMethodId: methods[m], amount, ...(m !== "Espèces" && { reference: "REF-1" }) })) });
  expect(res.status).toBe(201);
  return res.body;
}
const stockOf = async (name: string) => Number((await prisma.productStock.findFirstOrThrow({ where: { productId: products[name] } })).quantity);
const balanceOf = async (id: string) => Number((await prisma.customer.findUniqueOrThrow({ where: { id } })).balance);
const expectedCash = async (token: string) =>
  (await call(token).get("/api/v1/cash/sessions/current")).body.session.methods.find((m: { name: string }) => m.name === "Espèces").expected;

describe("Annulation complète", () => {
  it("caisse encore ouverte : stock, paiements et créance régularisés ; ensuite impossible", async () => {
    const c = await cashier("caissier", ["sales.cancel"]);
    await open(c);
    const client = (await call(admin).post("/api/v1/customers").send({ name: "Client fidèle", creditLimit: 100000 })).body;
    const sale = await sell(c, [["Coca-Cola 33 cl", 4]], [["Espèces", 10000]], client.id);
    expect(await stockOf("Coca-Cola 33 cl")).toBe(44);
    expect(await balanceOf(client.id)).toBe(14000);
    expect(await expectedCash(c)).toBe(10000);
    expect((await call(c).get(`/api/v1/sales/${sale.id}`)).body.canCancel).toBe(true);

    expect((await call(c).post(`/api/v1/sales/${sale.id}/cancel`).send({ reason: "" })).status).toBe(400);
    const cancelled = await call(c).post(`/api/v1/sales/${sale.id}/cancel`).send({ reason: "Erreur de saisie" });
    expect(cancelled.body).toMatchObject({ status: "CANCELLED", due: 0, canCancel: false, canReturn: false, cancellation: { reason: "Erreur de saisie", by: "Utilisateur caissier" } });
    expect(cancelled.body.payments[0]).toMatchObject({ cancelled: true, amount: 10000 });
    expect(await stockOf("Coca-Cola 33 cl")).toBe(48);
    expect(await balanceOf(client.id)).toBe(0);
    expect(await expectedCash(c)).toBe(0);
    expect((await call(c).post(`/api/v1/sales/${sale.id}/cancel`).send({ reason: "Encore" })).body.error.code).toBe("SALE_CANCELLED");
    expect((await call(admin).get("/api/v1/sales")).body.summary).toEqual({ total: 0, paid: 0, due: 0 });

    // Après la clôture : il faut un retour.
    const sale2 = await sell(c, [["Riz parfumé", 1]], [["Espèces", 12000]]);
    const session = (await call(c).get("/api/v1/cash/sessions/current")).body.session;
    await call(c)
      .post(`/api/v1/cash/sessions/${session.id}/close`)
      .send({ counts: session.methods.map((m: { paymentMethodId: string; expected: number }) => ({ paymentMethodId: m.paymentMethodId, declaredAmount: m.expected })) });
    const late = await call(c).post(`/api/v1/sales/${sale2.id}/cancel`).send({ reason: "Trop tard" });
    expect(late.body.error.message).toContain("faites un retour");

    const noRight = await cashier("vendeur");
    expect((await call(noRight).post(`/api/v1/sales/${sale2.id}/cancel`).send({ reason: "Essai" })).status).toBe(403);
  });
});

describe("Retours (avoirs)", () => {
  it("vente à crédit : le retour réduit d'abord le reste dû, puis rembourse ; remise en stock au choix", async () => {
    const c = await cashier("caissier", ["sales.cancel", "sales.discount_override"]);
    await open(c, registerId, 50000);
    const client = (await call(admin).post("/api/v1/customers").send({ name: "Client fidèle", creditLimit: 100000 })).body;
    // 4 coca (24 000) + 2 kg riz (24 000) − 10 % = 43 200 ; payé 30 000, reste 13 200 à crédit.
    const sale = await sell(c, [["Coca-Cola 33 cl", 4], ["Riz parfumé", 2]], [["Espèces", 30000]], client.id, { type: "percent", value: 10 });
    expect(sale).toMatchObject({ total: 43200, due: 13200 });
    const [coca, riz] = sale.items;

    // Retour 1 : 1 coca abîmé (non remis en stock) → 5 400, entièrement imputé sur le reste dû.
    const r1 = await call(c).post(`/api/v1/sales/${sale.id}/returns`).send({ reason: "Bouteille cassée", items: [{ saleItemId: coca.id, quantity: 1, restock: false }] });
    expect(r1.status).toBe(201);
    expect(r1.body).toMatchObject({ number: `AVO-${YEAR}-000001`, total: 5400, creditAmount: 5400, refundAmount: 0 });
    expect(await stockOf("Coca-Cola 33 cl")).toBe(44);
    expect(await balanceOf(client.id)).toBe(7800);

    // Trop rendu : refusé.
    const tooMany = await call(c).post(`/api/v1/sales/${sale.id}/returns`).send({ reason: "Essai", items: [{ saleItemId: coca.id, quantity: 4 }] });
    expect(tooMany.body.error.message).toContain("3 au plus");
    const decimal = await call(c).post(`/api/v1/sales/${sale.id}/returns`).send({ reason: "Essai", items: [{ saleItemId: coca.id, quantity: 0.5 }] });
    expect(decimal.body.error.message).toContain("pce entiers");

    // Retour 2 : tout le riz (21 600) remis en stock : 7 800 sur le reste dû, 13 800 remboursés en espèces.
    const noMethod = await call(c).post(`/api/v1/sales/${sale.id}/returns`).send({ reason: "Riz non conforme", items: [{ saleItemId: riz.id, quantity: 2 }] });
    expect(noMethod.body.error.code).toBe("REFUND_METHOD_REQUIRED");
    const r2 = await call(c)
      .post(`/api/v1/sales/${sale.id}/returns`)
      .send({ reason: "Riz non conforme", items: [{ saleItemId: riz.id, quantity: 2, restock: true }], refund: { paymentMethodId: methods["Espèces"] } });
    expect(r2.body).toMatchObject({ number: `AVO-${YEAR}-000002`, total: 21600, creditAmount: 7800, refundAmount: 13800, refunds: [{ method: "Espèces", amount: 13800 }] });
    expect(await stockOf("Riz parfumé")).toBe(50);
    expect(await balanceOf(client.id)).toBe(0);
    expect(await expectedCash(c)).toBe(50000 + 30000 - 13800);
    const movement = await prisma.stockMovement.findFirstOrThrow({ where: { type: "SALE_RETURN" } });
    expect(Number(movement.unitCost)).toBe(9000);

    let detail = (await call(c).get(`/api/v1/sales/${sale.id}`)).body;
    expect(detail).toMatchObject({ status: "PARTIALLY_RETURNED", returnedAmount: 27000, paidAmount: 16200, due: 0, paymentStatus: "PAID", canCancel: false, canReturn: true });
    expect(detail.returns.map((r: { number: string }) => r.number)).toEqual([`AVO-${YEAR}-000001`, `AVO-${YEAR}-000002`]);
    expect(detail.payments.map((p: { type: string; amount: number }) => [p.type, p.amount])).toEqual([
      ["sale", 30000],
      ["refund", -13800],
    ]);

    // Retour 3 : les 3 cocas restants → la vente est entièrement retournée, montants exacts au franc près.
    const r3 = await call(c)
      .post(`/api/v1/sales/${sale.id}/returns`)
      .send({ reason: "Client parti", items: [{ saleItemId: coca.id, quantity: 3 }], refund: { paymentMethodId: methods["Espèces"] } });
    expect(r3.body.total).toBe(16200);
    detail = (await call(c).get(`/api/v1/sales/${sale.id}`)).body;
    expect(detail).toMatchObject({ status: "RETURNED", returnedAmount: 43200, paidAmount: 0, canReturn: false });
    expect(await prisma.auditLog.count({ where: { action: "sale.return" } })).toBe(3);
  });

  it("remboursement : jamais plus que le solde du mode, ni plus d'espèces que la caisse n'en contient", async () => {
    const c = await cashier("caissier", ["sales.cancel"]);
    await open(c, registerId, 0);
    const sale = await sell(c, [["Coca-Cola 33 cl", 2]], [["Orange Money", 12000]]); // aucune espèce encaissée
    const refundIn = (method: string) =>
      call(c)
        .post(`/api/v1/sales/${sale.id}/returns`)
        .send({ reason: "Client mécontent", items: [{ saleItemId: sale.items[0].id, quantity: 2 }], refund: { paymentMethodId: methods[method], ...(method !== "Espèces" && { reference: "RB-1" }) } });

    // Espèces : solde du mode à 0 → refusé.
    expect((await refundIn("Espèces")).body.error.code).toBe("INSUFFICIENT_BALANCE");
    // Solde de départ saisi, mais le tiroir de cette caisse est vide → refusé.
    await call(admin).post("/api/v1/finance/adjustments").send({ paymentMethodId: methods["Espèces"], type: "opening_balance", direction: "in", amount: 100000, reason: "Coffre" });
    expect((await refundIn("Espèces")).body.error.code).toBe("INSUFFICIENT_CASH");
    // Remboursement par le mode encaissé : accepté.
    const ok = await refundIn("Orange Money");
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ refundAmount: 12000, refunds: [{ method: "Orange Money", amount: 12000 }] });
  });
});

describe("Règlement des créances", () => {
  it("factures les plus anciennes d'abord, puis solde de départ ; reçu numéroté ; caisse alimentée", async () => {
    const c = await cashier();
    await open(c, registerId, 0);
    const client = (await call(admin).post("/api/v1/customers").send({ name: "Client fidèle", creditLimit: 200000, openingBalance: 10000 })).body;
    const old = await sell(c, [["Coca-Cola 33 cl", 1]], [["Espèces", 1000]], client.id); // reste 5 000
    const recent = await sell(c, [["Riz parfumé", 1]], [["Espèces", 4000]], client.id); // reste 8 000
    expect(await balanceOf(client.id)).toBe(23000);

    const over = await call(c).post(`/api/v1/customers/${client.id}/payments`).send({ amount: 30000, paymentMethodId: methods["Espèces"] });
    expect(over.body.error.message).toBe("« Client fidèle » doit 23 000 GNF : le règlement ne peut pas dépasser ce montant.");
    const om = await call(c).post(`/api/v1/customers/${client.id}/payments`).send({ amount: 1000, paymentMethodId: methods["Orange Money"] });
    expect(om.body.error.code).toBe("REFERENCE_REQUIRED");

    const receipt = await call(c).post(`/api/v1/customers/${client.id}/payments`).send({ amount: 9000, paymentMethodId: methods["Espèces"], tendered: 10000 });
    expect(receipt.status).toBe(201);
    expect(receipt.body).toMatchObject({ number: `REC-${YEAR}-000001`, amount: 9000, tendered: 10000, change: 1000, balanceAfter: 14000, method: "Espèces" });
    expect(receipt.body.allocations.map((a: { number: string; amount: number }) => [a.number, a.amount])).toEqual([
      [old.number, 5000],
      [recent.number, 4000],
    ]);
    expect((await call(c).get(`/api/v1/sales/${old.id}`)).body).toMatchObject({ paymentStatus: "PAID", due: 0 });
    expect((await call(c).get(`/api/v1/sales/${recent.id}`)).body).toMatchObject({ paymentStatus: "PARTIAL", due: 4000 });
    expect(await balanceOf(client.id)).toBe(14000);
    expect(await expectedCash(c)).toBe(1000 + 4000 + 9000);

    // Le reste des factures (4 000), puis le solde de départ (10 000).
    const all = (await call(c).post(`/api/v1/customers/${client.id}/payments`).send({ amount: 14000, paymentMethodId: methods["Espèces"] })).body;
    expect(all.allocations.map((a: { number: string | null; amount: number }) => [a.number, a.amount])).toEqual([
      [recent.number, 4000],
      [null, 10000],
    ]);
    expect(await balanceOf(client.id)).toBe(0);
    expect((await call(c).post(`/api/v1/customers/${client.id}/payments`).send({ amount: 1, paymentMethodId: methods["Espèces"] })).body.error.code).toBe("NOTHING_DUE");

    const entries = (await call(admin).get(`/api/v1/customers/${client.id}/balance-entries`)).body.items;
    expect(entries[0]).toMatchObject({ typeLabel: "Règlement du client", amount: -14000, balanceAfter: 0, sourceType: "receipt" });
    // Le reçu se retrouve depuis l'historique du client.
    expect((await call(admin).get(`/api/v1/receipts/${entries[0].sourceId}`)).body.number).toBe(`REC-${YEAR}-000002`);

    const noRight = await cashier("lecteur");
    await prisma.rolePermission.deleteMany({ where: { permission: "cash.collect", role: { name: "Rôle lecteur" } } });
    await prisma.user.updateMany({ where: { username: "lecteur" }, data: { permissionsVersion: { increment: 1 } } });
    expect((await call(noRight).post(`/api/v1/customers/${client.id}/payments`).send({ amount: 1, paymentMethodId: methods["Espèces"] })).status).toBe(403);
  });
});

describe("Devis", () => {
  it("enregistré depuis le panier, transformé en vente aux prix du devis, une seule fois", async () => {
    const c = await cashier();
    await open(c);
    const client = (await call(admin).post("/api/v1/customers").send({ name: "Entreprise Sow" })).body;
    let cart = (await call(c).get("/api/v1/carts/current")).body;
    cart = (await call(c).post(`/api/v1/carts/${cart.id}/items`).send({ productId: products["Riz parfumé"], quantity: 10 })).body;
    cart = (await call(c).patch(`/api/v1/carts/${cart.id}`).send({ customerId: client.id })).body;

    const quote = await call(c).post(`/api/v1/carts/${cart.id}/quote`).send({ validityDays: 15, note: "Livraison incluse" });
    expect(quote.status).toBe(201);
    expect(quote.body).toMatchObject({ number: `DEV-${YEAR}-000001`, total: 120000, state: "valid", customer: { name: "Entreprise Sow" }, note: "Livraison incluse" });
    expect((await call(c).get("/api/v1/carts/current")).body).toMatchObject({ lines: [], customer: null });
    expect(await stockOf("Riz parfumé")).toBe(50); // aucun effet sur le stock

    // Le prix augmente sur la fiche : le devis garde son prix.
    await call(admin).patch(`/api/v1/products/${products["Riz parfumé"]}`).send({ salePrice: 13000 });
    const converted = await call(c).post(`/api/v1/quotes/${quote.body.id}/convert`);
    expect(converted.body).toMatchObject({ quoteId: quote.body.id, label: `DEV-${YEAR}-000001`, customer: { name: "Entreprise Sow" }, totals: { total: 120000 } });
    const sale = await call(c)
      .post(`/api/v1/carts/${converted.body.id}/checkout`)
      .send({ expectedTotal: 120000, payments: [{ paymentMethodId: methods["Espèces"], amount: 120000 }] });
    expect(sale.status).toBe(201); // sans le droit de modifier les prix
    expect((await call(c).get(`/api/v1/quotes/${quote.body.id}`)).body).toMatchObject({ state: "converted", sale: { number: sale.body.number } });
    expect((await call(c).post(`/api/v1/quotes/${quote.body.id}/convert`)).body.error.code).toBe("QUOTE_NOT_VALID");

    // Devis expiré, devis refusé.
    cart = (await call(c).get("/api/v1/carts/current")).body;
    await call(c).post(`/api/v1/carts/${cart.id}/items`).send({ productId: products["Coca-Cola 33 cl"], quantity: 1 });
    const q2 = (await call(c).post(`/api/v1/carts/${cart.id}/quote`).send({})).body;
    await prisma.quote.update({ where: { id: q2.id }, data: { validUntil: new Date(Date.now() - 1000) } });
    expect((await call(c).post(`/api/v1/quotes/${q2.id}/convert`)).body.error.message).toContain("expiré");
    const list = (await call(c).get("/api/v1/quotes")).body.items.map((q: { number: string; state: string }) => [q.number, q.state]);
    expect(list).toEqual([
      [`DEV-${YEAR}-000002`, "expired"],
      [`DEV-${YEAR}-000001`, "converted"],
    ]);
    expect((await call(c).post(`/api/v1/quotes/${q2.id}/refuse`)).body.state).toBe("refused");
    expect((await call(c).get("/api/v1/quotes?state=refused")).body.total).toBe(1);
  });
});

describe("Export et paniers abandonnés", () => {
  it("export CSV des ventes (droit dédié) ; paniers abandonnés consultables", async () => {
    const c = await cashier();
    await open(c);
    const sale = await sell(c, [["Coca-Cola 33 cl", 2]], [["Espèces", 12000]]);
    expect((await call(c).get("/api/v1/sales/export")).status).toBe(403);
    const csv = await call(admin).get("/api/v1/sales/export");
    expect(csv.text).toContain("Facture;Date;Client;Vendeur;État;Paiement;Articles;Total (GNF)");
    expect(csv.text).toContain(`${sale.number};`);
    expect(csv.text).toContain(";Client comptoir;Utilisateur caissier;Validée;Payée;1;12000;0;12000;0");

    let cart = (await call(c).get("/api/v1/carts/current")).body;
    cart = (await call(c).post(`/api/v1/carts/${cart.id}/items`).send({ productId: products["Riz parfumé"], quantity: 3 })).body;
    await call(c).post(`/api/v1/carts/${cart.id}/abandon`);
    const abandoned = (await call(admin).get("/api/v1/sales/abandoned-carts")).body;
    expect(abandoned.items).toHaveLength(1);
    expect(abandoned.items[0]).toMatchObject({ user: { fullName: "Utilisateur caissier" }, total: 36000, lines: [{ name: "Riz parfumé", quantity: 3 }] });

    // 2e caissier sur la 2e caisse : un panier vide abandonné n'apparaît pas.
    const c2 = await cashier("c2");
    await open(c2, register2Id);
    const empty = (await call(c2).get("/api/v1/carts/current")).body;
    await call(c2).post(`/api/v1/carts/${empty.id}/abandon`);
    expect((await call(admin).get("/api/v1/sales/abandoned-carts")).body.total).toBe(1);
  });
});
