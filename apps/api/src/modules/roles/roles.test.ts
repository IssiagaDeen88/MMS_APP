import { PERMISSION_CODES } from "@micka/shared";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

const app = createApp();
let admin: string;
let systemRoleId: string;

beforeEach(async () => {
  await resetDatabase();
  await seedAdmin();
  systemRoleId = (await prisma.role.findFirstOrThrow({ where: { isSystem: true } })).id;
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function createRole(auth: string, body: Record<string, unknown>) {
  return request(app).post("/api/v1/roles").set("Authorization", auth).send(body);
}

describe("Lecture", () => {
  it("liste : le rôle système compte toutes les permissions", async () => {
    const res = await request(app).get("/api/v1/roles").set("Authorization", admin);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      expect.objectContaining({ name: "Administrateur général", isSystem: true, usersCount: 1, permissionsCount: PERMISSION_CODES.length }),
    ]);
  });

  it("modèles du cahier des charges (section 3.1)", async () => {
    const res = await request(app).get("/api/v1/roles/templates").set("Authorization", admin);
    expect(res.body.map((t: { name: string }) => t.name)).toEqual([
      "Directeur",
      "Responsable commercial",
      "Gestionnaire de stock",
      "Caissier",
      "Employé multiservice",
    ]);
    // Les modèles ne sont pas créés en base (décision 0002).
    expect(await prisma.role.count()).toBe(1);
  });
});

describe("Création et modification", () => {
  it("crée un rôle avec ses périmètres ; refuse un nom déjà pris (sans tenir compte des majuscules)", async () => {
    const res = await createRole(admin, {
      name: "Caissier",
      description: "Encaissements",
      permissions: [{ code: "cash.view", scope: "own" }, { code: "sales.create" }],
    });
    expect(res.status).toBe(201);
    expect(res.body.permissions).toEqual([
      { code: "cash.view", scope: "own" },
      { code: "sales.create", scope: "all" },
    ]);
    expect(await prisma.auditLog.count({ where: { action: "role.create" } })).toBe(1);

    const dup = await createRole(admin, { name: "CAISSIER", permissions: [] });
    expect(dup.status).toBe(409);
  });

  it("refuse une permission inconnue ou en double", async () => {
    const res = await createRole(admin, {
      name: "Bizarre",
      permissions: [{ code: "sales.view" }, { code: "sales.view" }, { code: "inventer.tout" }],
    });
    expect(res.status).toBe(400);
    const messages = res.body.error.details.map((d: { message: string }) => d.message).join(" ");
    expect(messages).toContain("Permission inconnue.");
    expect(messages).toContain("Permission en double");
  });

  it("modifier les permissions d'un rôle s'applique tout de suite à ses utilisateurs", async () => {
    const role = await createRole(admin, { name: "Lecteur", permissions: [{ code: "sales.view" }] });
    const user = await createUser({ username: "lecteur", password: "Lecteur2026x", permissions: [] });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.body.id } });
    const token = await bearerFor(app, "lecteur", "Lecteur2026x");
    expect((await request(app).get("/api/v1/roles").set("Authorization", token)).status).toBe(403);

    const res = await request(app)
      .put(`/api/v1/roles/${role.body.id}/permissions`)
      .set("Authorization", admin)
      .send({ permissions: [{ code: "sales.view" }, { code: "roles.view" }] });
    expect(res.status).toBe(200);
    expect((await request(app).get("/api/v1/roles").set("Authorization", token)).status).toBe(200);

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "role.permissions_changed" } });
    expect(audit.before).toEqual({ permissions: ["sales.view:all"] });
    expect(audit.after).toEqual({ permissions: ["roles.view:all", "sales.view:all"] });
  });

  it("désactiver un rôle retire ses permissions à ses utilisateurs", async () => {
    const role = await createRole(admin, { name: "Gestion", permissions: [{ code: "roles.view" }] });
    const user = await createUser({ username: "gestion", password: "Gestion2026x", permissions: [] });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.body.id } });
    const token = await bearerFor(app, "gestion", "Gestion2026x");
    expect((await request(app).get("/api/v1/roles").set("Authorization", token)).status).toBe(200);

    await request(app).patch(`/api/v1/roles/${role.body.id}`).set("Authorization", admin).send({ isActive: false });
    expect((await request(app).get("/api/v1/roles").set("Authorization", token)).status).toBe(403);
  });
});

