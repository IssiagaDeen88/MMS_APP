import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, resetDatabase, seedAdmin } from "../../test/helpers.js";

/**
 * Rapports des ventes, au franc près, et identiques au tableau de bord :
 * 3 cocas (18 000) dont 1 retourné et remboursé, 2 chargeurs (90 000) payés 40 000 en espèces + 50 000 par virement,
 * 1 coca à crédit (6 000, 2 000 payés), 1 vente annulée, 1 prestation payée 20 000.
 */

const app = createApp();
let admin: string;
let methods: Record<string, string>;
let products: Record<string, string>;
const TODAY = new Date().toISOString().slice(0, 10);

const call = (token: string) => ({
  get: (path: string) => request(app).get(path).set("Authorization", token),
  post: (path: string) => request(app).post(path).set("Authorization", token),
  patch: (path: string) => request(app).patch(path).set("Authorization", token),
});

async function sell(name: string, quantity: number, payments: { method: string; amount: number }[], customerId?: string) {
  let cart = (await call(admin).get("/api/v1/carts/current")).body;
  cart = (await call(admin).post(`/api/v1/carts/${cart.id}/items`).send({ productId: products[name], quantity })).body;
  if (customerId) cart = (await call(admin).patch(`/api/v1/carts/${cart.id}`).send({ customerId })).body;
  const res = await call(admin)
    .post(`/api/v1/carts/${cart.id}/checkout`)
    .send({ expectedTotal: cart.totals.total, payments: payments.map((p) => ({ paymentMethodId: methods[p.method], amount: p.amount, ...(p.method !== "Espèces" && { reference: "REF" }) })) });
  expect(res.status).toBe(201);
  return res.body;
}

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  methods = Object.fromEntries((await prisma.paymentMethod.findMany({ where: { companyId: user.companyId } })).map((m) => [m.name, m.id]));
  products = {};
  for (const [name, salePrice, purchasePrice, quantity] of [
    ["Coca-Cola 33 cl", 6000, 4500, 50],
    ["Chargeur USB", 45000, 30000, 5],
  ] as const) {
    products[name] = (await call(admin).post("/api/v1/products").send({ name, salePrice, purchasePrice, initialStock: { quantity, unitCost: purchasePrice } })).body.id;
  }
  const branch = await prisma.branch.findFirstOrThrow();
  const register = await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } });
  await call(admin).post("/api/v1/finance/adjustments").send({ paymentMethodId: methods["Espèces"], type: "opening_balance", direction: "in", amount: 100000, reason: "Départ" });
  await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: register.id });

  const cocas = await sell("Coca-Cola 33 cl", 3, [{ method: "Espèces", amount: 18000 }]);
  const ret = await call(admin).post(`/api/v1/sales/${cocas.id}/returns`).send({ reason: "Cassé", items: [{ saleItemId: cocas.items[0].id, quantity: 1, restock: true }], refund: { paymentMethodId: methods["Espèces"] } });
  expect(ret.status).toBe(201);
  await sell("Chargeur USB", 2, [
    { method: "Espèces", amount: 40000 },
    { method: "Virement", amount: 50000 },
  ]);
  const customer = (await call(admin).post("/api/v1/customers").send({ name: "Mamadou Diallo", creditLimit: 100000 })).body;
  await sell("Coca-Cola 33 cl", 1, [{ method: "Espèces", amount: 2000 }], customer.id);
  const cancelled = await sell("Coca-Cola 33 cl", 1, [{ method: "Espèces", amount: 6000 }]);
  expect((await call(admin).post(`/api/v1/sales/${cancelled.id}/cancel`).send({ reason: "Erreur de saisie" })).status).toBe(200);

  const service = (await call(admin).post("/api/v1/services").send({ name: "Saisie de document", price: 20000 })).body;
  const order = (await call(admin).post("/api/v1/service-orders").send({ serviceId: service.id })).body;
  await call(admin).post(`/api/v1/service-orders/${order.id}/payments`).send({ amount: 20000, paymentMethodId: methods["Espèces"] });
});

afterAll(async () => {
  await prisma.$disconnect();
});

const report = async (path: string) => {
  const res = await call(admin).get(path);
  expect(res.status).toBe(200);
  return res.body;
};

