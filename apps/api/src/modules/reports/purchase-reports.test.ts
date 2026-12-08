import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Rapports des achats (par fournisseur, journal des réceptions) et des inventaires : chiffres au franc près. */

const app = createApp();
let admin: string;
let methods: Record<string, string>;
let products: Record<string, string>;
let madina: string;
let transporteur: string;

const call = (token: string) => ({
  get: (path: string) => request(app).get(path).set("Authorization", token),
  post: (path: string) => request(app).post(path).set("Authorization", token),
  put: (path: string) => request(app).put(path).set("Authorization", token),
});
const report = async (path: string) => {
  const res = await call(admin).get(path);
  expect(res.status).toBe(200);
  return res.body;
};

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  methods = Object.fromEntries((await prisma.paymentMethod.findMany({ where: { companyId: user.companyId } })).map((m) => [m.name, m.id]));
  products = {};
  for (const [name, salePrice, purchasePrice, quantity] of [
    ["Riz parfumé", 12000, 9000, 0],
    ["Sucre", 8000, 6000, 20],
  ] as const) {
    const res = await call(admin)
      .post("/api/v1/products")
      .send({ name, salePrice, purchasePrice, ...(quantity > 0 && { initialStock: { quantity, unitCost: purchasePrice } }) });
    expect(res.status).toBe(201);
    products[name] = res.body.id;
  }
  madina = (await call(admin).post("/api/v1/suppliers").send({ name: "Grossiste Madina" })).body.id;
  transporteur = (await call(admin).post("/api/v1/suppliers").send({ name: "Transporteur", openingBalance: 50000 })).body.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

/**
 * Madina : commande de 10 kg de riz à 9 000 (90 000), réception de 6 kg (54 000), retour de 1 kg (9 000),
 * facture de 45 000, règlement de 20 000 par virement ; puis un achat direct de sucre (5 × 6 000 = 30 000), non facturé.
 * Dette de Madina : − 9 000 (retour) + 45 000 (facture) − 20 000 (règlement) = 16 000. Transporteur : dette de départ de 50 000, aucun achat.
 */
async function purchases() {
  const order = (await call(admin).post("/api/v1/purchase-orders").send({ supplierId: madina, items: [{ productId: products["Riz parfumé"], quantity: 10, unitCost: 9000 }] })).body;
  expect((await call(admin).post(`/api/v1/purchase-orders/${order.id}/order`)).status).toBe(200);
  const receipt = (await call(admin).post("/api/v1/goods-receipts").send({ purchaseOrderId: order.id, items: [{ purchaseOrderItemId: order.items[0].id, quantity: 6 }] })).body;
  expect(receipt.total).toBe(54000);
  const ret = await call(admin).post(`/api/v1/goods-receipts/${receipt.id}/returns`).send({ reason: "Sac abîmé", items: [{ goodsReceiptItemId: receipt.items[0].id, quantity: 1 }] });
  expect(ret.status).toBe(201);
  const invoice = (await call(admin).post("/api/v1/supplier-invoices").send({ supplierId: madina, goodsReceiptId: receipt.id, invoiceDate: new Date().toISOString().slice(0, 10), amount: 45000 })).body;
  await call(admin).post("/api/v1/finance/adjustments").send({ paymentMethodId: methods["Virement"], type: "opening_balance", direction: "in", amount: 100000, reason: "Départ" });
  expect((await call(admin).post("/api/v1/supplier-payments").send({ supplierId: madina, amount: 20000, paymentMethodId: methods["Virement"], reference: "VIR-1" })).status).toBe(201);
  const direct = (await call(admin).post("/api/v1/goods-receipts").send({ supplierId: madina, items: [{ productId: products["Sucre"], quantity: 5, unitCost: 6000 }] })).body;
  return { order, receipt, invoice, direct };
}

