import { priceCart } from "@micka/shared";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";
import { autoCloseAt, autoCloseExpiredSessions, isCashDayOver } from "../cash/cash-auto-close.js";

const app = createApp();
let admin: string;
let registerId: string;
let register2Id: string;
let methods: Record<string, string>;
let products: Record<string, string>;
const YEAR = new Date().getUTCFullYear();

const CASHIER_PERMS = ["sales.create", "sales.view", "cash.open_close", "cash.collect", "cash.view", "customers.view", "products.view"] as const;

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  const branch = await prisma.branch.findFirstOrThrow();
  registerId = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } })).id;
  register2Id = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 2" } })).id;
  methods = Object.fromEntries((await prisma.paymentMethod.findMany({ where: { companyId: user.companyId } })).map((m) => [m.name, m.id]));
  const units = (await request(app).post("/api/v1/units/common").set("Authorization", admin).send({})).body.units as { name: string; id: string }[];
  const unit = (n: string) => units.find((u) => u.name === n)!.id;
  products = {};
  for (const [name, price, cost, qty, u] of [
    ["Coca-Cola 33 cl", 6000, 4500, 48, "Pièce"],
    ["Riz parfumé", 12000, 9000, 50, "Kilogramme"],
    ["Savon", 2500, 1500, 1, "Pièce"],
  ] as const) {
    const p = await call(admin).post("/api/v1/products").send({ name, salePrice: price, purchasePrice: cost, unitId: unit(u), initialStock: { quantity: qty, unitCost: cost } });
    products[name] = p.body.id;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

function call(token: string) {
  return {
    get: (path: string) => request(app).get(path).set("Authorization", token),
    post: (path: string) => request(app).post(path).set("Authorization", token),
    patch: (path: string) => request(app).patch(path).set("Authorization", token),
    put: (path: string) => request(app).put(path).set("Authorization", token),
    delete: (path: string) => request(app).delete(path).set("Authorization", token),
  };
}

async function cashier(username = "caissier", extra: string[] = []) {
  await createUser({ username, permissions: [...CASHIER_PERMS, ...extra] as never });
  return bearerFor(app, username, "Utilisateur2026");
}

async function openSession(token: string, register = registerId, openingFloat = 100000) {
  return call(token).post("/api/v1/cash/sessions").send({ cashRegisterId: register, openingFloat });
}

/** Panier en cours rempli avec des articles [nom, quantité]. */
async function cartWith(token: string, lines: [string, number][]) {
  let cart = (await call(token).get("/api/v1/carts/current")).body;
  for (const [name, quantity] of lines) cart = (await call(token).post(`/api/v1/carts/${cart.id}/items`).send({ productId: products[name], quantity })).body;
  return cart;
}

const stockOf = async (name: string) => Number((await prisma.productStock.findFirstOrThrow({ where: { productId: products[name] } })).quantity);

describe("Calcul des montants", () => {
  it("remises de ligne et globale, répartition exacte au centime près, TVA extraite des prix TTC", () => {
    const r = priceCart({
      lines: [
        { quantity: 3, unitPrice: 1000, discountPct: null, discountAmount: 0 },
        { quantity: 1, unitPrice: 1000, discountPct: 10, discountAmount: 0 },
        { quantity: 1, unitPrice: 1001, discountPct: null, discountAmount: 5000 },
      ],
      globalDiscountPct: null,
      globalDiscountAmount: 100,
      vatEnabled: true,
      vatRate: 18,
    });
    expect(r).toMatchObject({ subtotal: 5001, lineDiscounts: 1101, globalDiscount: 100, total: 3800, vatTotal: 580 });
    expect(r.lines.map((l) => l.net).reduce((a, b) => a + b, 0)).toBe(3800);
    expect(r.lines[2]!.net).toBe(0);
  });
});

describe("Sessions de caisse", () => {
  it("vente impossible sans session ; une session par caisse et par caissier", async () => {
    const c1 = await cashier("caissier1");
    const c2 = await cashier("caissier2");
    const cart = await cartWith(c1, [["Coca-Cola 33 cl", 1]]);
    const refused = await call(c1).post(`/api/v1/carts/${cart.id}/checkout`).send({ expectedTotal: 6000, payments: [{ paymentMethodId: methods["Espèces"], amount: 6000 }] });
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toBe("Ouvrez une session de caisse avant d'enregistrer une vente.");

    expect((await openSession(c1)).status).toBe(201);
    const busy = await openSession(c2);
    expect(busy.body.error.message).toBe("La caisse « Caisse 1 » est déjà ouverte par Utilisateur caissier1.");
    const twice = await openSession(c1, register2Id);
    expect(twice.body.error.message).toBe("Vous avez déjà une session ouverte sur « Caisse 1 » : clôturez-la d'abord.");
    expect((await openSession(c2, register2Id)).status).toBe(201);

    const registers = await call(c1).get("/api/v1/cash/registers");
    expect(registers.body.map((r: { name: string; openSession: { openedBy: { fullName: string } } }) => [r.name, r.openSession.openedBy.fullName])).toEqual([
      ["Caisse 1", "Utilisateur caissier1"],
      ["Caisse 2", "Utilisateur caissier2"],
    ]);
  });

  it("clôture : attendu par mode (fond + encaissements), écarts, validation par un autre responsable", async () => {
    const c = await cashier();
    const session = (await openSession(c, registerId, 50000)).body;
    const cart = await cartWith(c, [["Coca-Cola 33 cl", 2]]);
    await call(c)
      .post(`/api/v1/carts/${cart.id}/checkout`)
      .send({ expectedTotal: 12000, payments: [{ paymentMethodId: methods["Espèces"], amount: 7000, tendered: 10000 }, { paymentMethodId: methods["Orange Money"], amount: 5000, reference: "OM123" }] });

    const live = (await call(c).get("/api/v1/cash/sessions/current")).body.session;
    const line = (name: string) => live.methods.find((m: { name: string }) => m.name === name);
    expect(line("Espèces")).toMatchObject({ received: 7000, openingFloat: 50000, expected: 57000 });
    expect(line("Orange Money")).toMatchObject({ received: 5000, expected: 5000 });
    expect(live).toMatchObject({ salesCount: 1, salesTotal: 12000, receivedTotal: 12000 });

    const missing = await call(c).post(`/api/v1/cash/sessions/${session.id}/close`).send({ counts: [{ paymentMethodId: methods["Espèces"], declaredAmount: 57000 }] });
    expect(missing.body.error.message).toContain("Indiquez le montant constaté pour : Orange Money");

    const counts = live.methods.map((m: { paymentMethodId: string; name: string; expected: number }) => ({
      paymentMethodId: m.paymentMethodId,
      declaredAmount: m.name === "Espèces" ? 55000 : m.expected,
    }));
    const closed = await call(c).post(`/api/v1/cash/sessions/${session.id}/close`).send({ counts, note: "Billet de 2 000 introuvable" });
    expect(closed.body).toMatchObject({ status: "CLOSED", differenceTotal: -2000 });
    expect(closed.body.methods.find((m: { name: string }) => m.name === "Espèces")).toMatchObject({ expected: 57000, declared: 55000, difference: -2000 });

    // Plus de vente possible sur une session clôturée.
    const cart2 = await cartWith(c, [["Coca-Cola 33 cl", 1]]);
    expect((await call(c).post(`/api/v1/carts/${cart2.id}/checkout`).send({ expectedTotal: 6000, payments: [] })).body.error.code).toBe("NO_CASH_SESSION");

    // Seul l'administrateur valide l'écart : ni le caissier, ni un autre employé, même avec « toutes les caisses ».
    expect((await call(c).post(`/api/v1/cash/sessions/${session.id}/validate`).send({})).status).toBe(403);
    const chef = await cashier("chef");
    expect((await call(chef).post(`/api/v1/cash/sessions/${session.id}/validate`).send({})).status).toBe(403);

    const validated = await call(admin).post(`/api/v1/cash/sessions/${session.id}/validate`).send({ note: "Écart accepté" });
    expect(validated.body).toMatchObject({ status: "VALIDATED", validationNote: "Écart accepté" });
  });

  it("clôture sans écart : validée d'office", async () => {
    const session = (await openSession(admin, registerId, 20000)).body;
    const counts = session.methods.map((m: { paymentMethodId: string; expected: number }) => ({ paymentMethodId: m.paymentMethodId, declaredAmount: m.expected }));
    const closed = await call(admin).post(`/api/v1/cash/sessions/${session.id}/close`).send({ counts });
    expect(closed.body).toMatchObject({ status: "VALIDATED", differenceTotal: 0 });
  });
});

describe("Clôture automatique des caisses (23 h 55)", () => {
  /** Fait comme si la session avait été ouverte la veille à 9 h (heure de Conakry = UTC). */
  async function backdate(sessionId: string) {
    const d = new Date();
    const yesterday9h = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - 1, 9, 0));
    await prisma.cashSession.update({ where: { id: sessionId }, data: { openedAt: yesterday9h } });
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - 1, 23, 55));
  }

  it("heure de clôture et fin de journée selon le fuseau de l'entreprise", () => {
    // Conakry (UTC) : 23 h 55 UTC ; Paris en hiver (UTC+1) : 22 h 55 UTC.
    expect(autoCloseAt(new Date("2026-11-30T08:00:00Z"), "Africa/Conakry").toISOString()).toBe("2026-11-30T23:55:00.000Z");
    expect(autoCloseAt(new Date("2026-11-30T08:00:00Z"), "Europe/Paris").toISOString()).toBe("2026-11-30T22:55:00.000Z");
    expect(isCashDayOver(new Date("2026-11-30T23:54:00Z"), "Africa/Conakry")).toBe(false);
    expect(isCashDayOver(new Date("2026-11-30T23:55:00Z"), "Africa/Conakry")).toBe(true);
    expect(isCashDayOver(new Date("2026-12-01T00:00:00Z"), "Africa/Conakry")).toBe(false);
  });

  it("session de la veille : clôturée « à compter », la caisse est libérée, le caissier rouvre le matin", async () => {
    const c = await cashier();
    const session = (await openSession(c, registerId, 50000)).body;
    const cart = await cartWith(c, [["Coca-Cola 33 cl", 1]]);
    await call(c).post(`/api/v1/carts/${cart.id}/checkout`).send({ expectedTotal: 6000, payments: [{ paymentMethodId: methods["Espèces"], amount: 6000 }] });
    const cutoff = await backdate(session.id);

    // Avant le passage de la tâche : plus aucune vente sur la session expirée.
    const cart2 = await cartWith(c, [["Coca-Cola 33 cl", 1]]);
    expect((await call(c).post(`/api/v1/carts/${cart2.id}/checkout`).send({ expectedTotal: 6000, payments: [] })).body.error.code).toBe("NO_CASH_SESSION");

    expect(await autoCloseExpiredSessions()).toBe(1);
    expect(await autoCloseExpiredSessions()).toBe(0);
    const closed = (await call(admin).get(`/api/v1/cash/sessions/${session.id}`)).body;
    expect(closed).toMatchObject({ status: "CLOSED", autoClosed: true, needsCount: true, closedBy: null, differenceTotal: null, salesCount: 1 });
    expect(closed.closedAt).toBe(cutoff.toISOString());
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "cash.auto_close" } });
    expect(audit.userId).toBeNull();

    // Le matin : message, puis nouvelle session sur la même caisse.
    const current = (await call(c).get("/api/v1/cash/sessions/current")).body;
    expect(current).toMatchObject({ session: null, lastAutoClosed: { id: session.id, cashRegister: "Caisse 1" } });
    expect((await openSession(c)).status).toBe(201);
    expect((await call(c).get("/api/v1/cash/sessions/current")).body.lastAutoClosed).toBeNull();
  });

  it("rattrapage sans la tâche : la caisse restée ouverte est clôturée à la première consultation", async () => {
    const c = await cashier();
    const session = (await openSession(c)).body;
    await backdate(session.id);
    expect((await call(c).get("/api/v1/cash/sessions/current")).body.session).toBeNull();
    expect((await prisma.cashSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe("CLOSED");

    // Un autre caissier peut aussi ouvrir directement la caisse laissée ouverte la veille.
    const other = (await openSession(c)).body;
    await backdate(other.id);
    const c2 = await cashier("caissier2");
    expect((await openSession(c2)).status).toBe(201);
  });

  it("comptage par l'administrateur : écart justifié, puis validation", async () => {
    const c = await cashier();
    const session = (await openSession(c, registerId, 50000)).body;
    await backdate(session.id);
    await autoCloseExpiredSessions();

    // Validation directe refusée : il faut d'abord compter.
    const chef = admin;
    expect((await call(chef).post(`/api/v1/cash/sessions/${session.id}/validate`).send({})).body.error.code).toBe("COUNT_REQUIRED");
    // Ni le caissier ni un autre employé ne comptent.
    expect((await call(c).post(`/api/v1/cash/sessions/${session.id}/count`).send({ counts: [] })).status).toBe(403);
    const other = await cashier("chef");
    expect((await call(other).post(`/api/v1/cash/sessions/${session.id}/count`).send({ counts: [] })).status).toBe(403);

    const live = (await call(chef).get(`/api/v1/cash/sessions/${session.id}`)).body;
    const counts = live.methods.map((m: { paymentMethodId: string; name: string; expected: number }) => ({
      paymentMethodId: m.paymentMethodId,
      declaredAmount: m.name === "Espèces" ? 45000 : m.expected,
    }));
    expect((await call(chef).post(`/api/v1/cash/sessions/${session.id}/count`).send({ counts })).body.error.code).toBe("NOTE_REQUIRED");
    const counted = await call(chef).post(`/api/v1/cash/sessions/${session.id}/count`).send({ counts, note: "5 000 manquants, caissier prévenu" });
    expect(counted.body).toMatchObject({ status: "VALIDATED", needsCount: false, differenceTotal: -5000 });
    expect((await call(chef).post(`/api/v1/cash/sessions/${session.id}/count`).send({ counts })).body.error.code).toBe("COUNT_NOT_EXPECTED");
  });

  it("caisses attribuées : l'employé n'ouvre que les siennes ; l'administrateur les attribue et les ouvre toutes", async () => {
    const c = await cashier();
    const me = await prisma.user.findUniqueOrThrow({ where: { username: "caissier" } });
    // Attribution par l'administrateur seulement : Caisse 2 retirée au caissier.
    expect((await call(c).put(`/api/v1/cash-registers/${register2Id}/users`).send({ userIds: [me.id] })).status).toBe(403);
    const assigned = await call(admin).put(`/api/v1/cash-registers/${register2Id}/users`).send({ userIds: [] });
    expect(assigned.body.users).toEqual([]);
    expect(await prisma.auditLog.count({ where: { action: "cash_register.users", entityId: register2Id } })).toBe(1);

    // Le caissier ne voit plus que Caisse 1 et ne peut pas ouvrir Caisse 2.
    expect((await call(c).get("/api/v1/cash/registers")).body.map((r: { id: string }) => r.id)).toEqual([registerId]);
    const refused = await openSession(c, register2Id);
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("REGISTER_NOT_ASSIGNED");

    // L'administrateur voit et ouvre toutes les caisses, même sans attribution.
    expect((await call(admin).get("/api/v1/cash/registers")).body).toHaveLength(2);
    expect((await openSession(admin, register2Id, 0)).status).toBe(201);

    // Réattribution : liste des employés proposés (sans l'administrateur), puis ouverture possible.
    const candidates = (await call(admin).get("/api/v1/cash-registers/assignable-users")).body;
    expect(candidates.map((u: { username: string }) => u.username)).toEqual(["caissier"]);
    const back = await call(admin).put(`/api/v1/cash-registers/${registerId}/users`).send({ userIds: [me.id, me.id] });
    expect(back.body.users).toEqual([{ id: me.id, fullName: "Utilisateur caissier" }]);
    expect((await openSession(c, registerId)).status).toBe(201);
  });

  it("chacun ne voit que sa caisse ; l'administrateur voit celles de tous les employés", async () => {
    const c = await cashier();
    const session = (await openSession(c)).body;
    // Même avec « Consulter les caisses » sur toutes les données, un employé ne voit pas la caisse d'un autre.
    await createUser({ username: "chef", permissions: ["cash.view", "cash.open_close"] });
    await prisma.rolePermission.updateMany({ where: { permission: "cash.view" }, data: { scope: "ALL" } });
    const chef = await bearerFor(app, "chef", "Utilisateur2026");
    const own = (await openSession(chef, register2Id, 0)).body;

    const chefList = (await call(chef).get("/api/v1/cash/sessions")).body;
    expect(chefList.items.map((s: { id: string }) => s.id)).toEqual([own.id]);
    expect((await call(chef).get(`/api/v1/cash/sessions/${session.id}`)).status).toBe(404);
    expect((await call(c).get(`/api/v1/cash/sessions/${own.id}`)).status).toBe(404);
    const counts = session.methods.map((m: { paymentMethodId: string }) => ({ paymentMethodId: m.paymentMethodId, declaredAmount: 0 }));
    expect((await call(chef).post(`/api/v1/cash/sessions/${session.id}/close`).send({ counts })).status).toBe(403);

    const adminList = (await call(admin).get("/api/v1/cash/sessions")).body;
    expect(adminList.items.map((s: { id: string }) => s.id).sort()).toEqual([session.id, own.id].sort());
    expect((await call(admin).get(`/api/v1/cash/sessions/${session.id}`)).status).toBe(200);
  });
});

