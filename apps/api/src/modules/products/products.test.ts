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

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  adminId = user.id;
  companyId = user.companyId;
  branchId = (await prisma.branch.findFirstOrThrow()).id;
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
});

afterAll(async () => {
  await prisma.$disconnect();
});

const post = (path: string, body: object) => request(app).post(path).set("Authorization", admin).send(body);
const createProduct = (body: object) => post("/api/v1/products", { salePrice: 5000, ...body });

async function units() {
  const res = await post("/api/v1/units/common", {});
  return Object.fromEntries((res.body.units as { name: string; id: string }[]).map((u) => [u.name, u.id]));
}

describe("Catégories", () => {
  it("2 niveaux au maximum, noms uniques, suppression seulement si vide", async () => {
    const boissons = await post("/api/v1/categories", { name: "Boissons" });
    const eaux = await post("/api/v1/categories", { name: "Eaux", parentId: boissons.body.id });
    expect(eaux.status).toBe(201);

    const third = await post("/api/v1/categories", { name: "Eaux gazeuses", parentId: eaux.body.id });
    expect(third.status).toBe(400);
    expect(third.body.error.message).toContain("2 niveaux au maximum");
    expect((await post("/api/v1/categories", { name: "boissons" })).status).toBe(409);

    await createProduct({ name: "Eau 1,5 L", categoryId: eaux.body.id });
    const inUse = await request(app).delete(`/api/v1/categories/${eaux.body.id}`).set("Authorization", admin);
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.message).toContain("1 produit");
    expect((await request(app).delete(`/api/v1/categories/${boissons.body.id}`).set("Authorization", admin)).status).toBe(409);
  });
});

describe("Unités", () => {
  it("ajoute les unités courantes une seule fois ; décimales verrouillées une fois utilisées", async () => {
    const first = await post("/api/v1/units/common", {});
    expect(first.body.added).toBe(7);
    expect((await post("/api/v1/units/common", {})).body.added).toBe(0);

    const piece = first.body.units.find((u: { name: string }) => u.name === "Pièce");
    await createProduct({ name: "Cahier", unitId: piece.id });
    const res = await request(app).patch(`/api/v1/units/${piece.id}`).set("Authorization", admin).send({ allowsDecimal: true });
    expect(res.status).toBe(409);
    expect((await request(app).delete(`/api/v1/units/${piece.id}`).set("Authorization", admin)).status).toBe(409);
  });
});

