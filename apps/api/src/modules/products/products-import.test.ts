import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

const app = createApp();
let admin: string;

beforeEach(async () => {
  await resetDatabase();
  await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  await request(app).post("/api/v1/units/common").set("Authorization", admin).send({});
});

afterAll(async () => {
  await prisma.$disconnect();
});

const HEADER = "Référence;Désignation;Catégorie;Unité;Code-barres;Prix d'achat (GNF);Prix de vente (GNF);Seuil d'alerte;Suivi du stock;Stock initial;Coût du stock initial (GNF)";
const csv = (...lines: string[]) => Buffer.from(`﻿${[HEADER, ...lines].join("\r\n")}\r\n`, "utf8");
const preview = (body: Buffer, token = admin) =>
  request(app).post("/api/v1/products/import/preview").set("Authorization", token).set("Content-Type", "text/csv").send(body);
const importFile = (body: Buffer, token = admin) =>
  request(app).post("/api/v1/products/import").set("Authorization", token).set("Content-Type", "text/csv").send(body);

describe("Import de produits (CSV)", () => {
  it("fournit un modèle lisible par Excel, que l'on peut réimporter tel quel", async () => {
    const res = await request(app).get("/api/v1/products/import/template").set("Authorization", admin).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on("data", (c: Buffer) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toContain("modele-import-produits.csv");
    const body = res.body as Buffer;
    expect(body.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(body.toString("utf8")).toContain("Désignation;Catégorie");

    const analysis = await preview(body);
    expect(analysis.body).toMatchObject({ totalRows: 2, validRows: 2, errorCount: 0, newCategories: ["Boissons", "Boissons › Sodas", "Alimentation"] });
  });

  it("aperçu : erreurs ligne par ligne, sans rien enregistrer", async () => {
    const res = await preview(
      csv(
        ";Coca-Cola 33 cl;Boissons > Sodas;pce;;4 500;6 000;24;Oui;48;",
        ";;;pce;;;6000;;;;",
        ";Sucre;;boîte;;1000;12,5;;;;",
        ";Huile 1 L;;pce;;;8000;;Peut-être;;",
        ";Lait;;pce;;;3000;;Oui;2,5;",
        ";Ticket;;;;;2000;;Non;3;",
      ),
    );
    expect(res.status).toBe(200);
    expect(res.body.totalRows).toBe(6);
    expect(res.body.validRows).toBe(1);
    const errs = res.body.errors as { line: number; column: string; message: string }[];
    const at = (line: number) => errs.filter((e) => e.line === line);
    expect(at(3).map((e) => e.column)).toContain("Désignation");
    expect(at(4).find((e) => e.column === "Unité")?.message).toContain("Unité inconnue « boîte »");
    expect(at(4).find((e) => e.column === "Prix de vente (GNF)")?.message).toContain("sans décimales");
    expect(at(5)[0]!.message).toContain("Oui ou Non");
    expect(at(6)[0]!.message).toContain("pce entiers");
    expect(at(7)[0]!.message).toContain("stock est suivi");
    expect(res.body.preview[0]).toMatchObject({ name: "Coca-Cola 33 cl", category: "Boissons › Sodas", salePrice: 6000, purchasePrice: 4500, initialQuantity: 48 });
    expect(await prisma.product.count()).toBe(0);
    expect(await prisma.category.count()).toBe(0);
  });

  it("refuse les doublons, dans le fichier comme en base", async () => {
    await request(app).post("/api/v1/products").set("Authorization", admin).send({ name: "Eau 1,5 L", reference: "EAU-15", barcode: "6191234567890", salePrice: 3000 });
    const res = await preview(
      csv(
        "eau-15;Autre eau;;;;;3000;;;;",
        ";Eau 50 cl;;;6191234567890;;2000;;;;",
        "JUS-1;Jus A;;;;;5000;;;;",
        "JUS-1;Jus B;;;11112222;;5000;;;;",
        ";Jus C;;;11112222;;5000;;;;",
      ),
    );
    const messages = (res.body.errors as { line: number; message: string }[]).map((e) => `${e.line}: ${e.message}`);
    expect(messages).toEqual([
      "2: La référence « eau-15 » est déjà utilisée par « Eau 1,5 L ».",
      "3: Le code-barres « 6191234567890 » est déjà utilisé par « Eau 1,5 L ».",
      "5: La référence « JUS-1 » apparaît déjà ligne 4.",
      "6: Le code-barres « 11112222 » apparaît déjà ligne 5.",
    ]);
  });

  it("tout ou rien : une seule erreur et rien n'est importé", async () => {
    const res = await importFile(csv(";Produit A;Divers;;;;1000;;;5;800", ";Produit B;;;;;abc;;;;"));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("IMPORT_INVALID");
    expect(res.body.error.message).toContain("1 erreur : aucun produit n'a été importé");
    expect(res.body.error.details[0]).toMatchObject({ line: 3, column: "Prix de vente (GNF)" });
    expect(await prisma.product.count()).toBe(0);
    expect(await prisma.category.count()).toBe(0);
    expect(await prisma.stockMovement.count()).toBe(0);
  });

  it("importe : références automatiques, catégories créées, stock initial et CUMP, audit", async () => {
    // Une référence saisie à la main occupe déjà le prochain numéro automatique.
    await request(app).post("/api/v1/products").set("Authorization", admin).send({ name: "Existant", reference: "ART-000001", salePrice: 1000 });
    const boissons = await request(app).post("/api/v1/categories").set("Authorization", admin).send({ name: "Boissons" });

    const res = await importFile(
      csv(
        ";Coca-Cola 33 cl;boissons > Sodas;pce;5449000000996;4 500;6 000;24;Oui;48;",
        ";Fanta 33 cl;Boissons > Sodas;Pièce;;4500;6000;;;24;4200",
        "RIZ-25;Riz parfumé;Alimentation;kg;;12000;14000;10;;25,5;11800",
        ";Photocopie;Services > Bureautique;;;;500;;Non;;",
      ),
    );
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ created: 4, categoriesCreated: 4, initialStocks: 3 });

    const products = await prisma.product.findMany({ include: { category: { include: { parent: true } }, unit: true, stocks: true }, orderBy: { createdAt: "asc" } });
    const byName = Object.fromEntries(products.map((p) => [p.name, p]));
    expect(byName["Coca-Cola 33 cl"]!.reference).toBe("ART-000002");
    expect(byName["Fanta 33 cl"]!.reference).toBe("ART-000003");
    expect(byName["Photocopie"]!.reference).toBe("ART-000004");
    expect(byName["Coca-Cola 33 cl"]!.category!.name).toBe("Sodas");
    expect(byName["Coca-Cola 33 cl"]!.category!.parentId).toBe(boissons.body.id);
    expect(byName["Photocopie"]!.category!.parent!.name).toBe("Services");
    expect(byName["Photocopie"]!.trackStock).toBe(false);
    const company = await prisma.company.findFirstOrThrow();
    expect(Number(byName["Fanta 33 cl"]!.alertThreshold)).toBe(Number(company.defaultAlertThreshold)); // seuil par défaut
    expect(Number(byName["Coca-Cola 33 cl"]!.alertThreshold)).toBe(24);
    expect(byName["Fanta 33 cl"]!.unit!.symbol).toBe("pce");

    // Stock initial : coût = prix d'achat si la colonne est vide ; CUMP = coût d'entrée.
    expect(Number(byName["Coca-Cola 33 cl"]!.stocks[0]!.quantity)).toBe(48);
    expect(Number(byName["Coca-Cola 33 cl"]!.stocks[0]!.averageCost)).toBe(4500);
    expect(Number(byName["Riz parfumé"]!.stocks[0]!.quantity)).toBe(25.5);
    expect(Number(byName["Riz parfumé"]!.stocks[0]!.averageCost)).toBe(11800);
    const movements = await prisma.stockMovement.findMany();
    expect(movements).toHaveLength(3);
    expect(movements.every((m) => m.type === "MANUAL_IN" && m.reason === "Stock initial" && m.sourceType === "product.import")).toBe(true);

    // Les mouvements créés en lot se comportent comme les autres : une sortie suit le CUMP.
    const exit = await request(app).post("/api/v1/stock/exits").set("Authorization", admin).send({ productId: byName["Fanta 33 cl"]!.id, quantity: 4, reason: "Casse" });
    expect(exit.status).toBe(201);
    expect(exit.body.stock).toMatchObject({ quantity: 20, averageCost: 4200 });

    // Le compteur continue après l'import.
    const next = await request(app).post("/api/v1/products").set("Authorization", admin).send({ name: "Après import", salePrice: 1000 });
    expect(next.body.reference).toBe("ART-000005");

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "product.import" } });
    expect(audit.after).toMatchObject({ produits: 4, categoriesCreees: 4, stocksInitiaux: 3 });

    // Réimporter le même fichier : références et code-barres déjà pris.
    const again = await preview(csv("RIZ-25;Riz parfumé;Alimentation;kg;;12000;14000;10;;;"));
    expect(again.body.errors[0].message).toContain("déjà utilisée");
  });

  it("lit les fichiers enregistrés par Excel français (Windows-1252), virgule ou point-virgule", async () => {
    const latin1 = Buffer.from(
      "Désignation;Catégorie;Prix de vente (GNF);Remarque\r\nCafé moulu;Épicerie;25000;à vérifier\r\n\"Thé \"\"vert\"\"; 20 sachets\";Épicerie;15000;\r\n\r\n",
      "latin1",
    );
    const res = await preview(latin1);
    expect(res.body).toMatchObject({ totalRows: 2, validRows: 2, newCategories: ["Épicerie"], ignoredColumns: ["Remarque"] });
    expect(res.body.preview.map((p: { name: string }) => p.name)).toEqual(["Café moulu", 'Thé "vert"; 20 sachets']);

    const comma = Buffer.from("designation,prix de vente\nBiscuit,1500\n", "utf8");
    expect((await preview(comma)).body).toMatchObject({ validRows: 1, errorCount: 0 });
  });

  it("signale un fichier inutilisable : colonnes obligatoires absentes, vide, trop de lignes", async () => {
    const missing = await preview(Buffer.from("Nom du produit;Tarif\nA;1000\n"));
    expect(missing.body.errors.map((e: { message: string }) => e.message)).toEqual([
      "Colonne obligatoire absente : « Désignation ». Utilisez le modèle à télécharger.",
      "Colonne obligatoire absente : « Prix de vente (GNF) ». Utilisez le modèle à télécharger.",
    ]);
    expect((await preview(Buffer.from(HEADER))).body.errors[0].message).toContain("aucun produit");
    expect((await preview(Buffer.alloc(0))).body.errors[0].message).toBe("Le fichier est vide.");

    const big = csv(...Array.from({ length: 2001 }, (_, i) => `;Produit ${i};;;;;1000;;;;`));
    const tooMany = await preview(big);
    expect(tooMany.body.errors[0].message).toContain("2 000 au maximum");
  });

  it("droits : création de produits obligatoire ; sans droit sur les catégories, pas de nouvelle catégorie", async () => {
    const viewer = await createUser({ username: "lecteur", permissions: ["products.view"] });
    const creator = await createUser({ username: "saisie", permissions: ["products.view", "products.create"] });
    const viewerToken = await bearerFor(app, viewer.username, "Utilisateur2026");
    const creatorToken = await bearerFor(app, creator.username, "Utilisateur2026");

    expect((await preview(csv(";A;;;;;1000;;;;"), viewerToken)).status).toBe(403);
    expect((await request(app).get("/api/v1/products/import/template").set("Authorization", viewerToken)).status).toBe(403);

    await request(app).post("/api/v1/categories").set("Authorization", admin).send({ name: "Divers" });
    const res = await preview(csv(";A;Divers;;;;1000;;;;", ";B;Nouvelle;;;;1000;;;;"), creatorToken);
    expect(res.body.validRows).toBe(1);
    expect(res.body.errors[0].message).toContain("pas le droit de créer des catégories");
  });

  it("catégories : 2 niveaux au maximum et rangement cohérent", async () => {
    const boissons = await request(app).post("/api/v1/categories").set("Authorization", admin).send({ name: "Boissons" });
    await request(app).post("/api/v1/categories").set("Authorization", admin).send({ name: "Jus", parentId: boissons.body.id });
    const res = await preview(
      csv(
        ";A;Épicerie > Jus;;;;1000;;;;",
        ";B;Jus > Bissap;;;;1000;;;;",
        ";C;A > B > C;;;;1000;;;;",
        ";D;Boissons > Jus;;;;1000;;;;",
        ";E;Snacks > Chips;;;;1000;;;;",
        ";F;Apéritif > Chips;;;;1000;;;;",
      ),
    );
    const byLine = Object.fromEntries((res.body.errors as { line: number; message: string }[]).map((e) => [e.line, e.message]));
    expect(byLine[2]).toContain("existe déjà dans « Boissons »");
    expect(byLine[3]).toContain("déjà une sous-catégorie");
    expect(byLine[4]).toContain("2 niveaux au maximum");
    expect(byLine[5]).toBeUndefined();
    expect(byLine[7]).toContain("rangée différemment");
    expect(res.body.newCategories).toEqual(["Snacks", "Snacks › Chips", "Apéritif"]);
  });
});
