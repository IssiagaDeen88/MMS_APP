import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Rapports des finances : recettes et dépenses, état par mode de paiement, clôtures de caisse. */

const app = createApp();
let admin: string;
let adminId: string;
let registerId: string;
let methods: Record<string, string>;
let productId: string;
let sessionId: string;
const TODAY = new Date().toISOString().slice(0, 10);

const call = (token: string) => ({
  get: (path: string) => request(app).get(path).set("Authorization", token),
  post: (path: string) => request(app).post(path).set("Authorization", token),
});
const report = async (path: string) => {
  const res = await call(admin).get(path);
  expect(res.status).toBe(200);
  return res.body;
};
async function sell(quantity: number, method: string) {
  const cart = (await call(admin).post(`/api/v1/carts/${(await call(admin).get("/api/v1/carts/current")).body.id}/items`).send({ productId, quantity })).body;
  const res = await call(admin)
    .post(`/api/v1/carts/${cart.id}/checkout`)
    .send({ expectedTotal: cart.totals.total, payments: [{ paymentMethodId: methods[method], amount: cart.totals.total, ...(method !== "Espèces" && { reference: "REF" }) }] });
  expect(res.status).toBe(201);
}
const opening = (method: string, amount: number) =>
  call(admin).post("/api/v1/finance/adjustments").send({ paymentMethodId: methods[method], type: "opening_balance", direction: "in", amount, reason: "Départ" });

/**
 * Soldes de départ : Espèces 100 000, Orange Money 200 000. Transfert de 50 000 d'Orange Money vers Espèces (hors caisse).
 * Caisse 1 : ventes 30 000 en espèces et 18 000 par Orange Money ; règlement fournisseur 10 000 et dépense « Carburant »
 * 5 000 en espèces → 15 000 espèces attendus, 14 000 comptés (manque de 1 000). Une dépense de 250 000 attend sa validation.
 */
beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  adminId = user.id;
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  await prisma.company.updateMany({ data: { expenseApprovalThreshold: 100000 } });
  const branch = await prisma.branch.findFirstOrThrow();
  registerId = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } })).id;
  methods = Object.fromEntries((await prisma.paymentMethod.findMany({ where: { companyId: user.companyId } })).map((m) => [m.name, m.id]));
  productId = (await call(admin).post("/api/v1/products").send({ name: "Coca-Cola 33 cl", salePrice: 6000, purchasePrice: 4500, initialStock: { quantity: 50, unitCost: 4500 } })).body.id;
  const categoryId = (await call(admin).post("/api/v1/finance/expense-categories").send({ name: "Carburant" })).body.id;

  await opening("Espèces", 100000);
  await opening("Orange Money", 200000);
  expect((await call(admin).post("/api/v1/finance/transfers").send({ fromPaymentMethodId: methods["Orange Money"], toPaymentMethodId: methods["Espèces"], amount: 50000, reference: "RET-1" })).status).toBe(201);

  sessionId = (await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId })).body.id;
  await sell(5, "Espèces");
  await sell(3, "Orange Money");
  const supplier = (await call(admin).post("/api/v1/suppliers").send({ name: "Grossiste", openingBalance: 30000 })).body;
  expect((await call(admin).post("/api/v1/supplier-payments").send({ supplierId: supplier.id, amount: 10000, paymentMethodId: methods["Espèces"] })).status).toBe(201);
  expect((await call(admin).post("/api/v1/finance/expenses").send({ categoryId, paymentMethodId: methods["Espèces"], amount: 5000, description: "Gasoil", expenseDate: TODAY })).status).toBe(201);
  // Créée par un employé sans droit de validation (celles d'un validateur sont payées aussitôt).
  await createUser({ username: "gerant", permissions: ["finance.expense_create"] });
  const gerant = await bearerFor(app, "gerant", "Utilisateur2026");
  const pending = await call(gerant).post("/api/v1/finance/expenses").send({ categoryId, paymentMethodId: methods["Virement"], amount: 250000, description: "Loyer", expenseDate: TODAY, reference: "V" });
  expect(pending.body.status).toBe("PENDING_APPROVAL");
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function closeSession() {
  const current = (await call(admin).get("/api/v1/cash/sessions/current")).body.session;
  const counts = current.methods.map((m: { paymentMethodId: string; name: string; expected: number }) => ({
    paymentMethodId: m.paymentMethodId,
    declaredAmount: m.name === "Espèces" ? 14000 : m.expected,
  }));
  expect(current.methods.find((m: { name: string }) => m.name === "Espèces").expected).toBe(15000);
  expect((await call(admin).post(`/api/v1/cash/sessions/${sessionId}/close`).send({ counts })).status).toBe(200);
}

