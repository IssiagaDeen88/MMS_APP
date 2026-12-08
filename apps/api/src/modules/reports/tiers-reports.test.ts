import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Créances clients (ancienneté), dettes fournisseurs (échu / à échoir), performances des employés. */

const app = createApp();
let admin: string;
let vendeur: string;
let registerId: string;
let register2Id: string;
let methods: Record<string, string>;
let productId: string;
const DAY = 86_400_000;
const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);

const call = (token: string) => ({
  get: (p: string) => request(app).get(p).set("Authorization", token),
  post: (p: string) => request(app).post(p).set("Authorization", token),
  patch: (p: string) => request(app).patch(p).set("Authorization", token),
});
const report = async (path: string) => {
  const res = await call(admin).get(path);
  expect(res.status).toBe(200);
  return res.body;
};
async function sell(token: string, quantity: number, paid: number, customerId?: string) {
  let cart = (await call(token).post(`/api/v1/carts/${(await call(token).get("/api/v1/carts/current")).body.id}/items`).send({ productId, quantity })).body;
  if (customerId) cart = (await call(token).patch(`/api/v1/carts/${cart.id}`).send({ customerId })).body;
  const res = await call(token)
    .post(`/api/v1/carts/${cart.id}/checkout`)
    .send({ expectedTotal: cart.totals.total, payments: paid ? [{ paymentMethodId: methods["Espèces"], amount: paid }] : [] });
  expect(res.status).toBe(201);
  return res.body;
}

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  const branch = await prisma.branch.findFirstOrThrow();
  registerId = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } })).id;
  register2Id = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 2" } })).id;
  methods = Object.fromEntries((await prisma.paymentMethod.findMany({ where: { companyId: user.companyId } })).map((m) => [m.name, m.id]));
  productId = (await call(admin).post("/api/v1/products").send({ name: "Coca-Cola 33 cl", salePrice: 6000, purchasePrice: 4500, initialStock: { quantity: 100, unitCost: 4500 } })).body.id;
  await createUser({
    username: "vendeur",
    permissions: ["sales.create", "sales.view", "sales.cancel", "sales.credit", "cash.open_close", "cash.collect", "cash.view", "customers.view"],
  });
  vendeur = await bearerFor(app, "vendeur", "Utilisateur2026");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Créances et dettes", () => {
  it("créances clients : ancienneté des impayés, solde de départ, dépassement du plafond", async () => {
    const aissatou = (await call(admin).post("/api/v1/customers").send({ name: "Aïssatou Diallo", creditLimit: 100000, openingBalance: 5000 })).body;
    const bakary = (await call(admin).post("/api/v1/customers").send({ name: "Bakary Camara", openingBalance: 15000 })).body;
    await call(vendeur).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId });
    // 60 000 dont 20 000 payés, vendue il y a 100 jours ; puis 30 000 dont 10 000 payés aujourd'hui.
    const old = await sell(vendeur, 10, 20000, aissatou.id);
    await prisma.sale.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 100 * DAY) } });
    await sell(vendeur, 5, 10000, aissatou.id);

    const r = await report("/api/v1/reports/tiers-creances");
    expect(r.rows).toEqual([
      expect.objectContaining({ customer: "Aïssatou Diallo", creditLimit: 100000, balance: 65000, d30: 20000, d60: 0, d90: 0, older: 40000, other: 5000, over: 0 }),
      expect.objectContaining({ customer: "Bakary Camara", creditLimit: 0, balance: 15000, d30: 0, older: 0, other: 15000, over: 15000, oldest: null }),
    ]);
    expect(r.rows[0].oldest.slice(0, 10)).toBe(day(-100));
    expect(r.summary).toEqual([
      { label: "Clients débiteurs", value: 2, type: "count" },
      { label: "Total des créances", value: 80000, type: "money" },
      { label: "Impayé depuis plus de 90 jours", value: 40000, type: "money" },
      { label: "Clients au-delà de leur plafond", value: 1, type: "count" },
      { label: "Dépassement des plafonds", value: 15000, type: "money" },
    ]);
    expect((await report("/api/v1/reports/tiers-creances?etat=plafond_depasse")).rows.map((x: { customer: string }) => x.customer)).toEqual(["Bakary Camara"]);
    expect((await report("/api/v1/reports/tiers-creances?etat=plus_90j")).rows.map((x: { customer: string }) => x.customer)).toEqual(["Aïssatou Diallo"]);
    expect(bakary.id).toBeTruthy();
  });

  it("dettes fournisseurs : échu, à échoir, sans facture ; filtre « en retard »", async () => {
    const grossiste = (await call(admin).post("/api/v1/suppliers").send({ name: "Grossiste Madina", openingBalance: 10000, paymentTerms: "30 jours" })).body;
    await call(admin).post("/api/v1/suppliers").send({ name: "Transporteur", openingBalance: 25000 });
    await call(admin).post("/api/v1/supplier-invoices").send({ supplierId: grossiste.id, invoiceDate: day(-20), dueDate: day(-10), amount: 50000 });
    await call(admin).post("/api/v1/supplier-invoices").send({ supplierId: grossiste.id, invoiceDate: day(-1), dueDate: day(20), amount: 30000 });

    const r = await report("/api/v1/reports/tiers-dettes");
    expect(r.rows).toEqual([
      expect.objectContaining({ supplier: "Grossiste Madina", terms: "30 jours", balance: 90000, invoices: 2, overdue: 50000, notDue: 30000, other: 10000 }),
      expect.objectContaining({ supplier: "Transporteur", balance: 25000, invoices: 0, overdue: 0, notDue: 0, other: 25000, oldestDue: null }),
    ]);
    expect(r.rows[0].oldestDue.slice(0, 10)).toBe(day(-10));
    expect(r.summary).toEqual([
      { label: "Fournisseurs à payer", value: 2, type: "count" },
      { label: "Total des dettes", value: 115000, type: "money" },
      { label: "Échu (à payer déjà)", value: 50000, type: "money" },
      { label: "Fournisseurs en retard", value: 1, type: "count" },
    ]);
    expect((await report("/api/v1/reports/tiers-dettes?etat=en_retard")).rows.map((x: { supplier: string }) => x.supplier)).toEqual(["Grossiste Madina"]);
  });
});

