import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { recordStockMovement } from "../../lib/stock.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

const app = createApp();
let admin: string;
let adminId: string;
let companyId: string;
let branchId: string;
let pieceId: string;

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  adminId = user.id;
  companyId = user.companyId;
  branchId = (await prisma.branch.findFirstOrThrow()).id;
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  const units = await request(app).post("/api/v1/units/common").set("Authorization", admin).send({});
  pieceId = units.body.units.find((u: { name: string }) => u.name === "Pièce").id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

const post = (path: string, body: object, auth = admin) => request(app).post(path).set("Authorization", auth).send(body);

async function product(name: string, initial?: { quantity: number; unitCost: number }, extra: object = {}) {
  const res = await post("/api/v1/products", { name, salePrice: 10_000, unitId: pieceId, ...(initial && { initialStock: initial }), ...extra });
  return res.body as { id: string };
}

describe("Entrées, sorties, corrections", () => {
  it("entrée : recalcule le CUMP ; sortie : motif obligatoire, coût figé ; historique et audit", async () => {
    const p = await product("Riz 25 kg", { quantity: 10, unitCost: 200_000 });
    const entry = await post("/api/v1/stock/entries", { productId: p.id, quantity: 10, unitCost: 240_000, reason: "Achat au comptant" });
    expect(entry.status).toBe(201);
    expect(entry.body.stock).toMatchObject({ quantity: 20, averageCost: 220_000 });

    const noReason = await post("/api/v1/stock/exits", { productId: p.id, quantity: 2, reason: "" });
    expect(noReason.status).toBe(400);

    const exit = await post("/api/v1/stock/exits", { productId: p.id, quantity: 2, reason: "Casse" });
    expect(exit.body.stock).toMatchObject({ quantity: 18, averageCost: 220_000 });

    const history = await request(app).get(`/api/v1/stock/movements?productId=${p.id}`).set("Authorization", admin);
    expect(history.body.items.map((m: { typeLabel: string; quantity: number; reason: string }) => [m.typeLabel, m.quantity, m.reason])).toEqual([
      ["Sortie manuelle", -2, "Casse"],
      ["Entrée manuelle", 10, "Achat au comptant"],
      ["Entrée manuelle", 10, "Stock initial"],
    ]);
    expect(history.body.items[0]).toMatchObject({ unitCost: 220_000, value: -440_000, balanceAfter: 18, createdBy: { fullName: "Admin Test" } });

    const actions = (await prisma.auditLog.findMany({ select: { action: true } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["stock.entry", "stock.exit"]));
  });

  it("sortie supérieure au stock : refusée avec un message clair", async () => {
    const p = await product("Sucre", { quantity: 3, unitCost: 8000 });
    const res = await post("/api/v1/stock/exits", { productId: p.id, quantity: 5, reason: "Casse" });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("Stock insuffisant pour « Sucre » : 3 pce disponible(s), 5 pce demandé(s).");
  });

  it("correction : la quantité constatée remplace le stock ; refus s'il n'y a pas d'écart", async () => {
    const p = await product("Huile 1 L", { quantity: 12, unitCost: 15_000 });
    const res = await post("/api/v1/stock/adjustments", { productId: p.id, countedQuantity: 9, reason: "Recomptage après livraison" });
    expect(res.status).toBe(201);
    expect(res.body.stock.quantity).toBe(9);
    const movement = await prisma.stockMovement.findFirstOrThrow({ where: { productId: p.id, type: "INVENTORY_ADJUSTMENT" } });
    expect(Number(movement.quantity)).toBe(-3);

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "stock.adjust" } });
    expect(audit.before).toEqual({ quantite: 12 });
    expect(audit.after).toMatchObject({ quantite: 9, ecart: -3 });

    expect((await post("/api/v1/stock/adjustments", { productId: p.id, countedQuantity: 9, reason: "X" })).body.error.code).toBe("NO_DIFFERENCE");
  });

  it("droits : stock.create ne suffit pas pour corriger (stock.adjust, opération sensible)", async () => {
    const p = await product("Savon", { quantity: 5, unitCost: 1000 });
    await createUser({ username: "magasin", password: "Magasin2026x", permissions: ["stock.view", "stock.create"] });
    const magasin = await bearerFor(app, "magasin", "Magasin2026x");
    expect((await post("/api/v1/stock/exits", { productId: p.id, quantity: 1, reason: "Casse" }, magasin)).status).toBe(201);
    expect((await post("/api/v1/stock/adjustments", { productId: p.id, countedQuantity: 10, reason: "X" }, magasin)).status).toBe(403);
  });

  it("produit archivé : aucun mouvement possible", async () => {
    const p = await product("Ancien", { quantity: 1, unitCost: 1000 });
    await post(`/api/v1/products/${p.id}/archive`, {});
    expect((await post("/api/v1/stock/entries", { productId: p.id, quantity: 1, unitCost: 1000, reason: "Don" })).body.error.code).toBe("PRODUCT_ARCHIVED");
  });
});

