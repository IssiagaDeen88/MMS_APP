import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AUDIT_ACTION_LABELS } from "@micka/shared";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Journal d'audit : consultation, filtres, recherche, export tracé, droits ; libellés de toutes les actions. */

const app = createApp();
let admin: string;
let productId: string;

const call = (token: string) => ({
  get: (p: string) => request(app).get(p).set("Authorization", token),
  delete: (p: string) => request(app).delete(p).set("Authorization", token),
  patch: (p: string) => request(app).patch(p).set("Authorization", token),
});

beforeEach(async () => {
  await resetDatabase();
  await seedAdmin();
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
  productId = (await request(app).post("/api/v1/products").set("Authorization", admin).send({ name: "Clé USB 32 Go", salePrice: 80000, purchasePrice: 55000 })).body.id;
  await request(app).post("/api/v1/customers").set("Authorization", admin).send({ name: "Mamadou Bah" });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Journal d'audit", () => {
  it("liste : plus récent d'abord, libellé, module, élément et repère lisibles", async () => {
    const res = await call(admin).get("/api/v1/audit");
    expect(res.status).toBe(200);
    expect(res.body.items[0]).toMatchObject({
      action: "customer.create",
      actionLabel: "Client créé",
      module: "clients",
      entityLabel: "Client",
      subject: "Mamadou Bah",
      user: { fullName: "Admin Test" },
    });
    expect(res.body.items[1]).toMatchObject({ action: "product.create", module: "produits", entityLabel: "Produit", subject: "Clé USB 32 Go", after: expect.objectContaining({ salePrice: 80000 }) });
    expect(res.body.items.some((i: { action: string }) => i.action === "auth.login")).toBe(true);
    expect(res.body).toMatchObject({ page: 1, pageSize: 20 });
  });

  it("filtres : module, action, utilisateur, période, recherche dans le détail", async () => {
    const actions = async (query: string) => (await call(admin).get(`/api/v1/audit?${query}`)).body.items.map((i: { action: string }) => i.action);
    expect(await actions("module=produits")).toEqual(["product.create"]);
    expect(await actions("action=customer.create")).toEqual(["customer.create"]);
    expect(await actions("q=clé usb")).toEqual(["product.create"]);
    expect(await actions("q=100%")).toEqual([]);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    expect(await actions(`from=${tomorrow}`)).toEqual([]);
    expect((await call(admin).get("/api/v1/audit?from=2026-12-02&to=2026-12-01")).body.error.code).toBe("INVALID_PERIOD");

    const viewer = await createUser({ username: "controleur", permissions: ["audit.view"] });
    const token = await bearerFor(app, "controleur", "Utilisateur2026");
    expect(await actions(`userId=${viewer.id}`)).toEqual(["auth.login"]);

    const filters = (await call(token).get("/api/v1/audit/filters")).body;
    expect(filters.actions).toEqual(expect.arrayContaining([{ action: "product.create", label: "Produit créé", module: "produits", count: 1 }]));
    expect(filters.users.map((u: { fullName: string }) => u.fullName)).toContain("Admin Test");
  });

  it("droits : consultation et export séparés ; aucune modification ni suppression possible ; l'export est tracé", async () => {
    await createUser({ username: "vendeur", permissions: ["sales.view"] });
    const vendeur = await bearerFor(app, "vendeur", "Utilisateur2026");
    expect((await call(vendeur).get("/api/v1/audit")).status).toBe(403);

    await createUser({ username: "controleur", permissions: ["audit.view"] });
    const controleur = await bearerFor(app, "controleur", "Utilisateur2026");
    expect((await call(controleur).get("/api/v1/audit")).status).toBe(200);
    expect((await call(controleur).get("/api/v1/audit/export")).status).toBe(403);

    const id = (await prisma.auditLog.findFirstOrThrow()).id;
    expect((await call(admin).delete(`/api/v1/audit/${id}`)).status).toBe(404);
    expect((await call(admin).patch(`/api/v1/audit/${id}`).send({ action: "x" })).status).toBe(404);

    const csv = await call(admin).get("/api/v1/audit/export?module=produits");
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain("Produit créé");
    expect(csv.text).toContain("Clé USB 32 Go");
    expect(csv.text).not.toContain("Client créé");
    const traced = await prisma.auditLog.findFirstOrThrow({ where: { action: "audit.export" } });
    expect(traced.after).toMatchObject({ lignes: 1, filtres: { module: "produits" } });
    expect(productId).toBeTruthy();
  });

  it("chaque action écrite dans le code a un libellé en français", () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) {
          if (name !== "generated" && name !== "test") walk(full);
        } else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) files.push(full);
      }
    };
    walk(root);
    const found = new Set<string>();
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      // action: "x.y", action: cond ? "x.y" : "x.z", audit: "x.y"
      for (const m of text.matchAll(/(?:action|audit):\s*(?:[^,}\n]*\?\s*)?"([a-z_]+\.[a-z_]+)"(?:\s*:\s*"([a-z_]+\.[a-z_]+)")?/g)) {
        found.add(m[1]!);
        if (m[2]) found.add(m[2]);
      }
    }
    for (const kind of ["customer", "supplier"]) found.add(`${kind}.import`);
    expect(found.size).toBeGreaterThan(80);
    expect([...found].filter((a) => !AUDIT_ACTION_LABELS[a]).sort()).toEqual([]);
  });
});
