import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";
import { KEPT_TABLES, listTables, OPERATION_TABLES, OPTIONAL_TABLES, resetData, resetEverything } from "./reset.service.js";

const app = createApp();

/** Une entreprise avec un peu de tout : fiches, vente, stock, soldes, numéros. */
async function seedActivity() {
  const admin = await seedAdmin();
  await createUser({ username: "vendeur" });
  const { companyId } = admin;
  const branch = await prisma.branch.findFirstOrThrow();
  const register = await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } });
  const session = await prisma.cashSession.create({ data: { cashRegisterId: register.id, openedById: admin.id, openingFloat: 0n } });
  const product = await prisma.product.create({ data: { companyId, reference: "PRD-000001", name: "Cahier", salePrice: 5000n } });
  await prisma.productStock.create({ data: { productId: product.id, branchId: branch.id, quantity: 12, averageCost: 3000n } });
  const customer = await prisma.customer.create({ data: { companyId, name: "Client", balance: 5000n } });
  await prisma.supplier.create({ data: { companyId, name: "Fournisseur", balance: 9000n } });
  await prisma.balanceEntry.create({ data: { companyId, customerId: customer.id, type: "SALE_CREDIT", amount: 5000n, balanceAfter: 5000n, createdById: admin.id } });
  await prisma.sale.create({
    data: { companyId, branchId: branch.id, number: "FAC-2026-000001", customerId: customer.id, sellerId: admin.id, cashSessionId: session.id, subtotal: 5000n, total: 5000n },
  });
  await prisma.documentSequence.createMany({
    data: [
      { companyId, type: "INVOICE", year: 2026, prefix: "FAC", nextNumber: 2 },
      { companyId, type: "PRODUCT", year: 0, prefix: "PRD", nextNumber: 2 },
    ],
  });
}

describe("réinitialisation des données", () => {
  beforeEach(async () => {
    await resetDatabase();
    await seedActivity();
  });

  it("classe chaque table de la base une seule fois", async () => {
    const classified = [...OPERATION_TABLES, ...Object.values(OPTIONAL_TABLES).flat(), ...KEPT_TABLES];
    expect([...classified].sort()).toEqual((await listTables(prisma)).sort());
  });

  it("efface les opérations et garde les fiches, les comptes et les réglages", async () => {
    const before = await bearerFor(app, "admin", ADMIN_PASSWORD);
    await resetData(prisma, [], "micka-test.dump");

    for (const table of OPERATION_TABLES.filter((t) => t !== "audit_logs")) {
      const [row] = await prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${table}"`);
      expect(row!.n, table).toBe(0);
    }
    expect(await prisma.user.count()).toBe(2);
    expect(await prisma.product.count()).toBe(1);
    expect(await prisma.cashRegister.count()).toBe(1);
    expect((await prisma.customer.findFirstOrThrow()).balance).toBe(0n);
    expect((await prisma.supplier.findFirstOrThrow()).balance).toBe(0n);
    // Les factures repartent de 1 ; les références des produits gardés continuent.
    expect((await prisma.documentSequence.findMany()).map((s) => s.type)).toEqual(["PRODUCT"]);

    const audit = await prisma.auditLog.findMany();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "system.reset", after: { sauvegarde: "micka-test.dump" } });

    // Anciennes connexions fermées, reconnexion possible avec le même mot de passe.
    expect((await request(app).get("/api/v1/auth/me").set("Authorization", before)).status).toBe(401);
    expect(await bearerFor(app, "admin", ADMIN_PASSWORD)).toMatch(/^Bearer /);
  });

  it("efface aussi les fiches demandées, et seulement celles-là", async () => {
    await resetData(prisma, ["produits", "clients"], null);
    expect(await prisma.product.count()).toBe(0);
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.supplier.count()).toBe(1);
    expect(await prisma.documentSequence.count()).toBe(0);
  });

  it("réinitialisation totale : base vide, prête pour un nouveau premier administrateur", async () => {
    await resetEverything(prisma);
    expect(await prisma.company.count()).toBe(0);
    expect(await prisma.user.count()).toBe(0);
    await seedAdmin();
    expect(await bearerFor(app, "admin", ADMIN_PASSWORD)).toMatch(/^Bearer /);
  });
});
