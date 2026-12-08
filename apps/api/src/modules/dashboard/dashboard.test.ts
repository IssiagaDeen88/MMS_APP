import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, assignRegister, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Tableau de bord : chaque indicateur au franc près, alertes, graphique, masquage selon les droits. */

const app = createApp();
let admin: string;
let registerId: string;
let methods: Record<string, string>;
let products: Record<string, string>;
const TODAY = new Date().toISOString().slice(0, 10);

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  const branch = await prisma.branch.findFirstOrThrow();
  registerId = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } })).id;
  methods = Object.fromEntries((await prisma.paymentMethod.findMany({ where: { companyId: user.companyId } })).map((m) => [m.name, m.id]));
  products = {};
  for (const [name, salePrice, purchasePrice, quantity, alertThreshold] of [
    ["Coca-Cola 33 cl", 6000, 4500, 50, 10],
    ["Chargeur USB", 45000, 30000, 2, 5], // stock faible
    ["Clé USB", 80000, 55000, 0, 2], // rupture
  ] as const) {
    products[name] = (
      await call(admin)
        .post("/api/v1/products")
        .send({ name, salePrice, purchasePrice, alertThreshold, ...(quantity > 0 && { initialStock: { quantity, unitCost: purchasePrice } }) })
    ).body.id;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

function call(token: string) {
  return {
    get: (path: string) => request(app).get(path).set("Authorization", token),
    post: (path: string) => request(app).post(path).set("Authorization", token),
  };
}
async function sell(token: string, name: string, quantity: number, payments: { method: string; amount: number }[], customerId?: string) {
  let cart = (await call(token).get("/api/v1/carts/current")).body;
  cart = (await call(token).post(`/api/v1/carts/${cart.id}/items`).send({ productId: products[name], quantity })).body;
  if (customerId) cart = (await request(app).patch(`/api/v1/carts/${cart.id}`).set("Authorization", token).send({ customerId })).body;
  const res = await call(token)
    .post(`/api/v1/carts/${cart.id}/checkout`)
    .send({ expectedTotal: cart.totals.total, payments: payments.map((p) => ({ paymentMethodId: methods[p.method], amount: p.amount, ...(p.method !== "Espèces" && { reference: "REF" }) })) });
  expect(res.status).toBe(201);
  return res.body;
}
const dashboard = async (token: string, query = "") => {
  const res = await call(token).get(`/api/v1/dashboard${query}`);
  expect(res.status).toBe(200);
  return res.body;
};

describe("Tableau de bord", () => {
  it("chiffre d'affaires, bénéfice, recettes, stock, créances, dettes, prestations et alertes : au franc près", async () => {
    await call(admin).post("/api/v1/finance/adjustments").send({ paymentMethodId: methods["Espèces"], type: "opening_balance", direction: "in", amount: 100000, reason: "Départ" });
    await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId });

    // Ventes : 3 cocas (18 000, coût 13 500), puis retour d'un coca remboursé (6 000, coût 4 500).
    const sale = await sell(admin, "Coca-Cola 33 cl", 3, [{ method: "Espèces", amount: 18000 }]);
    await call(admin).post(`/api/v1/sales/${sale.id}/returns`).send({ reason: "Cassé", items: [{ saleItemId: sale.items[0].id, quantity: 1, restock: true }], refund: { paymentMethodId: methods["Espèces"] } });
    // Une vente annulée ne compte pas.
    const cancelled = await sell(admin, "Coca-Cola 33 cl", 1, [{ method: "Espèces", amount: 6000 }]);
    await call(admin).post(`/api/v1/sales/${cancelled.id}/cancel`).send({ reason: "Erreur de saisie" });

    // Prestation livrée et payée : 20 000. Une autre, en cours et en retard.
    const service = (await call(admin).post("/api/v1/services").send({ name: "Saisie de document", price: 20000 })).body;
    const order = (await call(admin).post("/api/v1/service-orders").send({ serviceId: service.id })).body;
    await call(admin).post(`/api/v1/service-orders/${order.id}/payments`).send({ amount: 20000, paymentMethodId: methods["Espèces"] });
    for (const s of ["IN_PROGRESS", "DONE", "DELIVERED"]) await call(admin).post(`/api/v1/service-orders/${order.id}/status`).send({ status: s });
    const late = (await call(admin).post("/api/v1/service-orders").send({ serviceId: service.id })).body;
    await prisma.serviceOrder.update({ where: { id: late.id }, data: { dueAt: new Date(Date.now() - 3 * 86_400_000) } });

    // Dépense payée : 5 000 ; une autre au-delà du seuil, en attente.
    const category = (await call(admin).post("/api/v1/finance/expense-categories").send({ name: "Transport" })).body;
    await call(admin).post("/api/v1/finance/expenses").send({ categoryId: category.id, paymentMethodId: methods["Espèces"], amount: 5000, description: "Taxi", expenseDate: TODAY });
    await prisma.company.updateMany({ data: { expenseApprovalThreshold: 10000 } });
    await createUser({ username: "gerant", permissions: ["finance.expense_create"] });
    const g = await bearerFor(app, "gerant", "Utilisateur2026");
    await call(g).post("/api/v1/finance/expenses").send({ categoryId: category.id, paymentMethodId: methods["Virement"], amount: 50000, description: "Climatiseur", expenseDate: TODAY, reference: "V" });

    // Créance au-delà de la limite (solde repris) ; facture fournisseur échue.
    await call(admin).post("/api/v1/customers").send({ name: "Client fidèle", creditLimit: 1000, openingBalance: 5000 });
    const supplier = (await call(admin).post("/api/v1/suppliers").send({ name: "Grossiste" })).body;
    await call(admin).post("/api/v1/supplier-invoices").send({ supplierId: supplier.id, invoiceDate: "2026-01-05", dueDate: "2026-01-20", amount: 30000 });

    const d = await dashboard(admin);
    expect(d.period).toMatchObject({ key: "jour", from: TODAY, to: TODAY });
    expect(d.revenue).toEqual({ total: 32000, sales: 12000, salesCount: 1, returns: 6000, services: 20000, servicesCount: 1, ownOnly: false });
    // Marge des ventes : 12 000 − (13 500 − 4 500) = 3 000 ; + prestation 20 000 − dépense 5 000.
    expect(d.profit).toEqual({ salesMargin: 3000, services: 20000, expenses: 5000, estimate: 18000 });
    // Encaissé : 18 000 − 6 000 remboursés + 20 000 (la vente annulée est sortie de la caisse).
    expect(d.cash).toEqual({ received: 32000, expenses: 5000 });
    expect(d.customers).toEqual({ total: 1, new: 1 });
    expect(d.receivables).toEqual({ total: 5000, customers: 1 });
    expect(d.payables).toEqual({ total: 30000, suppliers: 1, overdueCount: 1, overdueAmount: 30000 });
    // 48 cocas × 4 500 + 2 chargeurs × 30 000.
    expect(d.stock).toEqual({ value: 48 * 4500 + 2 * 30000, products: 2 });
    expect(d.services).toEqual({ pending: 1, inProgress: 0, done: 0, late: 1 });
    expect(d.balances.methods.find((m: { name: string }) => m.name === "Espèces")).toMatchObject({ balance: 100000 + 32000 - 5000, received: 100000 + 18000 + 20000 }); // le remboursement est une sortie
    expect(d.alerts).toEqual([
      { key: "stock_out", count: 1 },
      { key: "expenses_pending", count: 1, amount: 50000 },
      { key: "invoices_overdue", count: 1, amount: 30000 },
      { key: "services_late", count: 1 },
      { key: "credit_exceeded", count: 1, amount: 4000 },
      { key: "stock_low", count: 1 },
    ]);
    // Graphique 7 jours : un point par jour, aujourd'hui en dernier.
    expect(d.chart).toMatchObject({ range: "7j", unit: "day", revenue: true, expenses: true });
    expect(d.chart.points).toHaveLength(7);
    expect(d.chart.points.at(-1)).toEqual({ date: TODAY, revenue: 32000, expenses: 5000 });

    // 12 mois : un point par mois ; le mois courant porte tout.
    const year = await dashboard(admin, "?periode=12m&graphique=12m");
    expect(year.chart.points).toHaveLength(12);
    expect(year.chart.points.at(-1)).toMatchObject({ date: `${TODAY.slice(0, 7)}-01`, revenue: 32000, expenses: 5000 });
    expect(year.revenue.total).toBe(32000);
  });

  it("selon les droits : blocs masqués, ventes limitées au vendeur, accès refusé sans permission", async () => {
    await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId });
    await sell(admin, "Coca-Cola 33 cl", 2, [{ method: "Espèces", amount: 12000 }]);

    // Caissier : tableau de bord + ses ventes seulement.
    const cashier = await createUser({ username: "caissier", permissions: ["dashboard.view", "sales.view", "sales.create", "cash.open_close", "cash.collect"] });
    await prisma.rolePermission.updateMany({ where: { role: { users: { some: { userId: cashier.id } } }, permission: "sales.view" }, data: { scope: "OWN" } });
    const c = await bearerFor(app, "caissier", "Utilisateur2026");
    const register2 = await prisma.cashRegister.create({ data: { branchId: (await prisma.branch.findFirstOrThrow()).id, name: "Caisse 2" } });
    await assignRegister(register2.id, cashier.id);
    await call(c).post("/api/v1/cash/sessions").send({ cashRegisterId: register2.id });
    await sell(c, "Coca-Cola 33 cl", 1, [{ method: "Espèces", amount: 6000 }]);

    const mine = await dashboard(c);
    expect(mine.revenue).toEqual({ total: 6000, sales: 6000, salesCount: 1, returns: 0, ownOnly: true });
    for (const hidden of ["profit", "cash", "balances", "stock", "customers", "receivables", "payables", "services"]) expect(mine).not.toHaveProperty(hidden);
    expect(mine.alerts).toEqual([]);
    expect(mine.chart).toMatchObject({ revenue: true, expenses: false });

    // L'administrateur voit toutes les ventes.
    expect((await dashboard(admin)).revenue.sales).toBe(18000);

    // Sans « Consulter le tableau de bord » : refusé.
    await createUser({ username: "vendeur", permissions: ["sales.view"] });
    const v = await bearerFor(app, "vendeur", "Utilisateur2026");
    expect((await call(v).get("/api/v1/dashboard")).status).toBe(403);
    expect((await call(admin).get("/api/v1/dashboard?periode=semaine")).status).toBe(400);
  });
});

