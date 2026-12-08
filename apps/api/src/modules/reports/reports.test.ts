import ExcelJS from "exceljs";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Rapports de stock : chiffres au franc près, PDF et Excel lisibles, droits, journal d'audit. */

const app = createApp();
let admin: string;
let products: Record<string, string>;
const TODAY = new Date().toISOString().slice(0, 10);

beforeEach(async () => {
  await resetDatabase();
  await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  products = {};
  for (const [name, salePrice, purchasePrice, quantity, alertThreshold] of [
    ["Coca-Cola 33 cl", 6000, 4500, 50, 10],
    ["Chargeur USB", 45000, 30000, 2, 5],
    ["Clé USB", 80000, 55000, 0, 2],
  ] as const) {
    const res = await request(app)
      .post("/api/v1/products")
      .set("Authorization", admin)
      .send({ name, salePrice, purchasePrice, alertThreshold, ...(quantity > 0 && { initialStock: { quantity, unitCost: purchasePrice } }) });
    products[name] = res.body.id;
  }
  // Achat direct d'un chargeur à 33 000 : stock 3, coût moyen (2 × 30 000 + 33 000) / 3 = 31 000.
  const supplier = (await request(app).post("/api/v1/suppliers").set("Authorization", admin).send({ name: "Grossiste Madina" })).body;
  const receipt = await request(app)
    .post("/api/v1/goods-receipts")
    .set("Authorization", admin)
    .send({ supplierId: supplier.id, items: [{ productId: products["Chargeur USB"], quantity: 1, unitCost: 33000 }] });
  expect(receipt.status).toBe(201);
});

afterAll(async () => {
  await prisma.$disconnect();
});

const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  const stream = res as unknown as NodeJS.ReadableStream;
  stream.on("data", (c: Buffer) => chunks.push(c));
  stream.on("end", () => cb(null, Buffer.concat(chunks)));
};
const get = (token: string, path: string) => request(app).get(path).set("Authorization", token);
const report = async (path: string) => {
  const res = await get(admin, path);
  expect(res.status).toBe(200);
  return res.body;
};

