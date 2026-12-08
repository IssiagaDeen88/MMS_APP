import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Finances : soldes par mode, journal, dépenses (seuil, validation), transferts, écarts de caisse. */

const app = createApp();
let admin: string;
let registerId: string;
let methods: Record<string, string>;
let productId: string;
let categoryId: string;
const YEAR = new Date().getUTCFullYear();
const TODAY = new Date().toISOString().slice(0, 10);

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  const branch = await prisma.branch.findFirstOrThrow();
  registerId = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } })).id;
  methods = Object.fromEntries((await prisma.paymentMethod.findMany({ where: { companyId: user.companyId } })).map((m) => [m.name, m.id]));
  productId = (await call(admin).post("/api/v1/products").send({ name: "Coca-Cola 33 cl", salePrice: 6000, purchasePrice: 4500, initialStock: { quantity: 50, unitCost: 4500 } })).body.id;
  categoryId = (await call(admin).post("/api/v1/finance/expense-categories").send({ name: "Carburant" })).body.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

function call(token: string) {
  return {
    get: (path: string) => request(app).get(path).set("Authorization", token),
    post: (path: string) => request(app).post(path).set("Authorization", token),
    put: (path: string) => request(app).put(path).set("Authorization", token),
  };
}
async function sell(token: string, quantity: number, method: string) {
  const cart = (await call(token).post(`/api/v1/carts/${(await call(token).get("/api/v1/carts/current")).body.id}/items`).send({ productId, quantity })).body;
  const res = await call(token)
    .post(`/api/v1/carts/${cart.id}/checkout`)
    .send({ expectedTotal: cart.totals.total, payments: [{ paymentMethodId: methods[method], amount: cart.totals.total, ...(method !== "Espèces" && { reference: "REF" }) }] });
  expect(res.status).toBe(201);
}
const setOpening = (method: string, amount: number) =>
  call(admin).post("/api/v1/finance/adjustments").send({ paymentMethodId: methods[method], type: "opening_balance", direction: "in", amount, reason: "Argent présent au démarrage" });
const treasury = async (query = "") => (await call(admin).get(`/api/v1/finance/treasury${query}`)).body;
const line = (t: { methods: { name: string }[] }, name: string) => t.methods.find((m) => m.name === name) as unknown as { opening: number; received: number; paid: number; balance: number; detail: { kind: string; received: number; paid: number }[] };
const expectedOf = async (token: string, name: string) =>
  (await call(token).get("/api/v1/cash/sessions/current")).body.session.methods.find((m: { name: string }) => m.name === name);

