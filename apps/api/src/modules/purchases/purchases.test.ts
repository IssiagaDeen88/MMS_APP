import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Achats : commandes, réceptions (stock + CUMP), retours, factures (dette), règlements. */

const app = createApp();
let admin: string;
let registerId: string;
let methods: Record<string, string>;
let products: Record<string, string>;
let supplierId: string;
const YEAR = new Date().getUTCFullYear();

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  const branch = await prisma.branch.findFirstOrThrow();
  registerId = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } })).id;
  methods = Object.fromEntries((await prisma.paymentMethod.findMany({ where: { companyId: user.companyId } })).map((m) => [m.name, m.id]));
  const units = (await call(admin).post("/api/v1/units/common").send({})).body.units as { name: string; id: string }[];
  const unit = (n: string) => units.find((u) => u.name === n)!.id;
  products = {};
  for (const [name, price, cost, qty, u] of [
    ["Coca-Cola 33 cl", 6000, 4500, 10, "Pièce"],
    ["Riz parfumé", 12000, 9000, 0, "Kilogramme"],
  ] as const) {
    const body = { name, salePrice: price, purchasePrice: cost, unitId: unit(u), ...(qty > 0 && { initialStock: { quantity: qty, unitCost: cost } }) };
    const res = await call(admin).post("/api/v1/products").send(body);
    expect(res.status).toBe(201);
    products[name] = res.body.id;
  }
  supplierId = (await call(admin).post("/api/v1/suppliers").send({ name: "Grossiste Madina" })).body.id;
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
const stock = async (name: string) => {
  const row = await prisma.productStock.findFirst({ where: { productId: products[name] } });
  return { quantity: Number(row?.quantity ?? 0), averageCost: Number(row?.averageCost ?? 0) };
};
const setOpening = (method: string, amount: number) =>
  call(admin).post("/api/v1/finance/adjustments").send({ paymentMethodId: methods[method], type: "opening_balance", direction: "in", amount, reason: "Argent présent au démarrage" });
const debt = async (id = supplierId) => Number((await prisma.supplier.findUniqueOrThrow({ where: { id } })).balance);
const draft = (items: [string, number, number][]) =>
  call(admin)
    .post("/api/v1/purchase-orders")
    .send({ supplierId, items: items.map(([name, quantity, unitCost]) => ({ productId: products[name], quantity, unitCost })) });

