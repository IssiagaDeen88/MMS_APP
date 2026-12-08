import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

const app = createApp();
let admin: string;
let adminId: string;
let companyId: string;
const year = new Date().getUTCFullYear();

/** Plus petite image PNG valide (1 × 1 pixel). */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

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

describe("Entreprise, factures et seuils", () => {
  it("lit les paramètres (valeurs par défaut) ; refuse sans settings.view", async () => {
    const res = await request(app).get("/api/v1/settings").set("Authorization", admin);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name: "Entreprise Test",
      currency: "GNF",
      timezone: "Africa/Conakry",
      vatEnabled: false,
      vatRate: 18,
      allowNegativeStock: false,
      defaultMaxDiscountPct: 0,
      expenseApprovalThreshold: 0,
      defaultAlertThreshold: 0,
      logoUrl: null,
    });

    await createUser({ username: "vendeur", password: "Vendeur2026x", permissions: ["sales.view"] });
    const vendeur = await bearerFor(app, "vendeur", "Vendeur2026x");
    expect((await request(app).get("/api/v1/settings").set("Authorization", vendeur)).status).toBe(403);
  });

  it("modifie les paramètres et n'enregistre dans l'audit que ce qui a changé", async () => {
    const res = await request(app).patch("/api/v1/settings").set("Authorization", admin).send({
      name: "Micka Multi-Services",
      nif: "123456789",
      phone: "622 00 11 22",
      email: "",
      vatEnabled: true,
      vatRate: 18,
      expenseApprovalThreshold: 2_000_000,
      defaultMaxDiscountPct: 10.5,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name: "Micka Multi-Services",
      nif: "123456789",
      phone: "+224622001122",
      email: null,
      vatEnabled: true,
      expenseApprovalThreshold: 2_000_000,
      defaultMaxDiscountPct: 10.5,
    });

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "settings.update" } });
    expect(audit.after).toEqual({
      name: "Micka Multi-Services",
      nif: "123456789",
      phone: "+224622001122",
      vatEnabled: true,
      expenseApprovalThreshold: 2_000_000,
      defaultMaxDiscountPct: 10.5,
    });

    // Le nouveau nom apparaît dans /me (menu de l'application).
    const me = await request(app).get("/api/v1/auth/me").set("Authorization", admin);
    expect(me.body.company.name).toBe("Micka Multi-Services");
  });

  it("refuse les valeurs invalides avec des messages en français", async () => {
    const res = await request(app)
      .patch("/api/v1/settings")
      .set("Authorization", admin)
      .send({ name: " ", vatRate: 150, expenseApprovalThreshold: 1500.5, defaultAlertThreshold: -1 });
    expect(res.status).toBe(400);
    const messages = res.body.error.details.map((d: { message: string }) => d.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        "Le nom de l'entreprise est obligatoire.",
        "Le taux de TVA ne peut pas dépasser 100 %.",
        "Le montant doit être un nombre entier (pas de décimales en GNF).",
        "Le seuil d'alerte ne peut pas être négatif.",
      ]),
    );
  });

  it("consulter ne suffit pas pour modifier (settings.update)", async () => {
    await createUser({ username: "lecteur", password: "Lecteur2026x", permissions: ["settings.view"] });
    const lecteur = await bearerFor(app, "lecteur", "Lecteur2026x");
    expect((await request(app).get("/api/v1/settings").set("Authorization", lecteur)).status).toBe(200);
    expect((await request(app).patch("/api/v1/settings").set("Authorization", lecteur).send({ nif: "1" })).status).toBe(403);
  });
});