describe("Trésorerie", () => {
  it("solde de départ, ventes, règlement fournisseur : reçu, sorti et solde par mode ; période", async () => {
    const opening = (method: string, amount: number) =>
      call(admin).post("/api/v1/finance/adjustments").send({ paymentMethodId: methods[method], type: "opening_balance", direction: "in", amount, reason: "Argent présent au démarrage" });
    expect((await opening("Espèces", 500000)).status).toBe(201);
    await opening("Orange Money", 200000);
    expect((await opening("Espèces", 1)).body.error.code).toBe("OPENING_EXISTS");

    await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId });
    await sell(admin, 2, "Espèces"); // 12 000
    await sell(admin, 3, "Orange Money"); // 18 000
    const supplier = (await call(admin).post("/api/v1/suppliers").send({ name: "Grossiste", openingBalance: 30000 })).body;
    await call(admin).post("/api/v1/supplier-payments").send({ supplierId: supplier.id, amount: 10000, paymentMethodId: methods["Espèces"] });

    let t = await treasury();
    expect(line(t, "Espèces")).toMatchObject({ opening: 0, received: 512000, paid: 10000, balance: 502000 });
    expect(line(t, "Espèces").detail).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "opening_balance", received: 500000 }), expect.objectContaining({ kind: "sale", received: 12000 }), expect.objectContaining({ kind: "supplier_payment", paid: 10000 })]),
    );
    expect(line(t, "Orange Money")).toMatchObject({ received: 218000, balance: 218000 });
    expect(t.totals).toMatchObject({ received: 730000, paid: 10000, balance: 720000 });

    // Période après aujourd'hui : rien dans la période, tout dans le solde d'ouverture.
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    t = await treasury(`?from=${tomorrow}`);
    expect(line(t, "Espèces")).toMatchObject({ opening: 502000, received: 0, paid: 0, balance: 502000 });

    // Correction en sortie : jamais plus que le solde.
    expect((await call(admin).post("/api/v1/finance/adjustments").send({ paymentMethodId: methods["Orange Money"], type: "adjustment", direction: "out", amount: 999999, reason: "Frais" })).body.error.code).toBe("INSUFFICIENT_BALANCE");
    await call(admin).post("/api/v1/finance/adjustments").send({ paymentMethodId: methods["Orange Money"], type: "adjustment", direction: "out", amount: 1800, reason: "Frais de retrait OM" });
    expect(line(await treasury(), "Orange Money").balance).toBe(216200);

    // Journal : chaque opération, filtres et export.
    const journal = (await call(admin).get("/api/v1/finance/journal")).body;
    expect(journal.total).toBe(6);
    expect(journal.summary).toEqual({ received: 730000, paid: 11800 });
    const out = (await call(admin).get(`/api/v1/finance/journal?direction=out&paymentMethodId=${methods["Espèces"]}`)).body;
    expect(out.items).toEqual([expect.objectContaining({ kind: "supplier_payment", amount: -10000, label: "Grossiste", by: "Admin Test" })]);
    const csv = await call(admin).get("/api/v1/finance/journal/export");
    expect(csv.text).toContain("Frais de retrait OM");
  });

  it("transferts : un mode baisse, l'autre monte, total inchangé ; attendu de la caisse ; annulation", async () => {
    await call(admin).post("/api/v1/finance/adjustments").send({ paymentMethodId: methods["Orange Money"], type: "opening_balance", direction: "in", amount: 300000, reason: "Départ" });
    await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId, openingFloat: 20000 });
    const bad = await call(admin).post("/api/v1/finance/transfers").send({ fromPaymentMethodId: methods["Orange Money"], toPaymentMethodId: methods["Espèces"], amount: 400000, reference: "R" });
    expect(bad.body.error.code).toBe("INSUFFICIENT_BALANCE");
    expect((await call(admin).post("/api/v1/finance/transfers").send({ fromPaymentMethodId: methods["Orange Money"], toPaymentMethodId: methods["Espèces"], amount: 100000 })).body.error.code).toBe("REFERENCE_REQUIRED");

    const transfer = await call(admin).post("/api/v1/finance/transfers").send({ fromPaymentMethodId: methods["Orange Money"], toPaymentMethodId: methods["Espèces"], amount: 100000, reference: "RET-OM-1" });
    expect(transfer.status).toBe(201);
    expect(transfer.body).toMatchObject({ from: { name: "Orange Money" }, to: { name: "Espèces" }, cashRegister: "Caisse 1", canCancel: true });
    const t = await treasury();
    expect(line(t, "Orange Money").balance).toBe(200000);
    expect(line(t, "Espèces").balance).toBe(100000);
    expect(t.totals.balance).toBe(300000);
    expect(await expectedOf(admin, "Espèces")).toMatchObject({ transfers: 100000, expected: 120000 });
    expect(await expectedOf(admin, "Orange Money")).toMatchObject({ transfers: -100000 });

    await call(admin).post(`/api/v1/finance/transfers/${transfer.body.id}/cancel`).send({ reason: "Erreur de montant" });
    expect(line(await treasury(), "Espèces").balance).toBe(0);
    expect((await expectedOf(admin, "Espèces")).expected).toBe(20000);
  });

  it("écart de caisse validé : compté dans le solde du mode", async () => {
    const session = (await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId })).body;
    await sell(admin, 5, "Espèces"); // 30 000 attendus
    const current = (await call(admin).get("/api/v1/cash/sessions/current")).body.session;
    const counts = current.methods.map((m: { paymentMethodId: string; name: string; expected: number }) => ({ paymentMethodId: m.paymentMethodId, declaredAmount: m.name === "Espèces" ? 28000 : m.expected }));
    await call(admin).post(`/api/v1/cash/sessions/${session.id}/close`).send({ counts });
    expect(line(await treasury(), "Espèces").balance).toBe(30000); // pas encore validé
    await call(admin).post(`/api/v1/cash/sessions/${session.id}/validate`).send({ note: "Manque constaté" });
    const espèces = line(await treasury(), "Espèces");
    expect(espèces.balance).toBe(28000);
    expect(espèces.detail).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "cash_difference", paid: 2000 })]));
  });
});