describe("Mon activité (mobile)", () => {
  it("mes ventes (retours déduits), mes prestations livrées et mes dépenses validées : jour, mois, année ; jamais celles des autres", async () => {
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 10));
    const yearStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1, 10));
    // Selon la date du jour, une date « plus tôt ce mois » ou « plus tôt cette année » n'existe pas toujours.
    const earlierThisMonth = now.getUTCDate() > 1 ? monthStart : null;
    const earlierThisYear = now.getUTCMonth() > 0 ? yearStart : null;
    const lastYear = new Date(Date.UTC(now.getUTCFullYear() - 1, 5, 15));

    const vendeur = await createUser({ username: "vendeur", permissions: ["sales.view", "sales.create", "sales.cancel", "cash.open_close", "cash.collect", "finance.expense_create", "services.view", "services.create"] });
    const v = await bearerFor(app, "vendeur", "Utilisateur2026");
    await call(v).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId });
    await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: (await prisma.cashRegister.create({ data: { branchId: (await prisma.branch.findFirstOrThrow()).id, name: "Caisse 2" } })).id });

    // Ventes du vendeur : 2 cocas aujourd'hui (12 000) dont 1 retourné (−6 000) ; d'autres ventes antidatées.
    const sale = await sell(v, "Coca-Cola 33 cl", 2, [{ method: "Espèces", amount: 12000 }]);
    expect((await call(v).post(`/api/v1/sales/${sale.id}/returns`).send({ reason: "Cassé", items: [{ saleItemId: sale.items[0].id, quantity: 1, restock: true }], refund: { paymentMethodId: methods["Espèces"] } })).status).toBe(201);
    const backdate = async (at: Date) => {
      const s = await sell(v, "Coca-Cola 33 cl", 1, [{ method: "Espèces", amount: 6000 }]);
      await prisma.sale.update({ where: { id: s.id }, data: { createdAt: at } });
    };
    if (earlierThisMonth) await backdate(earlierThisMonth);
    if (earlierThisYear) await backdate(earlierThisYear);
    await backdate(lastYear);
    // Vente annulée : ne compte pas. Vente de l'administrateur : pas la sienne.
    const cancelled = await sell(v, "Coca-Cola 33 cl", 1, [{ method: "Espèces", amount: 6000 }]);
    expect((await call(v).post(`/api/v1/sales/${cancelled.id}/cancel`).send({ reason: "Erreur" })).status).toBe(200);
    await sell(admin, "Coca-Cola 33 cl", 3, [{ method: "Espèces", amount: 18000 }]);

    // Prestation qui lui est attribuée, livrée aujourd'hui : 20 000. Une autre non livrée.
    const service = (await call(admin).post("/api/v1/services").send({ name: "Saisie de document", price: 20000 })).body;
    const order = (await call(admin).post("/api/v1/service-orders").send({ serviceId: service.id, assignedToId: vendeur.id })).body;
    await call(admin).post(`/api/v1/service-orders/${order.id}/payments`).send({ amount: 20000, paymentMethodId: methods["Espèces"] });
    for (const st of ["IN_PROGRESS", "DONE", "DELIVERED"]) expect((await call(admin).post(`/api/v1/service-orders/${order.id}/status`).send({ status: st })).status).toBe(200);
    await call(admin).post("/api/v1/service-orders").send({ serviceId: service.id, assignedToId: vendeur.id });

    // Dépenses : 5 000 validée ; 50 000 en attente (au-delà du seuil) ; une rejetée ; une de l'administrateur.
    await call(admin).post("/api/v1/finance/adjustments").send({ paymentMethodId: methods["Espèces"], type: "opening_balance", direction: "in", amount: 100000, reason: "Départ" });
    const category = (await call(admin).post("/api/v1/finance/expense-categories").send({ name: "Transport" })).body;
    const expense = (amount: number, token = v) =>
      call(token).post("/api/v1/finance/expenses").send({ categoryId: category.id, paymentMethodId: methods["Espèces"], amount, description: "Taxi", expenseDate: TODAY });
    expect((await expense(5000)).status).toBe(201);
    await prisma.company.updateMany({ data: { expenseApprovalThreshold: 10000 } });
    expect((await expense(50000)).body.status).toBe("PENDING_APPROVAL");
    const rejected = (await expense(30000)).body;
    await prisma.expense.update({ where: { id: rejected.id }, data: { status: "REJECTED" } });
    await expense(7000, admin);

    const res = await call(v).get("/api/v1/dashboard/mine");
    expect(res.status).toBe(200);
    const day = { revenue: { total: 26000, sales: 6000, salesCount: 1, services: 20000, servicesCount: 1 }, expenses: { total: 5000, count: 1, pending: 50000, pendingCount: 1 } };
    expect(res.body.jour).toEqual(day);
    const m = earlierThisMonth ? 1 : 0;
    const y = m + (earlierThisYear ? 1 : 0);
    expect(res.body.mois.revenue).toEqual({ ...day.revenue, total: 26000 + m * 6000, sales: 6000 + m * 6000, salesCount: 1 + m });
    expect(res.body.annee.revenue).toEqual({ ...day.revenue, total: 26000 + y * 6000, sales: 6000 + y * 6000, salesCount: 1 + y });
    expect(res.body.annee.expenses).toEqual(day.expenses);

    // Un autre employé ne voit que ses propres chiffres (ici, rien).
    await createUser({ username: "autre" });
    const other = (await call(await bearerFor(app, "autre", "Utilisateur2026")).get("/api/v1/dashboard/mine")).body;
    expect(other.annee).toEqual({ revenue: { total: 0, sales: 0, salesCount: 0, services: 0, servicesCount: 0 }, expenses: { total: 0, count: 0, pending: 0, pendingCount: 0 } });
    expect((await request(app).get("/api/v1/dashboard/mine")).status).toBe(401);
  });
});