describe("Panier", () => {
  it("enregistré sur le serveur : ajout, scan répété, prix repris de la fiche, paniers en attente", async () => {
    const c = await cashier();
    let cart = await cartWith(c, [["Coca-Cola 33 cl", 1], ["Coca-Cola 33 cl", 1], ["Riz parfumé", 2.5]]);
    expect(cart.lines.map((l: { product: { name: string }; quantity: number }) => [l.product.name, l.quantity])).toEqual([
      ["Coca-Cola 33 cl", 2],
      ["Riz parfumé", 2.5],
    ]);
    expect(cart.totals).toMatchObject({ subtotal: 42000, total: 42000, linesCount: 2 });

    const decimal = await call(c).post(`/api/v1/carts/${cart.id}/items`).send({ productId: products["Coca-Cola 33 cl"], quantity: 0.5 });
    expect(decimal.body.error.message).toContain("pce entiers");

    // Nouveau prix sur la fiche : repris dans le panier.
    await call(admin).patch(`/api/v1/products/${products["Coca-Cola 33 cl"]}`).send({ salePrice: 6500 });
    cart = (await call(c).get(`/api/v1/carts/${cart.id}`)).body;
    expect(cart.totals.total).toBe(43000);

    // Servir un autre client : le panier passe en attente, puis est repris.
    const other = (await call(c).post("/api/v1/carts")).body;
    expect((await call(c).get(`/api/v1/carts/${cart.id}`)).body.status).toBe("ON_HOLD");
    const list = (await call(c).get("/api/v1/carts")).body;
    expect(list.map((x: { status: string; total: number }) => [x.status, x.total])).toEqual([
      ["OPEN", 0],
      ["ON_HOLD", 43000],
    ]);
    await call(c).patch(`/api/v1/carts/${cart.id}`).send({ status: "OPEN" });
    expect((await call(c).get("/api/v1/carts/current")).body.id).toBe(cart.id);
    // Le panier vide qui était en cours n'est pas gardé en attente : il est supprimé.
    expect((await call(c).get(`/api/v1/carts/${other.id}`)).status).toBe(404);
    expect((await call(c).get("/api/v1/carts")).body).toHaveLength(1);

    // Un panier appartient à son vendeur.
    expect((await call(admin).get(`/api/v1/carts/${cart.id}`)).status).toBe(404);

    // Abandon : conservé et tracé.
    await call(c).post(`/api/v1/carts/${cart.id}/abandon`);
    expect((await prisma.cart.findUniqueOrThrow({ where: { id: cart.id } })).status).toBe("ABANDONED");
    expect(await prisma.auditLog.count({ where: { action: "sale.cart_abandon" } })).toBe(1);
  });

  it("ouverture simultanée de la caisse (2 onglets) : un seul panier en cours", async () => {
    const c = await cashier();
    const results = await Promise.all(Array.from({ length: 5 }, () => call(c).get("/api/v1/carts/current")));
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(await prisma.cart.count({ where: { status: "OPEN" } })).toBe(1);
    await expect(prisma.cart.create({ data: { companyId: results[0]!.body.id ? (await prisma.company.findFirstOrThrow()).id : "", branchId: (await prisma.branch.findFirstOrThrow()).id, userId: (await prisma.user.findFirstOrThrow({ where: { username: "caissier" } })).id } })).rejects.toThrow();
  });

  it("prix modifié à la main : réservé au droit dédié, puis indépendant de la fiche", async () => {
    const c = await cashier();
    const cart = await cartWith(c, [["Riz parfumé", 1]]);
    const line = cart.lines[0].id;
    const forbidden = await call(c).patch(`/api/v1/carts/${cart.id}/items/${line}`).send({ unitPrice: 11000 });
    expect(forbidden.body.error.code).toBe("PRICE_OVERRIDE_FORBIDDEN");

    const boss = await cashier("gerant", ["sales.price_override"]);
    const bossCart = await cartWith(boss, [["Riz parfumé", 1]]);
    const changed = await call(boss).patch(`/api/v1/carts/${bossCart.id}/items/${bossCart.lines[0].id}`).send({ unitPrice: 11000 });
    expect(changed.body.lines[0]).toMatchObject({ unitPrice: 11000, priceOverridden: true });
    await call(admin).patch(`/api/v1/products/${products["Riz parfumé"]}`).send({ salePrice: 13000 });
    expect((await call(boss).get(`/api/v1/carts/${bossCart.id}`)).body.totals.total).toBe(11000);
  });

  it("recherche caisse : code-barres ou référence exacte en premier, stock affiché", async () => {
    await call(admin).patch(`/api/v1/products/${products["Savon"]}`).send({ barcode: "6191234567890" });
    const c = await cashier();
    const res = await call(c).get("/api/v1/pos/products?q=6191234567890");
    expect(res.body[0]).toMatchObject({ name: "Savon", exact: true, stock: 1 });
    expect((await call(c).get("/api/v1/pos/products?q=co")).body.map((p: { name: string }) => p.name)).toContain("Coca-Cola 33 cl");
  });
});

