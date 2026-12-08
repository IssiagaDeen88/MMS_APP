import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Services : catalogue, prestations (statuts, attribution), acomptes, livraison à crédit, annulation. */

const app = createApp();
let admin: string;
let registerId: string;
let methods: Record<string, string>;
let serviceId: string;
const YEAR = new Date().getUTCFullYear();

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  const branch = await prisma.branch.findFirstOrThrow();
  registerId = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } })).id;
  methods = Object.fromEntries((await prisma.paymentMethod.findMany({ where: { companyId: user.companyId } })).map((m) => [m.name, m.id]));
  const category = (await call(admin).post("/api/v1/service-categories").send({ name: "Réparation" })).body;
  serviceId = (await call(admin).post("/api/v1/services").send({ name: "Réparation écran", categoryId: category.id, price: 150000 })).body.id;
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
const balanceOf = async (id: string) => Number((await prisma.customer.findUniqueOrThrow({ where: { id } })).balance);
const cashExpected = async (token: string) =>
  (await call(token).get("/api/v1/cash/sessions/current")).body.session.methods.find((m: { name: string }) => m.name === "Espèces").expected;
const status = (token: string, id: string, s: string, note?: string) => call(token).post(`/api/v1/service-orders/${id}/status`).send({ status: s, note });

describe("Catalogue", () => {
  it("catégories et services : noms uniques, tarif, désactivation", async () => {
    expect((await call(admin).post("/api/v1/service-categories").send({ name: "réparation" })).body.error.code).toBe("NAME_IN_USE");
    expect((await call(admin).post("/api/v1/services").send({ name: "RÉPARATION ÉCRAN", price: 1 })).body.error.code).toBe("NAME_IN_USE");
    const list = (await call(admin).get("/api/v1/services")).body;
    expect(list).toEqual([expect.objectContaining({ name: "Réparation écran", price: 150000, category: expect.objectContaining({ name: "Réparation" }) })]);

    await call(admin).patch(`/api/v1/services/${serviceId}`).send({ isActive: false, price: 175000 });
    expect((await call(admin).get("/api/v1/services")).body).toHaveLength(0);
    expect((await call(admin).get("/api/v1/services?status=all")).body[0]).toMatchObject({ isActive: false, price: 175000 });
    expect((await call(admin).post("/api/v1/service-orders").send({ serviceId })).body.error.code).toBe("SERVICE_INACTIVE");

    await createUser({ username: "agent", permissions: ["services.view"] });
    const agent = await bearerFor(app, "agent", "Utilisateur2026");
    expect((await call(agent).post("/api/v1/services").send({ name: "X", price: 1 })).status).toBe(403);
  });
});

