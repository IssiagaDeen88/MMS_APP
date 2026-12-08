import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { recordBalanceEntry } from "../../lib/balances.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

const app = createApp();
let admin: string;
let adminId: string;
let companyId: string;

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  adminId = user.id;
  companyId = user.companyId;
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
});

afterAll(async () => {
  await prisma.$disconnect();
});

const post = (path: string, body: object, token = admin) => request(app).post(path).set("Authorization", token).send(body);
const get = (path: string, token = admin) => request(app).get(path).set("Authorization", token);
const patch = (path: string, body: object) => request(app).patch(path).set("Authorization", admin).send(body);
const sendCsv = (path: string, text: string, encoding: BufferEncoding = "utf8") =>
  request(app).post(path).set("Authorization", admin).set("Content-Type", "text/csv").send(Buffer.from(text, encoding));

describe("Clients", () => {
  it("création avec solde de départ tracé ; téléphone normalisé ; doublon de téléphone signalé", async () => {
    const res = await post("/api/v1/customers", { name: "Mamadou Diallo", phone: "622 12 34 56", email: "M.Diallo@Mail.gn", creditLimit: 500000, openingBalance: 150000 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ phone: "+224622123456", email: "m.diallo@mail.gn", balance: 150000, creditLimit: 500000, availableCredit: 350000, overLimit: false });

    const entries = await get(`/api/v1/customers/${res.body.id}/balance-entries`);
    expect(entries.body.items).toHaveLength(1);
    expect(entries.body.items[0]).toMatchObject({ type: "OPENING_BALANCE", typeLabel: "Solde de départ", amount: 150000, balanceAfter: 150000, createdBy: { fullName: "Admin Test" } });

    const dup = await post("/api/v1/customers", { name: "Aïssatou Diallo", phone: "+224622123456" });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatchObject({ code: "PHONE_IN_USE", message: "Ce numéro est déjà celui du client « Mamadou Diallo »." });
    expect(dup.body.error.details[0].existing.id).toBe(res.body.id);
    expect((await post("/api/v1/customers", { name: "Aïssatou Diallo", phone: "00224622123456", allowDuplicatePhone: true })).status).toBe(201);

    const invalid = await post("/api/v1/customers", { name: "", phone: "1234", email: "pas-un-email", creditLimit: 10.5 });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.details.map((d: { champ: string }) => d.champ).sort()).toEqual(["creditLimit", "email", "name", "phone"]);

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "customer.create", entityId: res.body.id } });
    expect(audit.after).toMatchObject({ soldeDepart: 150000 });
  });

  it("liste : recherche par nom ou téléphone, filtres de solde, totaux des créances", async () => {
    await post("/api/v1/customers", { name: "Mamadou Diallo", phone: "622123456", creditLimit: 100000, openingBalance: 50000 });
    await post("/api/v1/customers", { name: "Fatoumata Camara", phone: "655987654", creditLimit: 100000, openingBalance: 250000 });
    await post("/api/v1/customers", { name: "Boutique Sow", phone: "620000000" });

    expect((await get("/api/v1/customers?q=diallo")).body.items.map((c: { name: string }) => c.name)).toEqual(["Mamadou Diallo"]);
    expect((await get("/api/v1/customers?q=655 98")).body.items.map((c: { name: string }) => c.name)).toEqual(["Fatoumata Camara"]);
    expect((await get(`/api/v1/customers?q=${encodeURIComponent("+224 622")}`)).body.items.map((c: { name: string }) => c.name)).toEqual(["Mamadou Diallo"]);

    const due = await get("/api/v1/customers?balance=due");
    expect(due.body.total).toBe(2);
    const over = await get("/api/v1/customers?balance=over_limit");
    expect(over.body.items.map((c: { name: string; overLimit: boolean }) => [c.name, c.overLimit])).toEqual([["Fatoumata Camara", true]]);
    expect(due.body.summary).toEqual({ totalDue: 300000, dueCount: 2, overLimitCount: 1 });
  });

  it("modification : le changement de plafond est tracé à part ; archivage refusé tant que le client doit de l'argent", async () => {
    const c = (await post("/api/v1/customers", { name: "Mamadou Diallo", creditLimit: 100000, openingBalance: 40000 })).body;
    const updated = await patch(`/api/v1/customers/${c.id}`, { creditLimit: 300000, address: "Kaloum" });
    expect(updated.body).toMatchObject({ creditLimit: 300000, availableCredit: 260000, address: "Kaloum" });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "customer.credit_limit" } });
    expect(audit.before).toEqual({ creditLimit: 100000, address: null });
    expect(audit.after).toMatchObject({ creditLimit: 300000, address: "Kaloum" });

    const refused = await post(`/api/v1/customers/${c.id}/archive`, {});
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toBe("« Mamadou Diallo » doit encore 40 000 GNF : son solde doit être réglé avant l'archivage.");

    // Règlement (le module Ventes & caisse l'enregistrera) : le solde revient à 0.
    await prisma.$transaction((tx) =>
      recordBalanceEntry(tx, { companyId, party: { kind: "customer", id: c.id }, type: "CUSTOMER_PAYMENT", amount: -40000, reason: "Règlement", userId: adminId }),
    );
    const archived = await post(`/api/v1/customers/${c.id}/archive`, {});
    expect(archived.status).toBe(200);
    expect(archived.body.archivedAt).not.toBeNull();
    expect((await get("/api/v1/customers")).body.total).toBe(0);
    expect((await get("/api/v1/customers?status=archived")).body.total).toBe(1);
    expect((await post(`/api/v1/customers/${c.id}/restore`, {})).body.archivedAt).toBeNull();

    const history = await get(`/api/v1/customers/${c.id}/balance-entries`);
    expect(history.body.items.map((e: { typeLabel: string; amount: number; balanceAfter: number }) => [e.typeLabel, e.amount, e.balanceAfter])).toEqual([
      ["Règlement du client", -40000, 0],
      ["Solde de départ", 40000, 40000],
    ]);
  });

  it("registre des soldes : opérations simultanées sans perte, une ligne = un seul tiers", async () => {
    const c = (await post("/api/v1/customers", { name: "Client pressé" })).body;
    await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        prisma.$transaction((tx) => recordBalanceEntry(tx, { companyId, party: { kind: "customer", id: c.id }, type: "SALE_CREDIT", amount: 1000 * (i + 1), userId: adminId }), {
          maxWait: 15000,
          timeout: 30000,
        }),
      ),
    );
    const customer = await prisma.customer.findUniqueOrThrow({ where: { id: c.id } });
    expect(Number(customer.balance)).toBe(36000);
    const entries = await prisma.balanceEntry.findMany({ where: { customerId: c.id }, orderBy: { balanceAfter: "asc" } });
    expect(entries).toHaveLength(8);
    expect(Number(entries.at(-1)!.balanceAfter)).toBe(36000);

    await expect(
      prisma.balanceEntry.create({ data: { companyId, type: "ADJUSTMENT", amount: 1n, balanceAfter: 1n, createdById: adminId } }),
    ).rejects.toThrow();
  });

  it("droits : consultation seule, export réservé", async () => {
    await createUser({ username: "vendeur", permissions: ["customers.view"] });
    const token = await bearerFor(app, "vendeur", "Utilisateur2026");
    expect((await get("/api/v1/customers", token)).status).toBe(200);
    expect((await post("/api/v1/customers", { name: "X" }, token)).status).toBe(403);
    expect((await get("/api/v1/customers/export", token)).status).toBe(403);
    expect((await get("/api/v1/customers/import/template", token)).status).toBe(403);

    await post("/api/v1/customers", { name: "Mamadou Diallo", phone: "622123456", creditLimit: 100000, openingBalance: 25000 });
    const csv = await get("/api/v1/customers/export");
    expect(csv.status).toBe(200);
    expect(csv.text).toContain("Nom;Téléphone;E-mail;Adresse;Plafond de crédit (GNF);Solde dû (GNF)");
    expect(csv.text).toContain("Mamadou Diallo;+224622123456;;;100000;25000;75000;;Actif");
  });

  it("plafond de crédit : droit à part, « Modifier un client » ne suffit pas", async () => {
    await createUser({ username: "vendeur", permissions: ["customers.view", "customers.create", "customers.update"] });
    const token = await bearerFor(app, "vendeur", "Utilisateur2026");
    const patchAs = (path: string, body: object) => request(app).patch(path).set("Authorization", token).send(body);

    // Création : sans plafond, oui ; avec un plafond, non.
    const refused = await post("/api/v1/customers", { name: "Client A", creditLimit: 500000 }, token);
    expect(refused.status).toBe(403);
    expect(refused.body.error.details[0].champ).toBe("creditLimit");
    const c = await post("/api/v1/customers", { name: "Client A", creditLimit: 0 }, token);
    expect(c.status).toBe(201);

    // Modification : les autres champs, oui ; le plafond, non (même renvoyé inchangé, il passe).
    expect((await patchAs(`/api/v1/customers/${c.body.id}`, { address: "Kaloum", creditLimit: 0 })).status).toBe(200);
    expect((await patchAs(`/api/v1/customers/${c.body.id}`, { creditLimit: 1000000 })).status).toBe(403);
    expect((await get(`/api/v1/customers/${c.body.id}`)).body).toMatchObject({ address: "Kaloum", creditLimit: 0 });

    // Import : une ligne avec un plafond est refusée.
    const csv = "Nom;Plafond de crédit (GNF)\nClient B;200000\nClient C;\n";
    const preview = await request(app).post("/api/v1/customers/import/preview").set("Authorization", token).set("Content-Type", "text/csv").send(Buffer.from(csv));
    expect(preview.body).toMatchObject({ validRows: 1, errorCount: 1 });
    expect(preview.body.errors[0]).toMatchObject({ line: 2, column: "Plafond de crédit (GNF)" });

    // Avec le droit : accepté et tracé.
    const manager = await createUser({ username: "gerant", permissions: ["customers.view", "customers.update", "customers.credit_limit"] });
    const managerToken = await bearerFor(app, manager.username, "Utilisateur2026");
    const raised = await request(app).patch(`/api/v1/customers/${c.body.id}`).set("Authorization", managerToken).send({ creditLimit: 1000000 });
    expect(raised.status).toBe(200);
    expect(raised.body.creditLimit).toBe(1000000);
    expect(await prisma.auditLog.count({ where: { action: "customer.credit_limit", entityId: c.body.id } })).toBe(1);
  });
});

