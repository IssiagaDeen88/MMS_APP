import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Rapports des prestations : journal (statuts, retard, reste dû) et regroupement par service ou catégorie. */

const app = createApp();
let admin: string;
let orders: { delivered: { id: string; number: string }; late: { id: string; number: string }; cancelled: { id: string; number: string } };

const call = (token: string) => ({
  get: (path: string) => request(app).get(path).set("Authorization", token),
  post: (path: string) => request(app).post(path).set("Authorization", token),
});
const report = async (path: string) => {
  const res = await call(admin).get(path);
  expect(res.status).toBe(200);
  return res.body;
};
const numbers = (r: { rows: { number: string }[] }) => r.rows.map((x) => x.number);

/**
 * - Réparation écran (catégorie Réparation, 150 000) pour Mamadou : remise 10 000 → 140 000, acompte 50 000,
 *   livrée : 90 000 passent en créance du client ;
 * - Réparation écran au comptoir à 20 000, non attribuée, date promise dépassée (en retard) ;
 * - Photocopie (sans catégorie) à 1 000, annulée.
 */
beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  const branch = await prisma.branch.findFirstOrThrow();
  const registerId = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } })).id;
  const cash = (await prisma.paymentMethod.findFirstOrThrow({ where: { companyId: user.companyId, name: "Espèces" } })).id;
  const category = (await call(admin).post("/api/v1/service-categories").send({ name: "Réparation" })).body;
  const repair = (await call(admin).post("/api/v1/services").send({ name: "Réparation écran", categoryId: category.id, price: 150000 })).body.id;
  const copy = (await call(admin).post("/api/v1/services").send({ name: "Photocopie", price: 1000 })).body.id;
  const client = (await call(admin).post("/api/v1/customers").send({ name: "Mamadou Bah", creditLimit: 100000 })).body;

  const delivered = (await call(admin).post("/api/v1/service-orders").send({ serviceId: repair, customerId: client.id, discount: 10000, description: "Samsung A12" })).body;
  await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId, openingFloat: 0 });
  expect((await call(admin).post(`/api/v1/service-orders/${delivered.id}/payments`).send({ amount: 50000, paymentMethodId: cash })).status).toBe(201);
  for (const s of ["IN_PROGRESS", "DONE", "DELIVERED"]) expect((await call(admin).post(`/api/v1/service-orders/${delivered.id}/status`).send({ status: s })).status).toBe(200);

  const late = (await call(admin).post("/api/v1/service-orders").send({ serviceId: repair, price: 20000 })).body;
  await prisma.serviceOrder.update({ where: { id: late.id }, data: { dueAt: new Date(Date.now() - 3 * 86_400_000) } });

  const cancelled = (await call(admin).post("/api/v1/service-orders").send({ serviceId: copy })).body;
  expect((await call(admin).post(`/api/v1/service-orders/${cancelled.id}/cancel`).send({ reason: "Erreur de saisie" })).status).toBe(200);
  orders = { delivered, late, cancelled };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Rapports des prestations", () => {
  it("journal : statut (dont retard), versé, reste dû, passé en créance ; annulées sans montant", async () => {
    const r = await report("/api/v1/reports/prestations-journal");
    expect(r).toMatchObject({ key: "prestations-journal", title: "Prestations par période", truncated: false });
    expect(r.rows).toEqual([
      expect.objectContaining({
        number: orders.delivered.number,
        service: "Réparation écran — Samsung A12",
        customer: "Mamadou Bah",
        assignedTo: "Non attribuée",
        status: "Livré",
        total: 140000,
        paid: 50000,
        due: 90000,
        credit: 90000,
      }),
      expect.objectContaining({ number: orders.late.number, customer: "Client comptoir", status: "En retard", total: 20000, paid: 0, due: 20000, credit: 0 }),
      expect.objectContaining({ number: orders.cancelled.number, service: "Photocopie", status: "Annulé", total: 0, paid: 0, due: 0 }),
    ]);
    expect(r.summary).toEqual([
      { label: "Prestations (hors annulées)", value: 2, type: "count" },
      { label: "Montant des prestations", value: 160000, type: "money" },
      { label: "Versé", value: 50000, type: "money" },
      { label: "Reste dû", value: 110000, type: "money" },
      { label: "En retard", value: 1, type: "count" },
      { label: "Annulées", value: 1, type: "count" },
    ]);
    expect(r.totals).toEqual({ total: 160000, paid: 50000, due: 110000, credit: 90000 });

    expect(numbers(await report("/api/v1/reports/prestations-journal?etat=ouvertes"))).toEqual([orders.late.number]);
    expect(numbers(await report("/api/v1/reports/prestations-journal?etat=en_retard"))).toEqual([orders.late.number]);
    expect(numbers(await report("/api/v1/reports/prestations-journal?etat=impayees"))).toEqual([orders.delivered.number, orders.late.number]);
    expect(numbers(await report("/api/v1/reports/prestations-journal?etat=livrees"))).toEqual([orders.delivered.number]);
    const cancelled = await report("/api/v1/reports/prestations-journal?etat=annulees");
    expect(numbers(cancelled)).toEqual([orders.cancelled.number]);
    expect(cancelled.filters).toEqual([
      expect.objectContaining({ label: "Période" }),
      { label: "Prestations", value: "Annulées" },
    ]);
  });

  it("par service et par catégorie : nombre, livrées, annulées, montant, moyenne, reste dû", async () => {
    const r = await report("/api/v1/reports/prestations-services");
    expect(r.rows).toEqual([
      { label: "Réparation écran", category: "Réparation", count: 2, delivered: 1, cancelled: 0, total: 160000, paid: 50000, due: 110000, average: 80000 },
      { label: "Photocopie", category: "Sans catégorie", count: 0, delivered: 0, cancelled: 1, total: 0, paid: 0, due: 0, average: 0 },
    ]);
    expect(r.totals).toEqual({ count: 2, delivered: 1, cancelled: 1, total: 160000, paid: 50000, due: 110000, average: 80000 });

    const byCategory = await report("/api/v1/reports/prestations-services?regroupement=categorie");
    expect(byCategory.columns.map((c: { key: string }) => c.key)).not.toContain("category");
    expect(byCategory.rows.map((x: { label: string; total: number }) => [x.label, x.total])).toEqual([
      ["Réparation", 160000],
      ["Sans catégorie", 0],
    ]);

    // Exports.
    for (const key of ["prestations-journal", "prestations-services"]) {
      expect((await call(admin).get(`/api/v1/reports/${key}?format=pdf`)).status).toBe(200);
      expect((await call(admin).get(`/api/v1/reports/${key}?format=xlsx`)).status).toBe(200);
    }
  });
});