describe("Rapports des achats", () => {
  it("achats par fournisseur : commandé, reçu, retourné, facturé, réglé et dette d'aujourd'hui", async () => {
    await purchases();
    const r = await report("/api/v1/reports/achats-fournisseurs");
    expect(r).toMatchObject({ key: "achats-fournisseurs", title: "Achats par fournisseur", truncated: false });
    // Le transporteur n'a aucune opération sur la période : il n'apparaît pas, mais sa dette compte dans le total.
    expect(r.rows).toEqual([
      { supplier: "Grossiste Madina", phone: null, ordered: 90000, received: 84000, returned: 9000, invoiced: 45000, paid: 20000, balance: 16000 },
    ]);
    expect(r.totals).toEqual({ ordered: 90000, received: 84000, returned: 9000, invoiced: 45000, paid: 20000, balance: 16000 });
    expect(r.summary).toEqual([
      { label: "Fournisseurs actifs sur la période", value: 1, type: "count" },
      { label: "Marchandises reçues", value: 84000, type: "money" },
      { label: "Retours aux fournisseurs", value: 9000, type: "money" },
      { label: "Règlements effectués", value: 20000, type: "money" },
      { label: "Dette fournisseurs aujourd'hui", value: 66000, type: "money" },
    ]);

    // Une période sans achat : tableau vide.
    const old = await report("/api/v1/reports/achats-fournisseurs?from=2020-01-01&to=2020-01-31");
    expect(old.rows).toEqual([]);
    expect(old.filters).toEqual([{ label: "Période", value: "du 01/01/2020 au 31/01/2020" }]);
  });

  it("journal des réceptions : commande ou achat direct, retours, facture, filtre par fournisseur", async () => {
    const { order, receipt, invoice, direct } = await purchases();
    const r = await report("/api/v1/reports/achats-receptions");
    expect(r.rows).toEqual([
      expect.objectContaining({ number: receipt.number, supplier: "Grossiste Madina", order: order.number, lines: 1, total: 54000, returned: 9000, net: 45000, invoices: invoice.number, user: "Admin Test" }),
      expect.objectContaining({ number: direct.number, order: "Achat direct", lines: 1, total: 30000, returned: 0, net: 30000, invoices: "Non facturée" }),
    ]);
    expect(r.summary).toEqual([
      { label: "Réceptions", value: 2, type: "count" },
      { label: "Valeur reçue", value: 84000, type: "money" },
      { label: "Retournée au fournisseur", value: 9000, type: "money" },
      { label: "Valeur nette", value: 75000, type: "money" },
    ]);
    expect(r.totals).toEqual({ total: 84000, returned: 9000, net: 75000 });

    const other = await report(`/api/v1/reports/achats-receptions?supplierId=${transporteur}`);
    expect(other.rows).toEqual([]);
    expect(other.filters).toContainEqual({ label: "Fournisseur", value: "Transporteur" });
    const unknown = await call(admin).get("/api/v1/reports/achats-receptions?supplierId=00000000-0000-7000-8000-000000000000");
    expect(unknown.body.error.code).toBe("INVALID_SUPPLIER");
  });

  it("exports PDF et Excel des nouveaux rapports", async () => {
    await purchases();
    for (const key of ["achats-fournisseurs", "achats-receptions", "stock-inventaires"]) {
      const pdf = await call(admin).get(`/api/v1/reports/${key}?format=pdf`);
      expect(pdf.status).toBe(200);
      expect(pdf.headers["content-type"]).toBe("application/pdf");
      const xlsx = await call(admin).get(`/api/v1/reports/${key}?format=xlsx`);
      expect(xlsx.status).toBe(200);
    }
  });
});

describe("Rapport des inventaires", () => {
  it("un inventaire par ligne ou détail des écarts, valorisés au coût moyen", async () => {
    await call(admin).post("/api/v1/goods-receipts").send({ supplierId: madina, items: [{ productId: products["Riz parfumé"], quantity: 10, unitCost: 9000 }] });
    const inv = (await call(admin).post("/api/v1/inventories").send({ note: "Fin de mois" })).body;
    await call(admin)
      .put(`/api/v1/inventories/${inv.id}/lines`)
      .send({ lines: [{ productId: products["Riz parfumé"], countedQty: 8 }, { productId: products["Sucre"], countedQty: 21 }] });
    expect((await call(admin).post(`/api/v1/inventories/${inv.id}/validate`)).status).toBe(200);

    // Riz : 2 kg manquants × 9 000 = 18 000 ; sucre : 1 en trop × 6 000 = 6 000.
    const r = await report("/api/v1/reports/stock-inventaires");
    expect(r.rows).toEqual([
      expect.objectContaining({ note: "Fin de mois", counted: 2, gaps: 2, loss: 18000, gain: 6000, net: -12000, createdBy: "Admin Test", validatedBy: "Admin Test" }),
    ]);
    expect(r.summary).toContainEqual({ label: "Écart net", value: -12000, type: "money" });

    const detail = await report("/api/v1/reports/stock-inventaires?affichage=ecarts");
    expect(detail.rows).toEqual([
      expect.objectContaining({ name: "Riz parfumé", expected: 10, counted: 8, difference: -2, unitCost: 9000, value: -18000 }),
      expect.objectContaining({ name: "Sucre", expected: 20, counted: 21, difference: 1, unitCost: 6000, value: 6000 }),
    ]);
    expect(detail.totals).toEqual({ value: -12000 });
  });
});