describe("Fournisseurs", () => {
  it("fiche complète, dette de départ, filtre « nous lui devons », archivage protégé, export", async () => {
    const s = await post("/api/v1/suppliers", { name: "Grossiste Bah", contactName: "Ibrahima Bah", phone: "620112233", paymentTerms: "30 jours", openingBalance: 2500000 });
    expect(s.status).toBe(201);
    expect(s.body).toMatchObject({ contactName: "Ibrahima Bah", paymentTerms: "30 jours", balance: 2500000, phone: "+224620112233" });
    await post("/api/v1/suppliers", { name: "SODIBO Boissons" });

    const list = await get("/api/v1/suppliers?balance=due");
    expect(list.body.items.map((x: { name: string }) => x.name)).toEqual(["Grossiste Bah"]);
    expect(list.body.summary).toEqual({ totalDue: 2500000, dueCount: 1 });
    expect((await get("/api/v1/suppliers?q=ibrahima")).body.total).toBe(1);

    const refused = await post(`/api/v1/suppliers/${s.body.id}/archive`, {});
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toBe("Nous devons encore 2 500 000 GNF à « Grossiste Bah » : la dette doit être réglée avant l'archivage.");

    const dup = await post("/api/v1/suppliers", { name: "Autre", phone: "+224 620 11 22 33" });
    expect(dup.body.error.code).toBe("PHONE_IN_USE");

    const updated = await patch(`/api/v1/suppliers/${s.body.id}`, { paymentTerms: "Comptant", contactName: null });
    expect(updated.body).toMatchObject({ paymentTerms: "Comptant", contactName: null });

    const history = await get(`/api/v1/suppliers/${s.body.id}/balance-entries`);
    expect(history.body.items[0]).toMatchObject({ typeLabel: "Solde de départ", amount: 2500000 });

    const csv = await get("/api/v1/suppliers/export");
    expect(csv.text).toContain("Grossiste Bah;;+224620112233;;;Comptant;;2500000;Actif");
  });
});