describe("Prestations", () => {
  it("demande → attribution → statuts historisés → acompte → livraison à crédit → règlement de la créance", async () => {
    const client = (await call(admin).post("/api/v1/customers").send({ name: "Mamadou Bah", creditLimit: 100000 })).body;
    const tech = await createUser({ username: "tech", permissions: ["services.view", "services.update"] });

    const created = await call(admin)
      .post("/api/v1/service-orders")
      .send({ serviceId, customerId: client.id, description: "Écran Samsung A12 cassé", discount: 10000, assignedToId: tech.id });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      number: `PRE-${YEAR}-000001`,
      status: "PENDING",
      price: 150000,
      total: 140000,
      due: 140000,
      assignedTo: { id: tech.id },
      nextStatuses: ["IN_PROGRESS"],
    });
    const id = created.body.id;

    // Transitions : pas de saut d'étape.
    expect((await status(admin, id, "DONE")).body.error.code).toBe("INVALID_TRANSITION");
    const t = await bearerFor(app, "tech", "Utilisateur2026");
    expect((await status(t, id, "IN_PROGRESS", "Pièce commandée")).body.status).toBe("IN_PROGRESS");
    expect((await status(t, id, "DONE")).body.status).toBe("DONE");

    // Acompte : caisse ouverte obligatoire ; jamais plus que le reste dû.
    expect((await call(admin).post(`/api/v1/service-orders/${id}/payments`).send({ amount: 50000, paymentMethodId: methods["Espèces"] })).body.error.code).toBe("NO_CASH_SESSION");
    await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId, openingFloat: 0 });
    expect((await call(admin).post(`/api/v1/service-orders/${id}/payments`).send({ amount: 200000, paymentMethodId: methods["Espèces"] })).body.error.code).toBe("OVERPAYMENT");
    const receipt = await call(admin).post(`/api/v1/service-orders/${id}/payments`).send({ amount: 50000, paymentMethodId: methods["Espèces"], tendered: 60000 });
    expect(receipt.status).toBe(201);
    expect(receipt.body).toMatchObject({ number: `REC-${YEAR}-000001`, amount: 50000, change: 10000, allocations: [{ kind: "service", number: `PRE-${YEAR}-000001`, amount: 50000 }] });
    expect(await cashExpected(admin)).toBe(50000);

    // Livraison avec 90 000 dus : le technicien sans droit de crédit ne peut pas ; l'admin oui (plafond 100 000).
    expect((await status(t, id, "DELIVERED")).body.error.code).toBe("CREDIT_FORBIDDEN");
    const delivered = await status(admin, id, "DELIVERED", "Remis au client");
    expect(delivered.body).toMatchObject({ status: "DELIVERED", creditAmount: 90000, due: 90000, nextStatuses: [], canCancel: false, canEdit: false });
    expect(delivered.body.history.map((h: { to: string }) => h.to)).toEqual(["PENDING", "IN_PROGRESS", "DONE", "DELIVERED"]);
    expect(delivered.body.history[1]).toMatchObject({ note: "Pièce commandée", by: "Utilisateur tech" });
    expect(await balanceOf(client.id)).toBe(90000);

    // Règlement de la créance depuis la fiche client : il solde la prestation.
    const settle = await call(admin).post(`/api/v1/customers/${client.id}/payments`).send({ amount: 90000, paymentMethodId: methods["Espèces"] });
    expect(settle.status).toBe(201);
    expect(settle.body.allocations).toEqual([expect.objectContaining({ kind: "service", serviceOrderId: id, amount: 90000 })]);
    expect(await balanceOf(client.id)).toBe(0);
    expect((await call(admin).get(`/api/v1/service-orders/${id}`)).body).toMatchObject({ paidAmount: 140000, due: 0, canPay: false });

    // Liste : filtres et compteurs.
    const list = (await call(admin).get(`/api/v1/service-orders?customerId=${client.id}`)).body;
    expect(list).toMatchObject({ total: 1, summary: { pending: 0, inProgress: 0, done: 0 } });
  });

  it("livraison sans client identifié : le solde doit être encaissé ; plafond de crédit respecté", async () => {
    const anonymous = (await call(admin).post("/api/v1/service-orders").send({ serviceId, price: 20000 })).body;
    await status(admin, anonymous.id, "IN_PROGRESS");
    await status(admin, anonymous.id, "DONE");
    expect((await status(admin, anonymous.id, "DELIVERED")).body.error.code).toBe("PAYMENT_REQUIRED");
    await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId });
    await call(admin).post(`/api/v1/service-orders/${anonymous.id}/payments`).send({ amount: 20000, paymentMethodId: methods["Orange Money"], reference: "OM-1" });
    expect((await status(admin, anonymous.id, "DELIVERED")).body).toMatchObject({ status: "DELIVERED", creditAmount: 0 });

    const client = (await call(admin).post("/api/v1/customers").send({ name: "Sans crédit" })).body;
    const order = (await call(admin).post("/api/v1/service-orders").send({ serviceId, customerId: client.id })).body;
    await status(admin, order.id, "IN_PROGRESS");
    await status(admin, order.id, "DONE");
    expect((await status(admin, order.id, "DELIVERED")).body.error.code).toBe("CREDIT_LIMIT_EXCEEDED");
  });

  it("annulation : motif, remboursement des acomptes depuis la caisse ; modification bornée par l'acompte", async () => {
    const order = (await call(admin).post("/api/v1/service-orders").send({ serviceId })).body;
    await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId, openingFloat: 10000 });
    await call(admin).post(`/api/v1/service-orders/${order.id}/payments`).send({ amount: 60000, paymentMethodId: methods["Espèces"] });
    expect(await cashExpected(admin)).toBe(70000);

    expect((await call(admin).patch(`/api/v1/service-orders/${order.id}`).send({ price: 50000 })).body.error.code).toBe("TOTAL_BELOW_PAID");
    expect((await call(admin).patch(`/api/v1/service-orders/${order.id}`).send({ price: 160000, discount: 5000 })).body).toMatchObject({ total: 155000, due: 95000 });

    expect((await call(admin).post(`/api/v1/service-orders/${order.id}/cancel`).send({ reason: "Client parti" })).body.error.code).toBe("REFUND_METHOD_REQUIRED");
    const cancelled = await call(admin).post(`/api/v1/service-orders/${order.id}/cancel`).send({ reason: "Client parti", refund: { paymentMethodId: methods["Espèces"] } });
    expect(cancelled.body).toMatchObject({ status: "CANCELLED", paidAmount: 0, due: 0, cancellation: { reason: "Client parti" } });
    expect(cancelled.body.payments.map((p: { type: string; amount: number }) => [p.type, p.amount])).toEqual([
      ["payment", 60000],
      ["refund", -60000],
    ]);
    expect(await cashExpected(admin)).toBe(10000);
    expect((await status(admin, order.id, "IN_PROGRESS")).body.error.code).toBe("INVALID_TRANSITION");
  });

  it("périmètre « ses propres données » : l'employé ne voit que ses prestations", async () => {
    const mine = await createUser({ username: "tech", permissions: ["services.view", "services.update"] });
    await prisma.rolePermission.updateMany({ where: { permission: "services.view", role: { name: "Rôle tech" } }, data: { scope: "OWN" } });
    const t = await bearerFor(app, "tech", "Utilisateur2026");
    const a = (await call(admin).post("/api/v1/service-orders").send({ serviceId, assignedToId: mine.id })).body;
    const b = (await call(admin).post("/api/v1/service-orders").send({ serviceId })).body;
    const list = (await call(t).get("/api/v1/service-orders")).body;
    expect(list.items.map((o: { id: string }) => o.id)).toEqual([a.id]);
    expect((await call(t).get(`/api/v1/service-orders/${b.id}`)).status).toBe(404);
    expect((await status(t, b.id, "IN_PROGRESS")).status).toBe(404);
    expect((await call(t).post(`/api/v1/service-orders/${a.id}/assign`).send({ assignedToId: null })).status).toBe(403);
  });
});