describe("Validation de la vente", () => {
  it("vente au comptant : facture numérotée, stock et coût figés, monnaie rendue, double clic sans doublon", async () => {
    const c = await cashier();
    await openSession(c);
    const cart = await cartWith(c, [["Coca-Cola 33 cl", 3], ["Riz parfumé", 1.5]]);
    expect(cart.totals.total).toBe(36000);

    const body = { expectedTotal: 36000, payments: [{ paymentMethodId: methods["Espèces"], amount: 36000, tendered: 40000 }] };
    const [first, second] = await Promise.all([call(c).post(`/api/v1/carts/${cart.id}/checkout`).send(body), call(c).post(`/api/v1/carts/${cart.id}/checkout`).send(body)]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.id).toBe(first.body.id);
    expect(await prisma.sale.count()).toBe(1);

    const sale = first.body;
    expect(sale).toMatchObject({ number: `FAC-${YEAR}-000001`, total: 36000, paidAmount: 36000, due: 0, change: 4000, paymentStatus: "PAID", cashRegister: "Caisse 1" });
    expect(sale.items.map((i: { description: string; quantity: number; lineTotal: number }) => [i.description, i.quantity, i.lineTotal])).toEqual([
      ["Coca-Cola 33 cl", 3, 18000],
      ["Riz parfumé", 1.5, 18000],
    ]);
    expect(sale.payments[0]).toMatchObject({ method: "Espèces", amount: 36000, tendered: 40000, change: 4000 });
    expect(sale.items[0].unitCost).toBeUndefined(); // coûts cachés sans accès aux rapports
    expect(await stockOf("Coca-Cola 33 cl")).toBe(45);
    expect(await stockOf("Riz parfumé")).toBe(48.5);

    const movement = await prisma.stockMovement.findFirstOrThrow({ where: { type: "SALE", productId: products["Riz parfumé"] } });
    expect(movement).toMatchObject({ sourceType: "sale", sourceId: sale.id, reason: `Vente FAC-${YEAR}-000001` });
    expect(Number(movement.unitCost)).toBe(9000);
    const adminView = (await call(admin).get(`/api/v1/sales/${sale.id}`)).body;
    expect(adminView).toMatchObject({ costTotal: 27000, margin: 9000 });

    expect((await prisma.cart.findUniqueOrThrow({ where: { id: cart.id } })).status).toBe("CONVERTED");
    expect(await prisma.auditLog.count({ where: { action: "sale.create" } })).toBe(1);
    // Nouveau panier vide pour le client suivant.
    expect((await call(c).get("/api/v1/carts/current")).body).toMatchObject({ lines: [], status: "OPEN" });
  });

  it("paiements multiples : référence obligatoire, pas de trop-perçu, total vérifié", async () => {
    const c = await cashier();
    await openSession(c);
    const cart = await cartWith(c, [["Riz parfumé", 2]]);
    const send = (payments: object[], expectedTotal = 24000) => call(c).post(`/api/v1/carts/${cart.id}/checkout`).send({ expectedTotal, payments });

    expect((await send([{ paymentMethodId: methods["Orange Money"], amount: 24000 }])).body.error.message).toBe("Indiquez la référence de la transaction Orange Money.");
    const over = await send([{ paymentMethodId: methods["Espèces"], amount: 20000 }, { paymentMethodId: methods["Orange Money"], amount: 5000, reference: "OM1" }]);
    expect(over.body.error.code).toBe("OVERPAYMENT");
    const changed = await send([{ paymentMethodId: methods["Espèces"], amount: 24000 }], 25000);
    expect(changed.body.error).toMatchObject({ code: "CART_CHANGED", details: { total: 24000 } });

    const ok = await send([{ paymentMethodId: methods["Espèces"], amount: 14000 }, { paymentMethodId: methods["Orange Money"], amount: 10000, reference: "OM-778899" }]);
    expect(ok.body.payments.map((p: { method: string; amount: number; reference: string | null }) => [p.method, p.amount, p.reference])).toEqual([
      ["Espèces", 14000, null],
      ["Orange Money", 10000, "OM-778899"],
    ]);
  });

  it("vente à crédit : client identifié, droit dédié, plafond respecté, créance au registre", async () => {
    const noCredit = await cashier();
    const withCredit = await cashier("credit", ["sales.credit"]);
    const zero = (await call(admin).post("/api/v1/customers").send({ name: "Sans crédit" })).body;
    const fidele = (await call(admin).post("/api/v1/customers").send({ name: "Client fidèle", creditLimit: 50000, openingBalance: 10000 })).body;
    await openSession(withCredit);
    await openSession(noCredit, register2Id);

    const anon = await cartWith(withCredit, [["Riz parfumé", 1]]);
    const partial = { expectedTotal: 12000, payments: [{ paymentMethodId: methods["Espèces"], amount: 2000 }] };
    expect((await call(withCredit).post(`/api/v1/carts/${anon.id}/checkout`).send(partial)).body.error.message).toBe(
      "Reste à payer 10 000 GNF : une vente à crédit exige un client identifié.",
    );

    await call(withCredit).patch(`/api/v1/carts/${anon.id}`).send({ customerId: zero.id });
    expect((await call(withCredit).post(`/api/v1/carts/${anon.id}/checkout`).send(partial)).body.error.message).toContain("n'a pas de crédit autorisé");

    const cart2 = await cartWith(noCredit, [["Riz parfumé", 1]]);
    await call(noCredit).patch(`/api/v1/carts/${cart2.id}`).send({ customerId: fidele.id });
    expect((await call(noCredit).post(`/api/v1/carts/${cart2.id}/checkout`).send(partial)).body.error.code).toBe("CREDIT_FORBIDDEN");

    await call(withCredit).patch(`/api/v1/carts/${anon.id}`).send({ customerId: fidele.id });
    const sale = (await call(withCredit).post(`/api/v1/carts/${anon.id}/checkout`).send(partial)).body;
    expect(sale).toMatchObject({ paymentStatus: "PARTIAL", paidAmount: 2000, due: 10000, customer: { name: "Client fidèle" } });
    const customer = (await call(admin).get(`/api/v1/customers/${fidele.id}`)).body;
    expect(customer).toMatchObject({ balance: 20000, availableCredit: 30000 });
    const entries = (await call(admin).get(`/api/v1/customers/${fidele.id}/balance-entries`)).body.items;
    expect(entries[0]).toMatchObject({ typeLabel: "Vente à crédit", amount: 10000, balanceAfter: 20000, reason: `Vente ${sale.number}` });

    // Au-delà du crédit disponible (30 000) : refusé.
    const big = await cartWith(withCredit, [["Riz parfumé", 3]]);
    await call(withCredit).patch(`/api/v1/carts/${big.id}`).send({ customerId: fidele.id });
    const tooMuch = await call(withCredit).post(`/api/v1/carts/${big.id}/checkout`).send({ expectedTotal: 36000, payments: [] });
    expect(tooMuch.body.error.message).toBe("Crédit insuffisant pour « Client fidèle » : 30 000 GNF disponible(s), 36 000 GNF demandé(s).");
  });

  it("remise au-delà du plafond : bloquée, puis autorisée sur place par un responsable", async () => {
    await prisma.company.updateMany({ data: { defaultMaxDiscountPct: 5 } });
    const c = await cashier();
    await openSession(c);
    let cart = await cartWith(c, [["Riz parfumé", 2], ["Coca-Cola 33 cl", 1]]);
    cart = (await call(c).patch(`/api/v1/carts/${cart.id}/items/${cart.lines[0].id}`).send({ discount: { type: "percent", value: 10 } })).body;
    cart = (await call(c).patch(`/api/v1/carts/${cart.id}`).send({ discount: { type: "amount", value: 1000 } })).body;
    expect(cart.totals).toMatchObject({ subtotal: 30000, lineDiscounts: 2400, globalDiscount: 1000, total: 26600 });
    expect(cart.discount).toMatchObject({ pct: 11.33, maxPct: 5, needsApproval: true });

    const blocked = await call(c).post(`/api/v1/carts/${cart.id}/checkout`).send({ expectedTotal: 26600, payments: [{ paymentMethodId: methods["Espèces"], amount: 26600 }] });
    expect(blocked.body.error.code).toBe("DISCOUNT_APPROVAL_REQUIRED");

    await createUser({ username: "gerant", password: "Gerant2026x", permissions: ["sales.discount_override"] });
    const wrong = await call(c).post(`/api/v1/carts/${cart.id}/discount-approval`).send({ login: "gerant", password: "mauvais" });
    expect(wrong.body.error.message).toBe("Identifiant ou mot de passe du responsable incorrect.");
    const notAllowed = await call(c).post(`/api/v1/carts/${cart.id}/discount-approval`).send({ login: "caissier", password: "Utilisateur2026" });
    expect(notAllowed.status).toBe(403);
    expect(await prisma.auditLog.count({ where: { action: "sale.discount_refused" } })).toBe(2);

    const approved = await call(c).post(`/api/v1/carts/${cart.id}/discount-approval`).send({ login: "gerant", password: "Gerant2026x" });
    expect(approved.body.discount).toMatchObject({ needsApproval: false, approvedBy: "Utilisateur gerant", approvedPct: 11.33 });

    // Remise augmentée après l'autorisation : il faut une nouvelle autorisation.
    const more = (await call(c).patch(`/api/v1/carts/${cart.id}`).send({ discount: { type: "amount", value: 3000 } })).body;
    expect(more.discount.needsApproval).toBe(true);
    await call(c).patch(`/api/v1/carts/${cart.id}`).send({ discount: { type: "amount", value: 1000 } });

    const sale = (await call(c).post(`/api/v1/carts/${cart.id}/checkout`).send({ expectedTotal: 26600, payments: [{ paymentMethodId: methods["Espèces"], amount: 26600 }] })).body;
    expect(sale).toMatchObject({ total: 26600, discountTotal: 3400, discountApprovedBy: "Utilisateur gerant" });
    expect(sale.items.reduce((s: number, i: { lineTotal: number }) => s + i.lineTotal, 0)).toBe(26600);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "sale.discount_approval" } });
    expect(audit.after).toMatchObject({ remisePct: 11.33, plafondPct: 5 });
  });

  it("stock insuffisant à la validation : rien n'est enregistré, aucun numéro perdu ; dernière unité vendue une seule fois", async () => {
    const c1 = await cashier("c1");
    const c2 = await cashier("c2");
    await openSession(c1);
    await openSession(c2, register2Id);
    const cart1 = await cartWith(c1, [["Savon", 1]]);
    const cart2 = await cartWith(c2, [["Savon", 1]]);
    const pay = { expectedTotal: 2500, payments: [{ paymentMethodId: methods["Espèces"], amount: 2500 }] };
    const results = await Promise.all([call(c1).post(`/api/v1/carts/${cart1.id}/checkout`).send(pay), call(c2).post(`/api/v1/carts/${cart2.id}/checkout`).send(pay)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const failed = results.find((r) => r.status === 409)!;
    expect(failed.body.error.message).toContain("Stock insuffisant pour « Savon »");
    expect(await prisma.sale.count()).toBe(1);
    expect(await prisma.payment.count()).toBe(1);
    expect(await stockOf("Savon")).toBe(0);

    // Le panier refusé reste ouvert, et le numéro suivant n'a pas été consommé.
    const loserCart = results[0]!.status === 409 ? cart1 : cart2;
    const loser = results[0]!.status === 409 ? c1 : c2;
    expect((await prisma.cart.findUniqueOrThrow({ where: { id: loserCart.id } })).status).toBe("OPEN");
    await call(loser).delete(`/api/v1/carts/${loserCart.id}/items`);
    const next = await cartWith(loser, [["Coca-Cola 33 cl", 1]]);
    const sale = (await call(loser).post(`/api/v1/carts/${next.id}/checkout`).send({ expectedTotal: 6000, payments: [{ paymentMethodId: methods["Espèces"], amount: 6000 }] })).body;
    expect(sale.number).toBe(`FAC-${YEAR}-000002`);
    expect(results.find((r) => r.status === 201)!.body.number).toBe(`FAC-${YEAR}-000001`);
  });

  it("TVA activée : prix TTC, TVA extraite ; historique filtré et limité à ses ventes", async () => {
    await prisma.company.updateMany({ data: { vatEnabled: true, vatRate: 18 } });
    const c = await cashier();
    await openSession(c);
    const cart = await cartWith(c, [["Riz parfumé", 1]]);
    expect(cart.totals).toMatchObject({ total: 12000, vatTotal: 1831, vatRate: 18 });
    await call(c).post(`/api/v1/carts/${cart.id}/checkout`).send({ expectedTotal: 12000, payments: [{ paymentMethodId: methods["Espèces"], amount: 12000 }] });

    // Vente de l'administrateur.
    await openSession(admin, register2Id);
    const adminCart = await cartWith(admin, [["Coca-Cola 33 cl", 1]]);
    await call(admin).post(`/api/v1/carts/${adminCart.id}/checkout`).send({ expectedTotal: 6000, payments: [] }).then(() => undefined);
    const adminCart2 = (await call(admin).get("/api/v1/carts/current")).body;
    expect(adminCart2.id).toBe(adminCart.id); // refusée (crédit sans client) : panier conservé
    await call(admin).post(`/api/v1/carts/${adminCart.id}/checkout`).send({ expectedTotal: 6000, payments: [{ paymentMethodId: methods["Espèces"], amount: 6000 }] });

    const all = (await call(admin).get("/api/v1/sales")).body;
    expect(all.total).toBe(2);
    expect(all.summary).toEqual({ total: 18000, paid: 18000, due: 0 });

    // Périmètre « ses propres ventes » pour le caissier.
    await prisma.rolePermission.updateMany({ where: { permission: "sales.view", role: { name: "Rôle caissier" } }, data: { scope: "OWN" } });
    await prisma.user.updateMany({ where: { username: "caissier" }, data: { permissionsVersion: { increment: 1 } } });
    const own = (await call(c).get("/api/v1/sales")).body;
    expect(own.items.map((s: { total: number }) => s.total)).toEqual([12000]);
    expect((await call(c).get(`/api/v1/sales?q=FAC-${YEAR}-000002`)).body.total).toBe(0);
  });
});