describe("Rapports des ventes", () => {
  it("par période : chiffre d'affaires, retours, marge ; jours sans vente à zéro ; même total que le tableau de bord", async () => {
    const r = await report("/api/v1/reports/ventes-periode");
    expect(r.rows).toHaveLength(30);
    expect(r.rows.at(-1)).toMatchObject({ count: 3, gross: 114000, returns: 6000, net: 108000, cost: 73500, margin: 34500, basket: 38000 });
    expect(r.rows[0]).toMatchObject({ count: 0, gross: 0, net: 0, basket: null });
    expect(r.summary).toEqual([
      { label: "Nombre de ventes", value: 3, type: "count" },
      { label: "Chiffre d'affaires (ventes − retours)", value: 108000, type: "money" },
      { label: "Marge brute", value: 34500, type: "money" },
      { label: "Panier moyen", value: 38000, type: "money" },
    ]);
    expect(r.totals).toMatchObject({ count: 3, net: 108000, margin: 34500 });

    const dashboard = await report("/api/v1/dashboard?periode=jour");
    expect(dashboard.revenue.sales).toBe(108000);

    // Par mois sur l'année : une ligne par mois, le mois courant porte tout.
    const year = await report(`/api/v1/reports/ventes-periode?regroupement=mois&from=${TODAY.slice(0, 4)}-01-01&to=${TODAY.slice(0, 4)}-12-31`);
    expect(year.rows).toHaveLength(12);
    expect(year.rows[Number(TODAY.slice(5, 7)) - 1]).toMatchObject({ net: 108000 });
    expect(year.rows[0].period).toBe(`Janvier ${TODAY.slice(0, 4)}`);

    // Par semaine : lundi en début de semaine.
    const weeks = await report(`/api/v1/reports/ventes-periode?regroupement=semaine&from=${TODAY}&to=${TODAY}`);
    expect(weeks.rows).toHaveLength(1);
    expect(weeks.rows[0].period).toMatch(/^Semaine du \d{2}\/\d{2}\/\d{4}$/);
    expect(weeks.rows[0].net).toBe(108000);
  });

  it("par produit : quantités vendues et retournées, chiffre d'affaires et marge ; prestations et filtres", async () => {
    const r = await report("/api/v1/reports/ventes-produits");
    expect(r.rows.map((x: Record<string, unknown>) => [x.kind, x.name, x.sold, x.returned, x.net, x.cost, x.margin])).toEqual([
      ["Produit", "Chargeur USB", 2, null, 90000, 60000, 30000],
      ["Produit", "Coca-Cola 33 cl", 4, 1, 18000, 13500, 4500],
    ]);
    expect(r.totals).toEqual({ net: 108000, cost: 73500, margin: 34500 });
    expect((await report("/api/v1/reports/ventes-produits?type=prestations")).rows).toEqual([]);
    expect((await call(admin).get("/api/v1/reports/ventes-produits?categoryId=01a2196e-8eb1-77f7-b07e-db2a4c0a4c8f")).status).toBe(400);
  });

  it("encaissements par mode : ventes, prestations, remboursements ; même total que le tableau de bord", async () => {
    const r = await report("/api/v1/reports/ventes-paiements");
    const cash = r.rows.find((x: { method: string }) => x.method === "Espèces");
    // 18 000 + 40 000 + 2 000 (la vente annulée est sortie), − 6 000 remboursés, + 20 000 de prestation.
    expect(cash).toEqual({ method: "Espèces", count: 5, sale: 60000, customer_payment: 0, service: 20000, refund: -6000, total: 74000 });
    expect(r.rows.find((x: { method: string }) => x.method === "Virement")).toMatchObject({ sale: 50000, total: 50000 });
    expect(r.totals.total).toBe(124000);
    expect((await report("/api/v1/dashboard?periode=jour")).cash.received).toBe(124000);
  });

  it("journal : factures de la période, reste dû, ventes impayées, ventes annulées avec motif", async () => {
    const r = await report("/api/v1/reports/ventes-journal");
    expect(r.rows.map((x: Record<string, unknown>) => [x.total, x.returned, x.paid, x.due, x.status])).toEqual([
      [18000, 6000, 12000, null, "Retour partiel"],
      [90000, null, 90000, null, "Validée"],
      [6000, null, 2000, 4000, "Validée"],
    ]);
    expect(r.rows[1].methods).toBe("Espèces, Virement");
    expect(r.rows[2].customer).toBe("Mamadou Diallo");
    expect(r.rows[0].customer).toBe("Client comptoir");
    expect(r.totals).toEqual({ total: 114000, discount: 0, returned: 6000, paid: 104000, due: 4000 });

    expect((await report("/api/v1/reports/ventes-journal?etat=impayees")).rows).toHaveLength(1);
    const cancelled = await report("/api/v1/reports/ventes-journal?etat=annulees");
    expect(cancelled.rows).toEqual([expect.objectContaining({ total: 6000, paid: 0, status: "Annulée : Erreur de saisie", methods: "Espèces" })]);

    // PDF et Excel se génèrent aussi pour les ventes.
    const pdf = await call(admin).get("/api/v1/reports/ventes-journal?format=pdf");
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-disposition"]).toBe(`attachment; filename="journal-des-ventes-${TODAY}.pdf"`);
  });
});