describe("Dépenses", () => {
  it("sous le seuil : payée aussitôt (depuis la caisse) ; au-delà : à valider, puis validée ou rejetée", async () => {
    await prisma.company.updateMany({ data: { expenseApprovalThreshold: 100000 } });
    await createUser({ username: "gerant", permissions: ["finance.expense_create", "cash.open_close", "cash.collect", "cash.view", "sales.create"] });
    const g = await bearerFor(app, "gerant", "Utilisateur2026");
    await setOpening("Espèces", 100000);

    // Jamais plus que le solde du mode : Virement est vide.
    const noBalance = await call(g).post("/api/v1/finance/expenses").send({ categoryId, paymentMethodId: methods["Virement"], amount: 5000, description: "Frais bancaires", expenseDate: TODAY, reference: "VIR-1" });
    expect(noBalance.status).toBe(409);
    expect(noBalance.body.error.code).toBe("INSUFFICIENT_BALANCE");
    await call(g).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId, openingFloat: 60000 });

    const tooMuchCash = await call(g).post("/api/v1/finance/expenses").send({ categoryId, paymentMethodId: methods["Espèces"], amount: 80000, description: "Gasoil groupe", expenseDate: TODAY });
    expect(tooMuchCash.body.error.code).toBe("INSUFFICIENT_CASH");
    const small = await call(g).post("/api/v1/finance/expenses").send({ categoryId, paymentMethodId: methods["Espèces"], amount: 50000, description: "Gasoil groupe", expenseDate: TODAY });
    expect(small.status).toBe(201);
    expect(small.body).toMatchObject({ number: `DEP-${YEAR}-000001`, status: "APPROVED", cashRegister: "Caisse 1", canApprove: false });
    expect(await expectedOf(g, "Espèces")).toMatchObject({ paidOut: 50000, expected: 10000 });

    // Au-delà du seuil : à valider, aucun solde touché.
    const big = await call(g).post("/api/v1/finance/expenses").send({ categoryId, paymentMethodId: methods["Virement"], amount: 250000, description: "Loyer novembre", expenseDate: TODAY, reference: "VIR-77" });
    expect(big.body).toMatchObject({ status: "PENDING_APPROVAL", paidAt: null, cashRegister: null });
    expect((await call(g).post(`/api/v1/finance/expenses/${big.body.id}/approve`)).status).toBe(403);
    // Validation impossible tant que le solde ne suffit pas.
    expect((await call(admin).post(`/api/v1/finance/expenses/${big.body.id}/approve`)).body.error.code).toBe("INSUFFICIENT_BALANCE");
    await setOpening("Virement", 300000);
    let virement = line(await treasury(), "Virement");
    expect(virement?.paid ?? 0).toBe(0);

    // Le gérant ne voit que ses dépenses ; l'admin voit tout et le compteur « à valider ».
    const list = (await call(admin).get("/api/v1/finance/expenses")).body;
    expect(list.summary).toEqual({ paid: 50000, pendingCount: 1, pendingTotal: 250000 });
    const approved = await call(admin).post(`/api/v1/finance/expenses/${big.body.id}/approve`);
    expect(approved.body).toMatchObject({ status: "APPROVED", decision: { by: "Admin Test" } });
    virement = line(await treasury(), "Virement");
    expect(virement).toMatchObject({ paid: 250000, balance: 50000 });

    // Rejet motivé.
    const other = (await call(g).post("/api/v1/finance/expenses").send({ categoryId, paymentMethodId: methods["Virement"], amount: 120000, description: "Achat climatiseur", expenseDate: TODAY, reference: "V" })).body;
    expect((await call(admin).post(`/api/v1/finance/expenses/${other.id}/reject`).send({ reason: "" })).status).toBe(400);
    expect((await call(admin).post(`/api/v1/finance/expenses/${other.id}/reject`).send({ reason: "Pas prévu au budget" })).body).toMatchObject({ status: "REJECTED", decision: { reason: "Pas prévu au budget" } });

    // Annulation d'une dépense payée : validateur seulement ; l'argent revient dans la caisse.
    expect((await call(g).post(`/api/v1/finance/expenses/${small.body.id}/cancel`).send({ reason: "Erreur" })).status).toBe(403);
    expect((await call(admin).post(`/api/v1/finance/expenses/${small.body.id}/cancel`).send({ reason: "Saisie en double" })).body.status).toBe("CANCELLED");
    expect((await expectedOf(g, "Espèces")).expected).toBe(60000);

    // Export : finance.export seulement.
    expect((await call(g).get("/api/v1/finance/expenses/export")).status).toBe(403);
    expect((await call(admin).get("/api/v1/finance/expenses/export")).text).toContain("Loyer novembre");
  });

  it("justificatif : photo ou PDF de 2 Mo au plus, type contrôlé sur le contenu", async () => {
    await setOpening("Espèces", 10000);
    const expense = (await call(admin).post("/api/v1/finance/expenses").send({ categoryId, paymentMethodId: methods["Espèces"], amount: 5000, description: "Ramette de papier", expenseDate: TODAY })).body;
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100)]);
    const fake = Buffer.from("<html>pas une image</html>");
    expect((await call(admin).put(`/api/v1/finance/expenses/${expense.id}/attachment`).set("Content-Type", "image/png").send(fake)).body.error.code).toBe("INVALID_FILE");
    const ok = await call(admin).put(`/api/v1/finance/expenses/${expense.id}/attachment`).set("Content-Type", "image/png").set("X-File-Name", encodeURIComponent("reçu papeterie.png")).send(png);
    expect(ok.body.attachment).toMatchObject({ mimeType: "image/png", size: 108, fileName: "reçu papeterie.png" });
    const file = await call(admin).get(`/api/v1/finance/expenses/${expense.id}/attachment`);
    expect(file.headers["content-type"]).toBe("image/png");
    expect(file.body.length).toBe(108);
  });

  it("catégories : noms uniques ; une catégorie désactivée n'accepte plus de dépense", async () => {
    expect((await call(admin).post("/api/v1/finance/expense-categories").send({ name: "carburant" })).body.error.code).toBe("NAME_IN_USE");
    await request(app).patch(`/api/v1/finance/expense-categories/${categoryId}`).set("Authorization", admin).send({ isActive: false });
    const res = await call(admin).post("/api/v1/finance/expenses").send({ categoryId, paymentMethodId: methods["Espèces"], amount: 1000, description: "X", expenseDate: TODAY });
    expect(res.body.error.code).toBe("CATEGORY_INACTIVE");
  });
});