describe("Logo", () => {
  it("envoi, affichage public (sans connexion), remplacement par une nouvelle version, suppression", async () => {
    const put = await request(app).put("/api/v1/settings/logo").set("Authorization", admin).set("Content-Type", "image/png").send(PNG);
    expect(put.status).toBe(200);
    expect(put.body.logoUrl).toMatch(new RegExp(`^/api/v1/settings/logo/${companyId}\\?v=\\d+$`));

    const img = await request(app).get(put.body.logoUrl);
    expect(img.status).toBe(200);
    expect(img.headers["content-type"]).toBe("image/png");
    expect(Buffer.compare(img.body as Buffer, PNG)).toBe(0);

    const del = await request(app).delete("/api/v1/settings/logo").set("Authorization", admin);
    expect(del.body.logoUrl).toBeNull();
    expect((await request(app).get(`/api/v1/settings/logo/${companyId}`)).status).toBe(404);

    const actions = (await prisma.auditLog.findMany({ select: { action: true } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["settings.logo_updated", "settings.logo_removed"]));
  });

  it("refuse un fichier qui n'est pas une image (même déclaré comme PNG) et un fichier trop lourd", async () => {
    const fake = await request(app)
      .put("/api/v1/settings/logo")
      .set("Authorization", admin)
      .set("Content-Type", "image/png")
      .send(Buffer.from("<script>alert(1)</script>"));
    expect(fake.status).toBe(400);
    expect(fake.body.error.code).toBe("INVALID_FILE");

    const big = Buffer.concat([PNG, Buffer.alloc(600 * 1024)]);
    const tooBig = await request(app).put("/api/v1/settings/logo").set("Authorization", admin).set("Content-Type", "image/png").send(big);
    expect(tooBig.status).toBe(413);
  });
});

describe("Numérotation", () => {
  it("formats par défaut et prochain numéro de chaque document", async () => {
    const res = await request(app).get("/api/v1/settings/numbering").set("Authorization", admin);
    expect(res.body).toHaveLength(9);
    expect(res.body).toEqual(expect.arrayContaining([expect.objectContaining({ type: "SUPPLIER_INVOICE", label: "Facture fournisseur", nextNumber: `FF-${year}-000001` })]));
    expect(res.body[0]).toMatchObject({ type: "INVOICE", label: "Facture", prefix: "FAC", issued: 0, nextNumber: `FAC-${year}-000001` });
  });

  it("modifie un format ; refuse un préfixe déjà pris par un autre document", async () => {
    const ok = await request(app)
      .put("/api/v1/settings/numbering")
      .set("Authorization", admin)
      .send({ formats: [{ type: "INVOICE", prefix: "fact", padding: 4, resetYearly: true }] });
    expect(ok.status).toBe(200);
    expect(ok.body[0].nextNumber).toBe(`FACT-${year}-0001`);

    const clash = await request(app)
      .put("/api/v1/settings/numbering")
      .set("Authorization", admin)
      .send({ formats: [{ type: "QUOTE", prefix: "REC", padding: 6, resetYearly: true }] });
    expect(clash.status).toBe(409);
    expect(clash.body.error.message).toBe("Le préfixe « REC » est déjà utilisé pour « Reçu ».");
  });

  it("compteur : numéros consécutifs, nouveau préfixe pour les suivants seulement", async () => {
    const n1 = await prisma.$transaction((tx) => nextDocumentNumber(tx, companyId, "INVOICE"));
    const n2 = await prisma.$transaction((tx) => nextDocumentNumber(tx, companyId, "INVOICE"));
    expect([n1, n2]).toEqual([`FAC-${year}-000001`, `FAC-${year}-000002`]);

    await request(app)
      .put("/api/v1/settings/numbering")
      .set("Authorization", admin)
      .send({ formats: [{ type: "INVOICE", prefix: "F", padding: 6, resetYearly: true }] });
    const n3 = await prisma.$transaction((tx) => nextDocumentNumber(tx, companyId, "INVOICE"));
    expect(n3).toBe(`F-${year}-000003`);

    // Chaque type de document a son propre compteur.
    expect(await prisma.$transaction((tx) => nextDocumentNumber(tx, companyId, "RECEIPT"))).toBe(`REC-${year}-000001`);
  });

  it("aucun trou : une transaction annulée ne consomme pas de numéro", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await nextDocumentNumber(tx, companyId, "QUOTE");
        throw new Error("vente annulée en cours de route");
      }),
    ).rejects.toThrow("vente annulée");
    expect(await prisma.$transaction((tx) => nextDocumentNumber(tx, companyId, "QUOTE"))).toBe(`DEV-${year}-000001`);
  });

  it("aucun doublon : 15 documents créés en même temps reçoivent 15 numéros différents et consécutifs", async () => {
    const numbers = await Promise.all(
      Array.from({ length: 15 }, () =>
        prisma.$transaction((tx) => nextDocumentNumber(tx, companyId, "INVOICE"), { maxWait: 60_000, timeout: 60_000 }),
      ),
    );
    expect(new Set(numbers).size).toBe(15);
    expect([...numbers].sort()).toEqual(Array.from({ length: 15 }, (_, i) => `FAC-${year}-${String(i + 1).padStart(6, "0")}`));
  });

  it("sans remise à zéro annuelle : pas d'année dans le numéro, compteur continu", async () => {
    await request(app)
      .put("/api/v1/settings/numbering")
      .set("Authorization", admin)
      .send({ formats: [{ type: "EXPENSE", prefix: "DEP", padding: 5, resetYearly: false }] });
    const a = await prisma.$transaction((tx) => nextDocumentNumber(tx, companyId, "EXPENSE", new Date("2026-12-31T23:00:00Z")));
    const b = await prisma.$transaction((tx) => nextDocumentNumber(tx, companyId, "EXPENSE", new Date("2027-01-01T08:00:00Z")));
    expect([a, b]).toEqual(["DEP-00001", "DEP-00002"]);
  });

  it("avec remise à zéro annuelle : le compteur repart de 1 au 1er janvier", async () => {
    const dec = await prisma.$transaction((tx) => nextDocumentNumber(tx, companyId, "RECEIPT", new Date("2026-12-31T23:59:00Z")));
    const jan = await prisma.$transaction((tx) => nextDocumentNumber(tx, companyId, "RECEIPT", new Date("2027-01-01T00:01:00Z")));
    expect([dec, jan]).toEqual(["REC-2026-000001", "REC-2027-000001"]);
  });
});

