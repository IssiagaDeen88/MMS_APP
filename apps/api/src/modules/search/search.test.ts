import { formatGnf } from "@micka/shared";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Recherche globale : catégories, numéros de documents, téléphone, droits et périmètre « ses propres données ». */

const app = createApp();
let admin: string;
let registerId: string;
let methods: Record<string, string>;
let productId: string;
let customerId: string;
const YEAR = new Date().getUTCFullYear();

const call = (token: string) => ({
  get: (p: string) => request(app).get(p).set("Authorization", token),
  post: (p: string) => request(app).post(p).set("Authorization", token),
  patch: (p: string) => request(app).patch(p).set("Authorization", token),
});
const search = async (token: string, q: string) => {
  const res = await call(token).get(`/api/v1/search?q=${encodeURIComponent(q)}`);
  expect(res.status).toBe(200);
  return res.body.groups as { key: string; label: string; exact: boolean; items: { title: string; subtitle: string | null; link: string }[] }[];
};
async function sell(token: string, customer?: string) {
  let cart = (await call(token).post(`/api/v1/carts/${(await call(token).get("/api/v1/carts/current")).body.id}/items`).send({ productId, quantity: 1 })).body;
  if (customer) cart = (await call(token).patch(`/api/v1/carts/${cart.id}`).send({ customerId: customer })).body;
  const res = await call(token).post(`/api/v1/carts/${cart.id}/checkout`).send({ expectedTotal: cart.totals.total, payments: [{ paymentMethodId: methods["Espèces"], amount: cart.totals.total }] });
  expect(res.status).toBe(201);
  return res.body;
}

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  const branch = await prisma.branch.findFirstOrThrow();
  registerId = (await prisma.cashRegister.create({ data: { branchId: branch.id, name: "Caisse 1" } })).id;
  methods = Object.fromEntries((await prisma.paymentMethod.findMany({ where: { companyId: user.companyId } })).map((m) => [m.name, m.id]));
  productId = (await call(admin).post("/api/v1/products").send({ name: "Coca-Cola 33 cl", salePrice: 6000, purchasePrice: 4500, barcode: "6111234567890", initialStock: { quantity: 50, unitCost: 4500 } })).body.id;
  customerId = (await call(admin).post("/api/v1/customers").send({ name: "Mamadou Bah", phone: "622 12 34 56" })).body.id;
  await call(admin).post("/api/v1/suppliers").send({ name: "Grossiste Madina" });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Recherche globale", () => {
  it("produits (nom, code-barres), clients (nom, téléphone), fournisseurs ; liens vers les fiches", async () => {
    const coca = await search(admin, "coca");
    expect(coca).toEqual([{ key: "products", label: "Produits", exact: false, items: [{ id: productId, title: "Coca-Cola 33 cl", subtitle: `ART-000001 · ${formatGnf(6000)}`, link: `/produits/${productId}` }] }]);
    expect((await search(admin, "6111234567890"))[0]).toMatchObject({ key: "products", exact: true });
    expect((await search(admin, "12 34"))[0]!.items[0]).toMatchObject({ title: "Mamadou Bah", link: `/clients/${customerId}` });
    expect((await search(admin, "madina")).map((g) => g.key)).toEqual(["suppliers"]);
    expect(await search(admin, "introuvable")).toEqual([]);
    expect((await call(admin).get("/api/v1/search?q=a")).status).toBe(400);
  });

  it("numéro de document : complet ou seulement la fin ; le document exact passe en premier", async () => {
    await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId });
    const first = await sell(admin, customerId);
    await sell(admin);
    expect(first.number).toBe(`FAC-${YEAR}-000001`);

    const byEnd = await search(admin, "1");
    expect(byEnd[0]).toMatchObject({ key: "sales", exact: true });
    expect(byEnd[0]!.items[0]).toMatchObject({ title: `Vente FAC-${YEAR}-000001`, link: `/ventes/${first.id}` });
    expect((await search(admin, `fac-${YEAR}-000002`))[0]!.items[0]!.title).toBe(`Vente FAC-${YEAR}-000002`);

    // Nom du client : la fiche et ses ventes.
    const bah = await search(admin, "Bah");
    expect(bah.map((g) => g.key)).toEqual(["customers", "sales"]);
    expect(bah[1]!.items[0]!.subtitle).toContain("Mamadou Bah");
  });

  it("droits : seulement les catégories autorisées ; « ses propres ventes » pour un vendeur limité", async () => {
    await createUser({ username: "vendeur", permissions: ["sales.create", "cash.open_close", "cash.collect", "cash.view"] });
    await prisma.rolePermission.create({ data: { roleId: (await prisma.role.findFirstOrThrow({ where: { name: "Rôle vendeur" } })).id, permission: "sales.view", scope: "OWN" } });
    const vendeur = await bearerFor(app, "vendeur", "Utilisateur2026");
    await call(vendeur).post("/api/v1/cash/sessions").send({ cashRegisterId: registerId });
    const mine = await sell(vendeur);
    await prisma.cashRegister.create({ data: { branchId: (await prisma.branch.findFirstOrThrow()).id, name: "Caisse 2" } });
    const caisse2 = await prisma.cashRegister.findFirstOrThrow({ where: { name: "Caisse 2" } });
    await call(admin).post("/api/v1/cash/sessions").send({ cashRegisterId: caisse2.id });
    await sell(admin, customerId);

    // Le vendeur ne voit ni les produits, ni les clients, ni la vente de l'administrateur.
    const groups = await search(vendeur, "FAC");
    expect(groups.map((g) => g.key)).toEqual(["sales"]);
    expect(groups[0]!.items.map((i) => i.title)).toEqual([`Vente ${mine.number}`]);
    expect(await search(vendeur, "coca")).toEqual([]);
    expect(await search(vendeur, "Bah")).toEqual([]);
  });
});