describe("Import CSV des clients et fournisseurs", () => {
  const CUSTOMER_HEADER = "Nom;Téléphone;E-mail;Adresse;Notes;Plafond de crédit (GNF);Solde dû (GNF)";

  it("modèle téléchargeable et réimportable tel quel", async () => {
    for (const [path, count] of [["/api/v1/customers", 2], ["/api/v1/suppliers", 2]] as const) {
      const template = await get(`${path}/import/template`);
      expect(template.status).toBe(200);
      const analysis = await sendCsv(`${path}/import/preview`, template.text);
      expect(analysis.body).toMatchObject({ totalRows: count, validRows: count, errorCount: 0 });
    }
  });

  it("aperçu : erreurs bloquantes et doublons probables signalés, rien d'enregistré", async () => {
    await post("/api/v1/customers", { name: "Mamadou Diallo", phone: "622123456" });
    const res = await sendCsv(
      "/api/v1/customers/import/preview",
      [
        CUSTOMER_HEADER,
        "Mamadou Diallo;;;;;;",
        "Aïssatou Barry;622 12 34 56;;;;;",
        ";655000000;;;;;",
        "Kadiatou Sylla;1234;;;;;",
        "Ousmane Bah;;pas-un-email;;;;",
        "Alpha Condé;;;;;100 000,5;abc",
        "Mariama Sow;664 00 00 00;;;;200 000;50 000",
        "Mariama Sow;664000000;;;;;",
      ].join("\r\n"),
    );
    expect(res.body).toMatchObject({ totalRows: 8, validRows: 4, errorCount: 5, warningCount: 4, totalOpeningBalance: 50000 });
    expect(res.body.errors.map((e: { line: number; column: string }) => `${e.line} ${e.column}`)).toEqual([
      "4 Nom",
      "5 Téléphone",
      "6 E-mail",
      "7 Solde dû (GNF)",
      "7 Plafond de crédit (GNF)",
    ].sort((a, b) => Number(a.split(" ")[0]) - Number(b.split(" ")[0])));
    expect(res.body.warnings.map((w: { line: number; message: string }) => `${w.line}: ${w.message}`)).toEqual([
      "2: Un client « Mamadou Diallo » existe déjà : vérifiez qu'il ne s'agit pas d'un doublon.",
      "3: Ce numéro est déjà celui de « Mamadou Diallo ».",
      "9: Même numéro que la ligne 8.",
      "9: Même nom que la ligne 8.",
    ]);
    expect(res.body.preview.find((p: { name: string }) => p.name === "Mariama Sow")).toMatchObject({ phone: "+224664000000", creditLimit: 200000, openingBalance: 50000 });
    expect(await prisma.customer.count()).toBe(1);
  });

  it("tout ou rien, puis import : fiches, soldes de départ tracés, audit ; fichier Excel Windows-1252", async () => {
    const bad = await sendCsv("/api/v1/customers/import", [CUSTOMER_HEADER, "Client A;;;;;;1000", "Client B;;;;;;-5"].join("\r\n"));
    expect(bad.status).toBe(422);
    expect(bad.body.error.message).toBe("Le fichier contient 1 erreur : aucun client n'a été importé.");
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.balanceEntry.count()).toBe(0);

    const latin1 = [CUSTOMER_HEADER, "Aïssatou Barry;622 12 34 56;;Dixinn;Très fidèle;300 000;120 000", "Boutique Sow & Fils;;;;;;", "Élhadj Camara;655987654;;;;;80000"].join("\r\n");
    const res = await sendCsv("/api/v1/customers/import", latin1, "latin1");
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ created: 3, openingBalances: 2, totalOpeningBalance: 200000 });

    const barry = await prisma.customer.findFirstOrThrow({ where: { name: "Aïssatou Barry" } });
    expect(barry).toMatchObject({ phone: "+224622123456", notes: "Très fidèle", address: "Dixinn", createdById: adminId });
    expect(Number(barry.balance)).toBe(120000);
    expect(Number(barry.creditLimit)).toBe(300000);
    expect(barry.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    const entries = await prisma.balanceEntry.findMany({ orderBy: { amount: "asc" } });
    expect(entries.map((e) => [Number(e.amount), Number(e.balanceAfter), e.type, e.sourceType])).toEqual([
      [80000, 80000, "OPENING_BALANCE", "customer.import"],
      [120000, 120000, "OPENING_BALANCE", "customer.import"],
    ]);
    // Les fiches importées vivent ensuite normalement dans le registre.
    await prisma.$transaction((tx) => recordBalanceEntry(tx, { companyId, party: { kind: "customer", id: barry.id }, type: "SALE_CREDIT", amount: 30000, userId: adminId }));
    expect((await get(`/api/v1/customers/${barry.id}`)).body).toMatchObject({ balance: 150000, availableCredit: 150000 });

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "customer.import" } });
    expect(audit.after).toMatchObject({ fiches: 3, soldesDeDepart: 2, totalSoldes: 200000 });
  });

  it("fournisseurs : en-têtes synonymes, colonnes inconnues ignorées, dettes de départ", async () => {
    const res = await sendCsv(
      "/api/v1/suppliers/import",
      ["Fournisseur,Interlocuteur,Tel,Conditions,Dette,Catégorie", "Grossiste Bah,Ibrahima Bah,620112233,30 jours,2500000,Riz", "SODIBO,,,,,Boissons"].join("\n"),
    );
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ created: 2, openingBalances: 1, totalOpeningBalance: 2500000 });
    const bah = await prisma.supplier.findFirstOrThrow({ where: { name: "Grossiste Bah" } });
    expect(bah).toMatchObject({ contactName: "Ibrahima Bah", paymentTerms: "30 jours", phone: "+224620112233" });
    expect((await get("/api/v1/suppliers?balance=due")).body.summary.totalDue).toBe(2500000);

    const preview = await sendCsv("/api/v1/suppliers/import/preview", "Fournisseur;Catégorie\nX;Y\n");
    expect(preview.body.ignoredColumns).toEqual(["Catégorie"]);
  });
});