describe("Modes de paiement", () => {
  it("liste les 5 modes par défaut dans l'ordre, crée, modifie et réordonne", async () => {
    const list = await request(app).get("/api/v1/payment-methods").set("Authorization", admin);
    expect(list.body.map((m: { name: string }) => m.name)).toEqual(["Espèces", "Orange Money", "MTN MoMo", "Virement", "Chèque"]);

    const created = await request(app)
      .post("/api/v1/payment-methods")
      .set("Authorization", admin)
      .send({ name: "Wave", kind: "MOBILE_MONEY", requiresReference: true });
    expect(created.status).toBe(201);
    expect((await request(app).post("/api/v1/payment-methods").set("Authorization", admin).send({ name: "wave", kind: "OTHER" })).status).toBe(409);

    const updated = await request(app)
      .patch(`/api/v1/payment-methods/${created.body.id}`)
      .set("Authorization", admin)
      .send({ requiresReference: false });
    expect(updated.body.requiresReference).toBe(false);

    const ids = (await request(app).get("/api/v1/payment-methods").set("Authorization", admin)).body.map((m: { id: string }) => m.id);
    const reordered = await request(app).put("/api/v1/payment-methods/order").set("Authorization", admin).send({ ids: [...ids].reverse() });
    expect(reordered.body[0].name).toBe("Wave");
  });

  it("supprime un mode jamais utilisé ; refuse si déjà utilisé (il faut le désactiver)", async () => {
    const methods = await prisma.paymentMethod.findMany({ orderBy: { sortOrder: "asc" } });
    const [especes, orange] = methods as [(typeof methods)[0], (typeof methods)[0]];
    const branch = await prisma.branch.findFirstOrThrow();
    await prisma.moneyMovement.create({
      data: { companyId, branchId: branch.id, paymentMethodId: especes.id, direction: "IN", type: "SALE_PAYMENT", amount: 10_000n, createdById: adminId },
    });

    const used = await request(app).delete(`/api/v1/payment-methods/${especes.id}`).set("Authorization", admin);
    expect(used.status).toBe(409);
    expect(used.body.error.code).toBe("IN_USE");

    expect((await request(app).delete(`/api/v1/payment-methods/${orange.id}`).set("Authorization", admin)).status).toBe(204);
    const list = await request(app).get("/api/v1/payment-methods").set("Authorization", admin);
    expect(list.body.find((m: { id: string; inUse: boolean }) => m.id === especes.id).inUse).toBe(true);
  });

  it("garde toujours au moins un mode de paiement actif", async () => {
    const methods = await prisma.paymentMethod.findMany({ orderBy: { sortOrder: "asc" } });
    await prisma.paymentMethod.updateMany({ where: { id: { not: methods[0]!.id } }, data: { isActive: false } });
    const res = await request(app).patch(`/api/v1/payment-methods/${methods[0]!.id}`).set("Authorization", admin).send({ isActive: false });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("LAST_PAYMENT_METHOD");
  });
});

describe("Agence et caisses", () => {
  it("renomme le Siège et complète ses coordonnées", async () => {
    const branch = await prisma.branch.findFirstOrThrow();
    const res = await request(app)
      .patch(`/api/v1/branches/${branch.id}`)
      .set("Authorization", admin)
      .send({ name: "Siège Kaloum", address: "Kaloum, Conakry", phone: "622 33 44 55" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: "Siège Kaloum", phone: "+224622334455" });
    expect(await prisma.auditLog.count({ where: { action: "branch.update" } })).toBe(1);
  });

  it("crée des caisses dans l'agence principale, refuse les doublons, désactive ; pas si la caisse est ouverte", async () => {
    const c1 = await request(app).post("/api/v1/cash-registers").set("Authorization", admin).send({ name: "Caisse 1" });
    expect(c1.status).toBe(201);
    expect(c1.body.branch.name).toBe("Siège");
    expect((await request(app).post("/api/v1/cash-registers").set("Authorization", admin).send({ name: "caisse 1" })).status).toBe(409);

    await prisma.cashSession.create({ data: { cashRegisterId: c1.body.id, openedById: adminId } });
    const open = await request(app).patch(`/api/v1/cash-registers/${c1.body.id}`).set("Authorization", admin).send({ isActive: false });
    expect(open.status).toBe(409);
    expect(open.body.error.code).toBe("REGISTER_OPEN");

    await prisma.cashSession.updateMany({ data: { status: "CLOSED", closedAt: new Date() } });
    const off = await request(app).patch(`/api/v1/cash-registers/${c1.body.id}`).set("Authorization", admin).send({ isActive: false, name: "Caisse principale" });
    expect(off.body).toMatchObject({ isActive: false, name: "Caisse principale", sessionsCount: 1 });
  });
});