describe("Produits", () => {
  it("référence automatique ART-000001, ART-000002 ; seuil d'alerte par défaut des Paramètres", async () => {
    await prisma.company.update({ where: { id: companyId }, data: { defaultAlertThreshold: 5 } });
    const a = await createProduct({ name: "Stylo bleu" });
    const b = await createProduct({ name: "Stylo rouge", reference: "", alertThreshold: 2 });
    expect(a.status).toBe(201);
    expect([a.body.reference, b.body.reference]).toEqual(["ART-000001", "ART-000002"]);
    expect([a.body.alertThreshold, b.body.alertThreshold]).toEqual([5, 2]);
    expect(a.body.stockStatus).toBe("out");
  });

  it("refuse une référence ou un code-barres déjà utilisés (message sous le champ)", async () => {
    await createProduct({ name: "Riz 25 kg", reference: "RIZ-25", barcode: "6191234567890" });
    const dup = await createProduct({ name: "Autre", reference: "riz-25", barcode: "6191234567890" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details.map((d: { champ: string }) => d.champ)).toEqual(["reference", "barcode"]);
  });

  it("stock initial : premier mouvement tracé, CUMP = coût d'entrée, marge calculée sur ce coût", async () => {
    const u = await units();
    const res = await createProduct({
      name: "Eau 1,5 L",
      unitId: u["Pièce"],
      purchasePrice: 2500,
      salePrice: 4000,
      alertThreshold: 10,
      initialStock: { quantity: 24, unitCost: 3000 },
    });
    expect(res.status).toBe(201);
    expect(res.body.stock).toEqual({ quantity: 24, averageCost: 3000, value: 72000 });
    expect(res.body.stockStatus).toBe("ok");
    expect(res.body.margin).toEqual({ amount: 1000, rate: 25, basis: "averageCost" });

    const movement = await prisma.stockMovement.findFirstOrThrow({ where: { productId: res.body.id } });
    expect(movement).toMatchObject({ type: "MANUAL_IN", reason: "Stock initial", createdById: adminId });
    expect(Number(movement.balanceAfter)).toBe(24);
  });

  it("quantités : pas de décimales pour une unité « pièce », décimales acceptées pour le kg", async () => {
    const u = await units();
    const piece = await createProduct({ name: "Cahier", unitId: u["Pièce"], initialStock: { quantity: 1.5, unitCost: 100 } });
    expect(piece.status).toBe(400);
    expect(piece.body.error.message).toContain("pas de décimales");

    const kg = await createProduct({ name: "Sucre", unitId: u["Kilogramme"], initialStock: { quantity: 12.75, unitCost: 8000 } });
    expect(kg.body.stock.quantity).toBe(12.75);
    // Aucun produit créé si le stock initial est refusé (tout ou rien).
    expect(await prisma.product.count({ where: { name: "Cahier" } })).toBe(0);
  });

  it("liste : recherche (nom, référence, code-barres), catégorie avec ses sous-catégories, alertes de stock", async () => {
    const boissons = await post("/api/v1/categories", { name: "Boissons" });
    const jus = await post("/api/v1/categories", { name: "Jus", parentId: boissons.body.id });
    await createProduct({ name: "Jus de bissap", categoryId: jus.body.id, alertThreshold: 5, initialStock: { quantity: 3, unitCost: 1000 } });
    await createProduct({ name: "Coca 33 cl", categoryId: boissons.body.id, barcode: "5449000000996", alertThreshold: 5, initialStock: { quantity: 50, unitCost: 1000 } });
    await createProduct({ name: "Cahier 200 pages", alertThreshold: 2 });

    const list = (q: string) => request(app).get(`/api/v1/products?${q}`).set("Authorization", admin);
    expect((await list("q=bissap")).body.items.map((p: { name: string }) => p.name)).toEqual(["Jus de bissap"]);
    expect((await list("q=5449000000996")).body.items).toHaveLength(1);
    expect((await list("q=ART-000003")).body.items[0].name).toBe("Cahier 200 pages");
    expect((await list(`categoryId=${boissons.body.id}`)).body.total).toBe(2);
    // « Stock faible » exclut les ruptures (comme les badges et la synthèse).
    expect((await list("stockAlert=low")).body.items.map((p: { name: string }) => p.name)).toEqual(["Jus de bissap"]);
    expect((await list("stockAlert=out")).body.items.map((p: { name: string }) => p.name)).toEqual(["Cahier 200 pages"]);
  });

  it("modification : audit avant / après ; unité verrouillée après un mouvement ; suivi du stock arrêté seulement si stock nul", async () => {
    const u = await units();
    const p = await createProduct({ name: "Huile 1 L", unitId: u["Litre"], salePrice: 20000, initialStock: { quantity: 5, unitCost: 15000 } });
    const patch = (body: object) => request(app).patch(`/api/v1/products/${p.body.id}`).set("Authorization", admin).send(body);

    const price = await patch({ salePrice: 22000 });
    expect(price.body.salePrice).toBe(22000);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "product.update" } });
    expect(audit.before).toEqual({ salePrice: 20000 });
    expect(audit.after).toEqual({ salePrice: 22000 });

    expect((await patch({ unitId: u["Pièce"] })).body.error.code).toBe("UNIT_LOCKED");
    expect((await patch({ trackStock: false })).body.error.code).toBe("STOCK_NOT_EMPTY");
    expect((await patch({ reference: "" })).status).toBe(400);
  });

  it("archivage : masqué de la liste, non modifiable, restaurable ; « Archiver » demande products.delete", async () => {
    const p = await createProduct({ name: "Ancien modèle" });
    await createUser({ username: "magasin", password: "Magasin2026x", permissions: ["products.view", "products.update"] });
    const magasin = await bearerFor(app, "magasin", "Magasin2026x");
    expect((await request(app).post(`/api/v1/products/${p.body.id}/archive`).set("Authorization", magasin)).status).toBe(403);

    const archived = await request(app).post(`/api/v1/products/${p.body.id}/archive`).set("Authorization", admin);
    expect(archived.body.archivedAt).not.toBeNull();
    expect((await request(app).get("/api/v1/products").set("Authorization", admin)).body.total).toBe(0);
    expect((await request(app).get("/api/v1/products?status=archived").set("Authorization", admin)).body.total).toBe(1);
    expect((await request(app).patch(`/api/v1/products/${p.body.id}`).set("Authorization", admin).send({ name: "X" })).status).toBe(409);

    const restored = await request(app).post(`/api/v1/products/${p.body.id}/restore`).set("Authorization", admin);
    expect(restored.body.archivedAt).toBeNull();
  });

  it("image : envoi, affichage public, refus d'un faux fichier, suppression", async () => {
    const p = await createProduct({ name: "Stylo" });
    const put = await request(app).put(`/api/v1/products/${p.body.id}/image`).set("Authorization", admin).set("Content-Type", "image/png").send(PNG);
    expect(put.body.imageUrl).toMatch(/^\/api\/v1\/products\/.+\/image\?v=\d+$/);
    const img = await request(app).get(put.body.imageUrl);
    expect(img.headers["content-type"]).toBe("image/png");

    const fake = await request(app).put(`/api/v1/products/${p.body.id}/image`).set("Authorization", admin).set("Content-Type", "image/png").send(Buffer.from("pas une image"));
    expect(fake.status).toBe(400);

    const del = await request(app).delete(`/api/v1/products/${p.body.id}/image`).set("Authorization", admin);
    expect(del.body.imageUrl).toBeNull();
  });

  it("export CSV : en-tête, BOM UTF-8 (Excel), cellules avec « ; » protégées", async () => {
    await createProduct({ name: 'Cahier "Oxford"; 200 pages', reference: "CAH-200", salePrice: 15000 });
    const res = await request(app).get("/api/v1/products/export").set("Authorization", admin).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on("data", (c: Buffer) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks).toString("utf8")));
    });
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="produits-\d{4}-\d{2}-\d{2}\.csv"/);
    const text = res.body as string;
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain("Référence;Désignation;Catégorie");
    expect(text).toContain('CAH-200;"Cahier ""Oxford""; 200 pages"');
  });

  it("droits : consulter ne permet pas de créer", async () => {
    await createUser({ username: "vendeur", password: "Vendeur2026x", permissions: ["products.view"] });
    const vendeur = await bearerFor(app, "vendeur", "Vendeur2026x");
    expect((await request(app).get("/api/v1/products").set("Authorization", vendeur)).status).toBe(200);
    expect((await request(app).post("/api/v1/products").set("Authorization", vendeur).send({ name: "X", salePrice: 1 })).status).toBe(403);
    expect((await request(app).get("/api/v1/products/export").set("Authorization", vendeur)).status).toBe(403);
  });
});