describe("Rapports des finances", () => {
  it("recettes et dépenses : postes, résultat, dépenses à valider non comptées", async () => {
    const r = await report("/api/v1/reports/finances-recettes-depenses");
    expect(r.rows).toEqual([
      { nature: "Recette", label: "Ventes", count: 2, income: 48000, expense: null },
      { nature: "Recette", label: "Règlements de créances clients", count: 0, income: 0, expense: null },
      { nature: "Recette", label: "Prestations (acomptes et soldes)", count: 0, income: 0, expense: null },
      { nature: "Recette", label: "Remboursements aux clients", count: 0, income: 0, expense: null },
      { nature: "Dépense", label: "Règlements fournisseurs", count: 1, income: null, expense: 10000 },
      { nature: "Dépense", label: "Dépenses : Carburant", count: 1, income: null, expense: 5000 },
    ]);
    expect(r.summary).toEqual([
      { label: "Recettes (remboursements déduits)", value: 48000, type: "money" },
      { label: "Dépenses", value: 15000, type: "money" },
      { label: "dont règlements fournisseurs", value: 10000, type: "money" },
      { label: "dont dépenses de fonctionnement", value: 5000, type: "money" },
      { label: "Résultat de trésorerie", value: 33000, type: "money" },
      { label: "Dépenses à valider (1), non comptées", value: 250000, type: "money" },
    ]);
    expect(r.totals).toMatchObject({ income: 48000, expense: 15000 });
  });

  it("état par mode : solde au début, reçu, sorti, transferts, solde à la fin (écart de caisse validé compris)", async () => {
    await closeSession();
    await call(admin).post(`/api/v1/cash/sessions/${sessionId}/validate`).send({ note: "Manque" });

    const r = await report("/api/v1/reports/finances-modes");
    const row = (name: string) => r.rows.find((x: { method: string }) => x.method === name);
    expect(row("Espèces")).toEqual({ method: "Espèces", opening: 0, received: 130000, paid: 16000, transferIn: 50000, transferOut: 0, closing: 164000 });
    expect(row("Orange Money")).toEqual({ method: "Orange Money", opening: 0, received: 218000, paid: 0, transferIn: 0, transferOut: 50000, closing: 168000 });
    expect(r.totals).toEqual({ opening: 0, received: 348000, paid: 16000, transferIn: 50000, transferOut: 50000, closing: 332000 });

    // Même montant que l'écran Trésorerie.
    const treasury = (await call(admin).get("/api/v1/finance/treasury")).body;
    expect(treasury.totals.balance).toBe(332000);

    // Période qui commence demain : tout est dans le solde au début.
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const later = await report(`/api/v1/reports/finances-modes?from=${tomorrow}&to=${tomorrow}`);
    expect(later.rows.find((x: { method: string }) => x.method === "Espèces")).toMatchObject({ opening: 164000, received: 0, closing: 164000 });
  });

  it("clôtures : attendu, constaté, écart par mode ; à valider, validée, comptage à faire", async () => {
    await closeSession();
    const before = await report("/api/v1/reports/finances-clotures?etat=a_valider");
    expect(before.rows.map((x: { method: string; state: string }) => [x.method, x.state])).toEqual([
      ["Espèces", "À valider"],
      ["Orange Money", "À valider"],
    ]);
    await call(admin).post(`/api/v1/cash/sessions/${sessionId}/validate`).send({ note: "Manque" });

    // Session de la veille clôturée automatiquement, jamais comptée.
    await prisma.cashSession.create({
      data: { cashRegisterId: registerId, openedById: adminId, status: "CLOSED", autoClosed: true, openedAt: new Date(Date.now() - 3600_000), closedAt: new Date() },
    });

    const r = await report("/api/v1/reports/finances-clotures");
    expect(r.rows).toEqual([
      expect.objectContaining({ register: "Caisse 1", openedBy: "Admin Test", closedBy: "Admin Test", method: "Espèces", expected: 15000, declared: 14000, difference: -1000, state: "Validée", validatedBy: "Admin Test" }),
      expect.objectContaining({ method: "Orange Money", expected: 18000, declared: 18000, difference: 0, state: "Validée" }),
      expect.objectContaining({ closedBy: "Automatique (23 h 55)", method: "—", expected: null, state: "Comptage à faire", validatedBy: "—" }),
    ]);
    expect(r.summary).toEqual([
      { label: "Clôtures", value: 2, type: "count" },
      { label: "Clôtures avec un écart", value: 1, type: "count" },
      { label: "Manquants", value: 1000, type: "money" },
      { label: "Surplus", value: 0, type: "money" },
      { label: "Écart net", value: -1000, type: "money" },
      { label: "Écarts à valider", value: 0, type: "count" },
      { label: "Comptages à faire", value: 1, type: "count" },
    ]);
    expect((await report("/api/v1/reports/finances-clotures?etat=a_compter")).rows).toHaveLength(1);
    expect((await report("/api/v1/reports/finances-clotures?etat=avec_ecart")).rows).toHaveLength(2);
    expect((await report("/api/v1/reports/finances-clotures?etat=validees")).rows).toHaveLength(2);

    for (const key of ["finances-recettes-depenses", "finances-modes", "finances-clotures"]) {
      expect((await call(admin).get(`/api/v1/reports/${key}?format=pdf`)).status).toBe(200);
      expect((await call(admin).get(`/api/v1/reports/${key}?format=xlsx`)).status).toBe(200);
    }
  });
});