describe("Rapports de stock", () => {
  it("rupture et stock faible : dernier fournisseur, manque et coût estimé pour revenir au seuil", async () => {
    const r = await report("/api/v1/reports/stock-alertes");
    expect(r).toMatchObject({ key: "stock-alertes", title: "Produits en rupture et à réapprovisionner", generatedBy: "Admin Test", truncated: false });
    expect(r.company.name).toBeTruthy();
    // Rupture d'abord. Clé USB : jamais achetée → prix d'achat de la fiche ; chargeur : dernier achat (33 000).
    expect(r.rows).toEqual([
      expect.objectContaining({ state: "Rupture", name: "Clé USB", quantity: 0, threshold: 2, missing: 2, supplier: null, unitCost: 55000, cost: 110000 }),
      expect.objectContaining({ state: "Stock faible", name: "Chargeur USB", quantity: 3, threshold: 5, missing: 2, supplier: "Grossiste Madina", unitCost: 33000, cost: 66000 }),
    ]);
    expect(r.rows[1].lastReceivedAt.slice(0, 10)).toBe(TODAY);
    expect(r.summary).toEqual([
      { label: "Produits en rupture", value: 1, type: "count" },
      { label: "Produits en stock faible", value: 1, type: "count" },
      { label: "Coût estimé pour revenir au seuil", value: 176000, type: "money" },
    ]);
    expect(r.totals).toEqual({ cost: 176000 });

    const out = await report("/api/v1/reports/stock-alertes?etat=rupture");
    expect(out.rows.map((x: { name: string }) => x.name)).toEqual(["Clé USB"]);
    expect(out.filters).toEqual([{ label: "Produits", value: "Rupture seulement" }]);
    expect((await report("/api/v1/reports/stock-alertes?etat=faible")).rows.map((x: { name: string }) => x.name)).toEqual(["Chargeur USB"]);

    // Filtre de catégorie : la catégorie et ses sous-catégories.
    const category = await prisma.category.create({ data: { companyId: (await prisma.company.findFirstOrThrow()).id, name: "Informatique" } });
    const child = await prisma.category.create({ data: { companyId: category.companyId, name: "Accessoires", parentId: category.id } });
    await prisma.product.update({ where: { id: products["Chargeur USB"] }, data: { categoryId: child.id } });
    const filtered = await report(`/api/v1/reports/stock-alertes?categoryId=${category.id}`);
    expect(filtered.rows).toEqual([expect.objectContaining({ name: "Chargeur USB", category: "Informatique › Accessoires" })]);
    expect(filtered.filters).toContainEqual({ label: "Catégorie", value: "Informatique" });
  });

  it("valorisation : quantité × coût moyen, valeur à la vente, même total que le tableau de bord", async () => {
    const r = await report("/api/v1/reports/stock-valorisation");
    expect(r.rows.map((x: { name: string; quantity: number; averageCost: number; value: number; saleValue: number; state: string }) => [x.name, x.quantity, x.averageCost, x.value, x.saleValue, x.state])).toEqual([
      ["Chargeur USB", 3, 31000, 93000, 135000, "Stock faible"],
      ["Clé USB", 0, 0, 0, 0, "Rupture"],
      ["Coca-Cola 33 cl", 50, 4500, 225000, 300000, "En stock"],
    ]);
    expect(r.summary).toEqual([
      { label: "Produits", value: 3, type: "count" },
      { label: "Produits en stock", value: 2, type: "count" },
      { label: "Valeur du stock (coût moyen)", value: 318000, type: "money" },
      { label: "Valeur au prix de vente", value: 435000, type: "money" },
      { label: "Marge potentielle", value: 117000, type: "money" },
    ]);
    expect(r.totals).toEqual({ value: 318000, saleValue: 435000 });
    expect((await report("/api/v1/dashboard?periode=jour")).stock.value).toBe(318000);
    expect((await report("/api/v1/reports/stock-valorisation?etat=en_stock")).rows).toHaveLength(2);
  });

  it("mouvements : période, type, produit, totaux des entrées et sorties", async () => {
    const r = await report("/api/v1/reports/stock-mouvements");
    expect(r.rows).toHaveLength(3);
    expect(r.summary).toEqual([
      { label: "Mouvements", value: 3, type: "count" },
      { label: "Valeur des entrées", value: 225000 + 60000 + 33000, type: "money" },
      { label: "Valeur des sorties", value: 0, type: "money" },
    ]);
    expect(r.rows.at(-1)).toMatchObject({ type: "Réception fournisseur", name: "Chargeur USB", quantity: 1, unitCost: 33000, value: 33000, balanceAfter: 3, user: "Admin Test" });

    const receipts = await report(`/api/v1/reports/stock-mouvements?from=${TODAY}&to=${TODAY}&type=PURCHASE_RECEIPT`);
    expect(receipts.rows).toHaveLength(1);
    expect(receipts.filters[0].value).toMatch(/^le \d{2}\/\d{2}\/\d{4}$/);
    expect(receipts.filters[1]).toEqual({ label: "Type", value: "Réception fournisseur" });
    const coca = await report(`/api/v1/reports/stock-mouvements?productId=${products["Coca-Cola 33 cl"]}`);
    expect(coca.rows).toHaveLength(1);
    expect(coca.filters).toContainEqual({ label: "Produit", value: "Coca-Cola 33 cl" });

    expect((await report("/api/v1/reports/stock-mouvements?from=2020-01-01&to=2020-01-31")).rows).toEqual([]);
    expect((await get(admin, "/api/v1/reports/stock-mouvements?from=2026-02-01&to=2026-01-01")).status).toBe(400);
    expect((await get(admin, "/api/v1/reports/stock-mouvements?from=2024-01-01&to=2026-01-01")).body.error.code).toBe("PERIOD_TOO_LONG");
  });

  it("PDF et Excel : fichiers valides, vrais nombres dans Excel, export inscrit au journal d'audit", async () => {
    const pdf = await get(admin, "/api/v1/reports/stock-alertes?format=pdf").buffer(true).parse(binary);
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.headers["content-disposition"]).toBe(`attachment; filename="rupture-stock-${TODAY}.pdf"`);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");

    // Rapport vide : le PDF se génère aussi (message à la place du tableau).
    const empty = await get(admin, "/api/v1/reports/stock-mouvements?format=pdf&from=2020-01-01&to=2020-01-31").buffer(true).parse(binary);
    expect((empty.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");

    const xlsx = await get(admin, "/api/v1/reports/stock-valorisation?format=xlsx").buffer(true).parse(binary);
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers["content-disposition"]).toBe(`attachment; filename="etat-stock-${TODAY}.xlsx"`);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(new Uint8Array(xlsx.body as Buffer).buffer);
    const ws = wb.worksheets[0]!;
    expect(ws.name).toBe("État du stock (valorisation)");
    let header = 0;
    ws.eachRow((row, i) => {
      if (row.getCell(1).value === "Référence") header = i;
    });
    expect(header).toBeGreaterThan(0);
    expect(ws.getRow(header).getCell(7).value).toBe("Valeur (GNF)");
    expect(ws.getRow(header + 1).getCell(2).value).toBe("Chargeur USB");
    expect(ws.getRow(header + 1).getCell(7).value).toBe(93000);
    expect(ws.getRow(header + 4).getCell(1).value).toBe("Total");
    expect(ws.getRow(header + 4).getCell(7).value).toBe(318000);
    // Logo (par défaut tant que l'entreprise n'a pas envoyé le sien) en haut à gauche.
    expect(ws.getImages()).toHaveLength(1);

    const audit = await prisma.auditLog.findMany({ where: { action: "report.export" }, orderBy: { createdAt: "asc" } });
    expect(audit).toHaveLength(3);
    expect(audit[0]!.after).toMatchObject({ report: "stock-alertes", format: "pdf", rows: 2 });
  });

  it("droits : consulter sans exporter, refus sans « Consulter les rapports », rapport ou format inconnus", async () => {
    await createUser({ username: "gerant", permissions: ["reports.view"] });
    const g = await bearerFor(app, "gerant", "Utilisateur2026");
    expect((await get(g, "/api/v1/reports/stock-alertes")).status).toBe(200);
    const pdf = await get(g, "/api/v1/reports/stock-alertes?format=pdf");
    expect(pdf.status).toBe(403);
    expect(pdf.body.error.details.permissionsManquantes[0].code).toBe("reports.export");

    await createUser({ username: "vendeur", permissions: ["stock.view"] });
    const v = await bearerFor(app, "vendeur", "Utilisateur2026");
    expect((await get(v, "/api/v1/reports/stock-alertes")).status).toBe(403);

    expect((await get(admin, "/api/v1/reports/inconnu")).status).toBe(404);
    expect((await get(admin, "/api/v1/reports/stock-alertes?format=docx")).status).toBe(400);
    expect((await get(admin, "/api/v1/reports/stock-alertes?etat=autre")).status).toBe(400);
  });
});