describe("Performances des employés", () => {
  it("ventes, annulations, encaissé, prestations livrées, écart de caisse ; seulement les employés actifs", async () => {
    const session = (await call(vendeur).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId })).body;
    await sell(vendeur, 5, 30000); // 30 000
    await sell(vendeur, 2, 12000); // 12 000
    const cancelled = await sell(vendeur, 1, 6000);
    expect((await call(vendeur).post(`/api/v1/sales/${cancelled.id}/cancel`).send({ reason: "Erreur" })).status).toBe(200);

    // Prestation attribuée au vendeur, payée à l'administrateur (sa propre caisse), puis livrée.
    const v = await prisma.user.findFirstOrThrow({ where: { username: "vendeur" } });
    const category = (await call(admin).post("/api/v1/service-categories").send({ name: "Réparation" })).body;
    const serviceId = (await call(admin).post("/api/v1/services").send({ name: "Réparation écran", categoryId: category.id, price: 20000 })).body.id;
    const order = (await call(admin).post("/api/v1/service-orders").send({ serviceId, assignedToId: v.id })).body;
    await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: register2Id });
    expect((await call(admin).post(`/api/v1/service-orders/${order.id}/payments`).send({ amount: 20000, paymentMethodId: methods["Espèces"] })).status).toBe(201);
    for (const s of ["IN_PROGRESS", "DONE", "DELIVERED"]) expect((await call(admin).post(`/api/v1/service-orders/${order.id}/status`).send({ status: s })).status).toBe(200);

    // Clôture du vendeur : 42 000 attendus en espèces, 41 500 comptés.
    const current = (await call(vendeur).get("/api/v1/cash/sessions/current")).body.session;
    const counts = current.methods.map((m: { paymentMethodId: string; name: string; expected: number }) => ({
      paymentMethodId: m.paymentMethodId,
      declaredAmount: m.name === "Espèces" ? m.expected - 500 : m.expected,
    }));
    expect(current.methods.find((m: { name: string }) => m.name === "Espèces").expected).toBe(42000);
    expect((await call(vendeur).post(`/api/v1/cash/sessions/${session.id}/close`).send({ counts })).status).toBe(200);

    const r = await report("/api/v1/reports/employes-performances");
    expect(r.rows).toEqual([
      {
        employee: "Utilisateur vendeur",
        sales: 2,
        revenue: 42000,
        average: 21000,
        discount: 0,
        cancelled: 1,
        services: 1,
        servicesTotal: 20000,
        collected: 42000,
        sessions: 1,
        cashDifference: -500,
      },
      { employee: "Admin Test", sales: 0, revenue: 0, average: 0, discount: 0, cancelled: 0, services: 0, servicesTotal: 0, collected: 20000, sessions: 0, cashDifference: 0 },
    ]);
    expect(r.summary).toEqual([
      { label: "Employés actifs sur la période", value: 2, type: "count" },
      { label: "Chiffre d'affaires des ventes", value: 42000, type: "money" },
      { label: "Remises accordées", value: 0, type: "money" },
      { label: "Ventes annulées", value: 1, type: "count" },
      { label: "Prestations livrées", value: 1, type: "count" },
      { label: "Écarts de caisse", value: -500, type: "money" },
    ]);
    expect((await report("/api/v1/reports/employes-performances?from=2020-01-01&to=2020-01-31")).rows).toEqual([]);

    for (const key of ["tiers-creances", "tiers-dettes", "employes-performances"]) {
      expect((await call(admin).get(`/api/v1/reports/${key}?format=pdf`)).status).toBe(200);
      expect((await call(admin).get(`/api/v1/reports/${key}?format=xlsx`)).status).toBe(200);
    }
  });
});