describe("Registre du stock (CUMP, stock négatif, accès simultanés)", () => {
  async function product(name = "Riz 50 kg") {
    const res = await createProduct({ name, salePrice: 400000 });
    return res.body.id as string;
  }
  const move = (productId: string, quantity: number, unitCost?: number) =>
    prisma.$transaction((tx) =>
      recordStockMovement(tx, { companyId, branchId, productId, type: quantity > 0 ? "MANUAL_IN" : "MANUAL_OUT", quantity, unitCost, userId: adminId }),
    );

  it("CUMP : moyenne pondérée des entrées ; une sortie garde le CUMP et fige son coût", async () => {
    const id = await product();
    await move(id, 10, 300000);
    const second = await move(id, 30, 340000);
    expect(second.averageCost).toBe(330000); // (10 × 300 000 + 30 × 340 000) / 40
    const out = await move(id, -15);
    expect(out).toMatchObject({ unitCost: 330000, averageCost: 330000, balanceAfter: 25 });
  });

  it("refuse une sortie supérieure au stock, sauf si les Paramètres autorisent le stock négatif", async () => {
    const id = await product();
    await move(id, 3, 1000);
    await expect(move(id, -5)).rejects.toMatchObject({ code: "INSUFFICIENT_STOCK" });
    await prisma.company.update({ where: { id: companyId }, data: { allowNegativeStock: true } });
    expect((await move(id, -5)).balanceAfter).toBe(-2);
    // Après un stock négatif, une entrée repart du coût de l'entrée.
    expect((await move(id, 10, 2000)).averageCost).toBe(2000);
  });

  it("accès simultanés : 10 sorties d'une unité sur un stock de 4 → exactement 4 réussissent", async () => {
    const id = await product();
    await move(id, 4, 1000);
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => move(id, -1)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(4);
    const stock = await prisma.productStock.findFirstOrThrow({ where: { productId: id } });
    expect(Number(stock.quantity)).toBe(0);
    expect(await prisma.stockMovement.count({ where: { productId: id } })).toBe(5);
  });
});