describe("Commandes et réceptions", () => {
  it("brouillon → commandée → réceptions partielles : stock, CUMP, prix d'achat et état de la commande", async () => {
    const created = await draft([["Coca-Cola 33 cl", 10, 5000]]);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ number: `BC-${YEAR}-000001`, status: "DRAFT", total: 50000, canEdit: true, canOrder: true });
    const order = created.body.id;

    // Brouillon modifiable ; doublon de produit refusé.
    expect((await call(admin).patch(`/api/v1/purchase-orders/${order}`).send({ items: [{ productId: products["Coca-Cola 33 cl"], quantity: 1, unitCost: 1 }, { productId: products["Coca-Cola 33 cl"], quantity: 1, unitCost: 1 }] })).body.error.code).toBe("DUPLICATE_LINE");
    const updated = await call(admin)
      .patch(`/api/v1/purchase-orders/${order}`)
      .send({ items: [{ productId: products["Coca-Cola 33 cl"], quantity: 10, unitCost: 5000 }, { productId: products["Riz parfumé"], quantity: 25.5, unitCost: 8000 }] });
    expect(updated.body.total).toBe(254000);

    // Un brouillon ne se réceptionne pas.
    const items = updated.body.items as { id: string; product: { name: string } }[];
    const line = (n: string) => items.find((i) => i.product.name === n)!.id;
    expect((await call(admin).post("/api/v1/goods-receipts").send({ purchaseOrderId: order, items: [{ purchaseOrderItemId: line("Riz parfumé"), quantity: 1 }] })).body.error.code).toBe("ORDER_NOT_PLACED");

    const placed = await call(admin).post(`/api/v1/purchase-orders/${order}/order`);
    expect(placed.body).toMatchObject({ status: "ORDERED", canEdit: false, canReceive: true, orderedBy: "Admin Test" });
    expect((await call(admin).patch(`/api/v1/purchase-orders/${order}`).send({ note: "x" })).body.error.code).toBe("ORDER_NOT_DRAFT");

    // Réception 1 : 10 coca au coût réel 5 000, 20 kg de riz.
    const r1 = await call(admin)
      .post("/api/v1/goods-receipts")
      .send({ purchaseOrderId: order, items: [{ purchaseOrderItemId: line("Coca-Cola 33 cl"), quantity: 10 }, { purchaseOrderItemId: line("Riz parfumé"), quantity: 20 }] });
    expect(r1.status).toBe(201);
    expect(r1.body).toMatchObject({ number: `BR-${YEAR}-000001`, total: 210000, netTotal: 210000, purchaseOrder: { id: order } });
    // CUMP : (10 × 4 500 + 10 × 5 000) / 20 = 4 750.
    expect(await stock("Coca-Cola 33 cl")).toEqual({ quantity: 20, averageCost: 4750 });
    expect(await stock("Riz parfumé")).toEqual({ quantity: 20, averageCost: 8000 });
    expect(Number((await prisma.product.findUniqueOrThrow({ where: { id: products["Coca-Cola 33 cl"] } })).purchasePrice)).toBe(5000);
    const movement = await prisma.stockMovement.findFirstOrThrow({ where: { productId: products["Riz parfumé"] } });
    expect(movement).toMatchObject({ type: "PURCHASE_RECEIPT", sourceType: "goods_receipt", sourceId: r1.body.id });
    // La réception ne crée pas de dette : c'est la facture qui fait foi.
    expect(await debt()).toBe(0);

    let detail = (await call(admin).get(`/api/v1/purchase-orders/${order}`)).body;
    expect(detail).toMatchObject({ status: "PARTIALLY_RECEIVED", canCancel: false, canClose: true });
    expect(detail.items.find((i: { id: string }) => i.id === line("Riz parfumé"))).toMatchObject({ receivedQuantity: 20, remainingQuantity: 5.5 });

    // Trop reçu : refusé ; annulation impossible après une réception.
    const tooMuch = await call(admin).post("/api/v1/goods-receipts").send({ purchaseOrderId: order, items: [{ purchaseOrderItemId: line("Riz parfumé"), quantity: 6 }] });
    expect(tooMuch.body.error).toMatchObject({ code: "QUANTITY_TOO_HIGH" });
    expect(tooMuch.body.error.message).toContain("5.5");
    expect((await call(admin).post(`/api/v1/purchase-orders/${order}/cancel`).send({ reason: "Essai" })).body.error.code).toBe("ORDER_RECEIVED");

    // Réception 2 : le reste, à un autre coût → commande reçue.
    const r2 = await call(admin).post("/api/v1/goods-receipts").send({ purchaseOrderId: order, items: [{ purchaseOrderItemId: line("Riz parfumé"), quantity: 5.5, unitCost: 9000 }] });
    expect(r2.body).toMatchObject({ number: `BR-${YEAR}-000002`, total: 49500 });
    detail = (await call(admin).get(`/api/v1/purchase-orders/${order}`)).body;
    expect(detail).toMatchObject({ status: "RECEIVED", canReceive: false });
    expect(detail.receipts).toHaveLength(2);
    expect((await call(admin).post("/api/v1/goods-receipts").send({ purchaseOrderId: order, items: [{ purchaseOrderItemId: line("Riz parfumé"), quantity: 1 }] })).body.error.code).toBe("ORDER_RECEIVED");

    // Liste et export.
    const list = (await call(admin).get("/api/v1/purchase-orders?status=RECEIVED")).body;
    expect(list.items).toHaveLength(1);
    const csv = await call(admin).get("/api/v1/goods-receipts/export");
    expect(csv.text).toContain(`BR-${YEAR}-000002`);
  });

  it("clôture du reliquat, annulation d'un brouillon, achat direct, contrôles", async () => {
    const order = (await draft([["Riz parfumé", 10, 9000]])).body;
    await call(admin).post(`/api/v1/purchase-orders/${order.id}/order`);
    await call(admin).post("/api/v1/goods-receipts").send({ purchaseOrderId: order.id, items: [{ purchaseOrderItemId: order.items[0].id, quantity: 4 }] });
    expect((await call(admin).post(`/api/v1/purchase-orders/${order.id}/close`).send({ reason: "" })).status).toBe(400);
    const closed = await call(admin).post(`/api/v1/purchase-orders/${order.id}/close`).send({ reason: "Rupture chez le fournisseur" });
    expect(closed.body).toMatchObject({ status: "RECEIVED", closure: { reason: "Rupture chez le fournisseur", by: "Admin Test" } });

    const other = (await draft([["Coca-Cola 33 cl", 5, 4500]])).body;
    const cancelled = await call(admin).post(`/api/v1/purchase-orders/${other.id}/cancel`).send({ reason: "Doublon" });
    expect(cancelled.body).toMatchObject({ status: "CANCELLED", cancellation: { reason: "Doublon" } });
    expect((await call(admin).post(`/api/v1/purchase-orders/${other.id}/order`)).body.error.code).toBe("ORDER_NOT_DRAFT");

    // Achat direct : coût par défaut = prix d'achat du produit ; quantité entière pour une pièce.
    expect((await call(admin).post("/api/v1/goods-receipts").send({ supplierId, items: [{ productId: products["Coca-Cola 33 cl"], quantity: 1.5 }] })).body.error.code).toBe("INVALID_QUANTITY");
    const direct = await call(admin).post("/api/v1/goods-receipts").send({ supplierId, items: [{ productId: products["Coca-Cola 33 cl"], quantity: 2 }] });
    expect(direct.body).toMatchObject({ purchaseOrder: null, total: 9000 });
    expect((await stock("Coca-Cola 33 cl")).quantity).toBe(12);
    const future = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    expect((await call(admin).post("/api/v1/goods-receipts").send({ supplierId, receivedAt: future, items: [{ productId: products["Coca-Cola 33 cl"], quantity: 1 }] })).body.error.code).toBe("INVALID_DATE");

    // Fournisseur archivé : plus de commande.
    await call(admin).post(`/api/v1/suppliers/${supplierId}/archive`);
    expect((await draft([["Riz parfumé", 1, 1]])).body.error.code).toBe("SUPPLIER_ARCHIVED");
  });
});