describe("Périmètre des données (section 3.4)", () => {
  it("deux rôles pour la même permission : le périmètre le plus large l'emporte", async () => {
    const own = await createRole(admin, { name: "Ventes (siennes)", permissions: [{ code: "sales.view", scope: "own" }] });
    const all = await createRole(admin, { name: "Ventes (toutes)", permissions: [{ code: "sales.view", scope: "all" }] });
    const user = await createUser({ username: "cumul", password: "Cumul2026xx", permissions: [] });
    await prisma.userRole.createMany({
      data: [
        { userId: user.id, roleId: own.body.id },
        { userId: user.id, roleId: all.body.id },
      ],
    });
    const token = await bearerFor(app, "cumul", "Cumul2026xx");
    const me = await request(app).get("/api/v1/auth/me").set("Authorization", token);
    expect(me.body.scopes["sales.view"]).toBe("all");
  });
});

describe("Rôle système protégé", () => {
  it("ne peut être ni renommé, ni désactivé, ni restreint, ni supprimé", async () => {
    const rename = await request(app).patch(`/api/v1/roles/${systemRoleId}`).set("Authorization", admin).send({ name: "Chef" });
    const disable = await request(app).patch(`/api/v1/roles/${systemRoleId}`).set("Authorization", admin).send({ isActive: false });
    const restrict = await request(app)
      .put(`/api/v1/roles/${systemRoleId}/permissions`)
      .set("Authorization", admin)
      .send({ permissions: [] });
    const remove = await request(app).delete(`/api/v1/roles/${systemRoleId}`).set("Authorization", admin);
    for (const res of [rename, disable, restrict, remove]) {
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("SYSTEM_ROLE_PROTECTED");
    }

    // La description reste modifiable.
    const descriptionUpdate = await request(app)
      .patch(`/api/v1/roles/${systemRoleId}`)
      .set("Authorization", admin)
      .send({ description: "Direction générale" });
    expect(descriptionUpdate.status).toBe(200);
  });
});

describe("Suppression", () => {
  it("refusée si le rôle est attribué ; acceptée sinon, avec trace dans l'audit", async () => {
    const role = await createRole(admin, { name: "Temporaire", permissions: [{ code: "sales.view" }] });
    const user = await createUser({ username: "temp", permissions: [] });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.body.id } });

    const inUse = await request(app).delete(`/api/v1/roles/${role.body.id}`).set("Authorization", admin);
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.code).toBe("ROLE_IN_USE");

    await prisma.userRole.deleteMany({ where: { roleId: role.body.id } });
    expect((await request(app).delete(`/api/v1/roles/${role.body.id}`).set("Authorization", admin)).status).toBe(204);
    expect(await prisma.auditLog.count({ where: { action: "role.delete" } })).toBe(1);
  });
});

describe("Pas de prise de pouvoir", () => {
  it("un gestionnaire ne peut créer ni élargir un rôle au-delà de ses propres permissions", async () => {
    const mgr = await createRole(admin, {
      name: "Gestionnaire",
      permissions: [
        { code: "roles.view" },
        { code: "roles.manage" },
        { code: "sales.view", scope: "own" },
      ],
    });
    const user = await createUser({ username: "gest", password: "Gestion2026x", permissions: [] });
    await prisma.userRole.create({ data: { userId: user.id, roleId: mgr.body.id } });
    const token = await bearerFor(app, "gest", "Gestion2026x");

    const tooMuch = await createRole(token, { name: "Finance", permissions: [{ code: "finance.transfer" }] });
    expect(tooMuch.status).toBe(403);
    expect(tooMuch.body.error.code).toBe("PRIVILEGE_ESCALATION");

    const widerScope = await createRole(token, { name: "Ventes", permissions: [{ code: "sales.view", scope: "all" }] });
    expect(widerScope.status).toBe(403);

    const ok = await createRole(token, { name: "Ventes perso", permissions: [{ code: "sales.view", scope: "own" }] });
    expect(ok.status).toBe(201);
  });
});