describe("Historique et synthèse", () => {
  it("filtres par type et par période ; export CSV", async () => {
    const p = await product("Café", { quantity: 5, unitCost: 2000 });
    await post("/api/v1/stock/exits", { productId: p.id, quantity: 1, reason: "Consommation interne" });
    const today = new Date().toISOString().slice(0, 10);

    const exits = await request(app).get(`/api/v1/stock/movements?type=MANUAL_OUT&from=${today}&to=${today}`).set("Authorization", admin);
    expect(exits.body.total).toBe(1);
    const old = await request(app).get("/api/v1/stock/movements?to=2020-01-01").set("Authorization", admin);
    expect(old.body.total).toBe(0);

    const csv = await request(app).get("/api/v1/stock/movements/export").set("Authorization", admin);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain("Sortie manuelle");
  });

  it("synthèse : valeur du stock au CUMP par catégorie, nombre de ruptures et de stocks faibles", async () => {
    const cat = await post("/api/v1/categories", { name: "Épicerie" });
    await product("Riz", { quantity: 10, unitCost: 200_000 }, { categoryId: cat.body.id, alertThreshold: 2 });
    await product("Sel", { quantity: 1, unitCost: 1000 }, { categoryId: cat.body.id, alertThreshold: 5 });
    await product("Stylo", undefined, { alertThreshold: 1 });

    const res = await request(app).get("/api/v1/stock/summary").set("Authorization", admin);
    expect(res.body).toMatchObject({ totalValue: 2_001_000, products: 3, low: 1, out: 1 });
    expect(res.body.byCategory[0]).toMatchObject({ category: "Épicerie", value: 2_001_000, products: 2 });
  });
});

describe("Inventaires", () => {
  it("parcours complet : ouverture (quantités figées), comptage, écarts valorisés, validation → ajustements", async () => {
    const riz = await product("Riz", { quantity: 10, unitCost: 200_000 });
    const sel = await product("Sel", { quantity: 20, unitCost: 1000 });
    const the = await product("Thé", { quantity: 5, unitCost: 3000 });

    const open = await post("/api/v1/inventories", { note: "Inventaire de fin de mois" });
    expect(open.status).toBe(201);
    expect(open.body.summary).toMatchObject({ lines: 3, counted: 0 });

    // Un deuxième inventaire ne peut pas être ouvert en même temps.
    expect((await post("/api/v1/inventories", {})).body.error.code).toBe("INVENTORY_OPEN");

    const put = (lines: object[]) => request(app).put(`/api/v1/inventories/${open.body.id}/lines`).set("Authorization", admin).send({ lines });
    await put([{ productId: riz.id, countedQty: 8 }]);
    const counted = await put([
      { productId: sel.id, countedQty: 22 },
      { productId: the.id, countedQty: 5 },
    ]);
    const line = (id: string) => counted.body.lines.find((l: { productId: string }) => l.productId === id);
    expect(line(riz.id)).toMatchObject({ expectedQty: 10, countedQty: 8, difference: -2, differenceValue: -400_000 });
    expect(line(sel.id)).toMatchObject({ difference: 2, differenceValue: 2000 });
    expect(counted.body.summary).toMatchObject({ counted: 3, withDifference: 2, missingValue: -400_000, surplusValue: 2000 });

    // Décimales refusées pour une unité « pièce ».
    expect((await put([{ productId: riz.id, countedQty: 7.5 }])).status).toBe(400);

    const validated = await post(`/api/v1/inventories/${open.body.id}/validate`, {});
    expect(validated.body.status).toBe("VALIDATED");
    const stock = async (id: string) => Number((await prisma.productStock.findFirstOrThrow({ where: { productId: id } })).quantity);
    expect([await stock(riz.id), await stock(sel.id), await stock(the.id)]).toEqual([8, 22, 5]);

    const adjustments = await prisma.stockMovement.findMany({ where: { sourceType: "inventory", sourceId: open.body.id } });
    expect(adjustments).toHaveLength(2); // pas de mouvement pour le thé (aucun écart)

    // Inventaire validé : plus modifiable.
    expect((await put([{ productId: riz.id, countedQty: 1 }])).body.error.code).toBe("INVENTORY_CLOSED");
  });

  it("une vente pendant le comptage reste prise en compte (on applique l'écart, pas la quantité comptée)", async () => {
    const p = await product("Eau", { quantity: 50, unitCost: 2000 });
    const open = await post("/api/v1/inventories", {});
    // Vente de 5 bouteilles pendant que l'équipe compte (stock théorique : 45).
    await prisma.$transaction((tx) => recordStockMovement(tx, { companyId, branchId, productId: p.id, type: "SALE", quantity: -5, userId: adminId }));
    // Comptées : 48 sur les 50 attendues à l'ouverture → 2 manquantes.
    await request(app).put(`/api/v1/inventories/${open.body.id}/lines`).set("Authorization", admin).send({ lines: [{ productId: p.id, countedQty: 48 }] });
    await post(`/api/v1/inventories/${open.body.id}/validate`, {});
    expect(Number((await prisma.productStock.findFirstOrThrow({ where: { productId: p.id } })).quantity)).toBe(43);
  });

  it("annulation : aucun mouvement ; validation impossible sans comptage ; droits stock.validate", async () => {
    const p = await product("Bougie", { quantity: 4, unitCost: 500 });
    const open = await post("/api/v1/inventories", {});
    expect((await post(`/api/v1/inventories/${open.body.id}/validate`, {})).body.error.code).toBe("NOTHING_COUNTED");

    await createUser({ username: "compteur", password: "Compteur2026", permissions: ["stock.view", "stock.inventory"] });
    const compteur = await bearerFor(app, "compteur", "Compteur2026");
    await request(app).put(`/api/v1/inventories/${open.body.id}/lines`).set("Authorization", compteur).send({ lines: [{ productId: p.id, countedQty: 1 }] });
    expect((await post(`/api/v1/inventories/${open.body.id}/validate`, {}, compteur)).status).toBe(403);

    const cancelled = await post(`/api/v1/inventories/${open.body.id}/cancel`, {}, compteur);
    expect(cancelled.body.status).toBe("CANCELLED");
    expect(await prisma.stockMovement.count({ where: { sourceType: "inventory" } })).toBe(0);
    expect((await request(app).get("/api/v1/inventories").set("Authorization", admin)).body.items[0]).toMatchObject({ status: "CANCELLED", countedCount: 1 });
  });
});