describe("Factures, retours et règlements", () => {
  it("la facture crée la dette ; retours et règlements la réduisent ; annulations régularisées", async () => {
    // Solde de départ de 20 000 chez un second fournisseur pour vérifier la répartition.
    const receipt = (await call(admin).post("/api/v1/goods-receipts").send({ supplierId, items: [{ productId: products["Riz parfumé"], quantity: 10, unitCost: 9000 }] })).body;
    expect(receipt.canInvoice).toBe(true);

    const inv = await call(admin).post("/api/v1/supplier-invoices").send({ supplierId, goodsReceiptId: receipt.id, reference: "F-2026-118", invoiceDate: "2026-11-01", dueDate: "2026-11-15", amount: 90000 });
    expect(inv.status).toBe(201);
    // Numéro automatique (sans trou) ; le numéro du fournisseur est gardé à côté.
    expect(inv.body).toMatchObject({ number: `FF-${YEAR}-000001`, reference: "F-2026-118", status: "UNPAID", due: 90000, goodsReceipt: { number: receipt.number } });
    expect(await debt()).toBe(90000);
    expect((await call(admin).post("/api/v1/supplier-invoices").send({ supplierId, reference: "f-2026-118", invoiceDate: "2026-11-01", amount: 1000 })).body.error.code).toBe("INVOICE_EXISTS");
    expect((await call(admin).post("/api/v1/supplier-invoices").send({ supplierId, goodsReceiptId: receipt.id, reference: "AUTRE", invoiceDate: "2026-11-01", amount: 1000 })).body.error.code).toBe("RECEIPT_INVOICED");

    // Retour de 2 kg : stock −2, dette −18 000, imputé sur la facture.
    const riceItem = receipt.items[0].id;
    expect((await call(admin).post(`/api/v1/goods-receipts/${receipt.id}/returns`).send({ reason: "Sacs abîmés", items: [{ goodsReceiptItemId: riceItem, quantity: 11 }] })).body.error.code).toBe("QUANTITY_TOO_HIGH");
    const ret = await call(admin).post(`/api/v1/goods-receipts/${receipt.id}/returns`).send({ reason: "Sacs abîmés", items: [{ goodsReceiptItemId: riceItem, quantity: 2 }] });
    expect(ret.status).toBe(201);
    expect(ret.body).toMatchObject({ returnedAmount: 18000, netTotal: 72000 });
    expect(ret.body.items[0]).toMatchObject({ returnedQuantity: 2, returnableQuantity: 8 });
    expect((await stock("Riz parfumé")).quantity).toBe(8);
    expect(await debt()).toBe(72000);
    let invoice = (await call(admin).get(`/api/v1/supplier-invoices/${inv.body.id}`)).body;
    expect(invoice).toMatchObject({ returnedAmount: 18000, due: 72000, status: "UNPAID", canCancel: false, overdue: true });
    expect((await call(admin).get("/api/v1/supplier-returns")).body).toMatchObject({ total: 1, summary: { total: 18000 } });

    // Deuxième facture sans réception ni numéro du fournisseur (facultatif) ; règlement sans facture désignée → plus ancienne d'abord.
    const inv2 = (await call(admin).post("/api/v1/supplier-invoices").send({ supplierId, invoiceDate: "2026-11-20", amount: 30000 })).body;
    expect(inv2).toMatchObject({ number: `FF-${YEAR}-000002`, reference: null });
    expect(await debt()).toBe(102000);
    expect((await call(admin).post("/api/v1/supplier-payments").send({ supplierId, amount: 200000, paymentMethodId: methods["Virement"], reference: "VIR-1" })).body.error.code).toBe("OVERPAYMENT");
    expect((await call(admin).post("/api/v1/supplier-payments").send({ supplierId, amount: 1000, paymentMethodId: methods["Orange Money"] })).body.error.code).toBe("REFERENCE_REQUIRED");
    // Jamais plus que le solde du mode de paiement (Virement vide pour l'instant).
    expect((await call(admin).post("/api/v1/supplier-payments").send({ supplierId, amount: 80000, paymentMethodId: methods["Virement"], reference: "VIR-1" })).body.error.code).toBe("INSUFFICIENT_BALANCE");
    await setOpening("Virement", 100000);
    const pay = await call(admin).post("/api/v1/supplier-payments").send({ supplierId, amount: 80000, paymentMethodId: methods["Virement"], reference: "VIR-1" });
    expect(pay.status).toBe(201);
    expect(pay.body).toMatchObject({ amount: 80000, method: "Virement", cashSession: null, canCancel: true });
    expect(pay.body.allocations).toEqual([
      { invoiceId: inv.body.id, number: `FF-${YEAR}-000001`, reference: "F-2026-118", amount: 72000 },
      { invoiceId: inv2.id, number: `FF-${YEAR}-000002`, reference: null, amount: 8000 },
    ]);
    expect(await debt()).toBe(22000);
    expect((await call(admin).get(`/api/v1/supplier-invoices/${inv.body.id}`)).body).toMatchObject({ status: "PAID", due: 0 });
    expect((await call(admin).get(`/api/v1/supplier-invoices/${inv2.id}`)).body).toMatchObject({ status: "PARTIAL", due: 22000 });

    // Règlement d'une facture désignée : jamais plus que son reste dû.
    expect((await call(admin).post("/api/v1/supplier-payments").send({ supplierId, supplierInvoiceId: inv2.id, amount: 30000, paymentMethodId: methods["Virement"], reference: "V" })).body.error.code).toBe("OVERPAYMENT");

    // Liste : un règlement réparti = une ligne.
    const payments = (await call(admin).get("/api/v1/supplier-payments")).body;
    expect(payments).toMatchObject({ total: 1, summary: { total: 80000 } });
    expect(payments.items[0]).toMatchObject({ amount: 80000, invoices: [`FF-${YEAR}-000001`, `FF-${YEAR}-000002`] });

    // Annulation du règlement : factures et dette rétablies ; la facture redevient annulable ? Non (retour imputé).
    const cancelled = await call(admin).post(`/api/v1/supplier-payments/${pay.body.id}/cancel`).send({ reason: "Virement rejeté" });
    expect(cancelled.body).toMatchObject({ canCancel: false, cancellation: { reason: "Virement rejeté" } });
    expect(await debt()).toBe(102000);
    invoice = (await call(admin).get(`/api/v1/supplier-invoices/${inv.body.id}`)).body;
    expect(invoice).toMatchObject({ status: "UNPAID", due: 72000 });
    expect((await call(admin).post(`/api/v1/supplier-invoices/${inv.body.id}/cancel`).send({ reason: "Erreur" })).body.error.code).toBe("INVOICE_HAS_RETURNS");
    const inv2Cancel = await call(admin).post(`/api/v1/supplier-invoices/${inv2.id}/cancel`).send({ reason: "Facture en double" });
    expect(inv2Cancel.body).toMatchObject({ status: "CANCELLED", due: 0 });
    expect(await debt()).toBe(72000);

    // Registre des soldes du fournisseur : chaque variation est tracée.
    const entries = (await call(admin).get(`/api/v1/suppliers/${supplierId}/balance-entries`)).body.items.map((e: { type: string; amount: number }) => [e.type, e.amount]);
    expect(entries).toEqual([
      ["SUPPLIER_INVOICE", -30000],
      ["SUPPLIER_PAYMENT", 80000],
      ["SUPPLIER_PAYMENT", -80000],
      ["SUPPLIER_INVOICE", 30000],
      ["SUPPLIER_RETURN", -18000],
      ["SUPPLIER_INVOICE", 90000],
    ]);
  });

  it("règlement en espèces depuis la caisse : l'attendu baisse ; pas plus que le contenu de la caisse", async () => {
    const other = (await call(admin).post("/api/v1/suppliers").send({ name: "Transporteur", openingBalance: 50000 })).body.id;
    await setOpening("Espèces", 100000);
    await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId, openingFloat: 30000 });
    const tooMuch = await call(admin).post("/api/v1/supplier-payments").send({ supplierId: other, amount: 40000, paymentMethodId: methods["Espèces"] });
    expect(tooMuch.body.error.code).toBe("INSUFFICIENT_CASH");

    const pay = await call(admin).post("/api/v1/supplier-payments").send({ supplierId: other, amount: 25000, paymentMethodId: methods["Espèces"] });
    expect(pay.body).toMatchObject({ cashSession: { cashRegister: "Caisse 1", open: true }, allocations: [{ invoiceId: null, amount: 25000 }] });
    expect(await debt(other)).toBe(25000);
    let cash = (await call(admin).get("/api/v1/cash/sessions/current")).body.session.methods.find((m: { name: string }) => m.name === "Espèces");
    expect(cash).toMatchObject({ openingFloat: 30000, paidOut: 25000, expected: 5000 });

    await call(admin).post(`/api/v1/supplier-payments/${pay.body.id}/cancel`).send({ reason: "Erreur de fournisseur" });
    cash = (await call(admin).get("/api/v1/cash/sessions/current")).body.session.methods.find((m: { name: string }) => m.name === "Espèces");
    expect(cash).toMatchObject({ paidOut: 0, expected: 30000 });
    expect(await debt(other)).toBe(50000);
  });

  it("droits : consulter, réceptionner, valider et régler sont séparés", async () => {
    await createUser({ username: "magasinier", permissions: ["purchases.view", "purchases.create", "purchases.receive"] });
    const m = await bearerFor(app, "magasinier", "Utilisateur2026");
    const order = (await call(m).post("/api/v1/purchase-orders").send({ supplierId, items: [{ productId: products["Riz parfumé"], quantity: 5, unitCost: 9000 }] })).body;
    expect(order).toMatchObject({ canEdit: true, canOrder: false });
    expect((await call(m).post(`/api/v1/purchase-orders/${order.id}/order`)).status).toBe(403);
    await call(admin).post(`/api/v1/purchase-orders/${order.id}/order`);
    // Commande passée : son annulation demande le droit de validation.
    expect((await call(m).post(`/api/v1/purchase-orders/${order.id}/cancel`).send({ reason: "Essai" })).status).toBe(403);
    const receipt = await call(m).post("/api/v1/goods-receipts").send({ purchaseOrderId: order.id, items: [{ purchaseOrderItemId: order.items[0].id, quantity: 5 }] });
    expect(receipt.status).toBe(201);
    expect(receipt.body).toMatchObject({ canReturn: false, canInvoice: false });
    expect((await call(m).post("/api/v1/supplier-invoices").send({ supplierId, reference: "X", invoiceDate: "2026-11-01", amount: 1 })).status).toBe(403);
    expect((await call(m).post("/api/v1/supplier-payments").send({ supplierId, amount: 1, paymentMethodId: methods["Espèces"] })).status).toBe(403);
    expect((await call(m).get("/api/v1/supplier-invoices/export")).status).toBe(403);

    // Recherches des écrans d'achat, sans accès au catalogue ni aux Paramètres.
    const found = (await call(m).get("/api/v1/purchases/lookup/products?q=riz")).body;
    expect(found).toEqual([expect.objectContaining({ name: "Riz parfumé", purchasePrice: 9000, unit: "kg", stock: 5 })]);
    expect((await call(m).get("/api/v1/purchases/lookup/suppliers?q=madina")).body).toHaveLength(1);
    expect((await call(m).get("/api/v1/purchases/lookup/payment-methods")).status).toBe(403);
    expect((await call(admin).get("/api/v1/purchases/lookup/payment-methods")).body.map((x: { name: string }) => x.name)).toContain("Espèces");
  });
});
