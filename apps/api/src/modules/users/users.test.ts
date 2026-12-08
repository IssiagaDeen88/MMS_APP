import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

const app = createApp();
let admin: string;
let adminId: string;
let adminRoleId: string;

/** Rôle simple créé directement en base. */
async function makeRole(name: string, permissions: { code: string; scope?: "OWN" | "BRANCH" | "ALL" }[]) {
  const company = await prisma.company.findFirstOrThrow();
  return prisma.role.create({
    data: {
      companyId: company.id,
      name,
      permissions: { create: permissions.map((p) => ({ permission: p.code, scope: p.scope ?? "ALL" })) },
    },
  });
}

async function createViaApi(auth: string, body: Record<string, unknown>) {
  return request(app).post("/api/v1/users").set("Authorization", auth).send(body);
}

beforeEach(async () => {
  await resetDatabase();
  const user = await seedAdmin();
  adminId = user.id;
  adminRoleId = (await prisma.role.findFirstOrThrow({ where: { isSystem: true } })).id;
  admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Création d'un utilisateur", () => {
  it("crée le compte avec un mot de passe provisoire (affiché une fois) et changement obligatoire", async () => {
    const caissier = await makeRole("Caissier", [{ code: "sales.create" }, { code: "cash.view", scope: "OWN" }]);
    const res = await createViaApi(admin, {
      fullName: "Awa Camara",
      username: "Awa.Camara",
      email: "",
      phone: "622 12 34 56",
      roleIds: [caissier.id],
    });

    expect(res.status).toBe(201);
    expect(res.body.temporaryPassword).toMatch(/^[A-Za-z0-9]{14}$/);
    expect(res.body.user).toMatchObject({
      username: "awa.camara",
      email: null,
      phone: "+224622123456",
      status: "ACTIVE",
      mustChangePassword: true,
      roles: [{ name: "Caissier" }],
    });
    expect(res.body.user.effectivePermissions).toEqual([
      { code: "cash.view", scope: "own" },
      { code: "sales.create", scope: "all" },
    ]);
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");

    const login = await request(app)
      .post("/api/v1/auth/login")
      .send({ login: "awa.camara", password: res.body.temporaryPassword, client: "mobile" });
    expect(login.body.mustChangePassword).toBe(true);

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "user.create" } });
    expect(audit.userId).toBe(adminId);
    expect(JSON.stringify(audit.after)).not.toContain(res.body.temporaryPassword);
  });

  it("refuse les doublons, y compris un identifiant égal à l'e-mail d'un autre compte", async () => {
    const role = await makeRole("Vendeur", [{ code: "sales.view" }]);
    const dup = await createViaApi(admin, { fullName: "X", username: "admin", roleIds: [role.id] });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details[0].champ).toBe("username");

    const crossed = await createViaApi(admin, { fullName: "X", username: "admin@test.gn", roleIds: [role.id] });
    expect(crossed.status).toBe(409);
  });

  it("valide les données (messages en français)", async () => {
    const res = await createViaApi(admin, { fullName: "", username: "é", phone: "123", roleIds: [] });
    expect(res.status).toBe(400);
    const messages = res.body.error.details.map((d: { message: string }) => d.message);
    expect(messages).toContain("Le nom complet est obligatoire.");
    expect(messages).toContain("Numéro de téléphone invalide (9 chiffres attendus).");
    expect(messages).toContain("Attribuez au moins un rôle.");
  });

  it("refuse un rôle inconnu ou désactivé", async () => {
    const off = await makeRole("Ancien", [{ code: "sales.view" }]);
    await prisma.role.update({ where: { id: off.id }, data: { isActive: false } });
    const res = await createViaApi(admin, { fullName: "X Y", username: "xyz", roleIds: [off.id] });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("Le rôle « Ancien » est désactivé.");
  });
});

describe("Liste et fiche", () => {
  it("recherche, filtre et masque les comptes archivés par défaut", async () => {
    await createUser({ username: "moussa", permissions: ["sales.view"] });
    const archived = await createUser({ username: "ancien", permissions: [] });
    await prisma.user.update({ where: { id: archived.id }, data: { status: "ARCHIVED" } });

    const all = await request(app).get("/api/v1/users").set("Authorization", admin);
    expect(all.body.total).toBe(2);
    expect(all.body.items.map((u: { username: string }) => u.username)).toEqual(["admin", "moussa"]);

    const search = await request(app).get("/api/v1/users?q=MOUSS").set("Authorization", admin);
    expect(search.body.items).toHaveLength(1);

    const withArchived = await request(app).get("/api/v1/users?includeArchived=true").set("Authorization", admin);
    expect(withArchived.body.total).toBe(3);
  });

  it("fiche : rôles, permissions effectives, sessions ouvertes ; 404 pour un identifiant inconnu", async () => {
    const res = await request(app).get(`/api/v1/users/${adminId}`).set("Authorization", admin);
    expect(res.status).toBe(200);
    expect(res.body.isSystemAdmin).toBe(true);
    expect(res.body.activeSessions).toBe(1);
    expect(res.body.effectivePermissions.length).toBeGreaterThan(50);

    const missing = await request(app)
      .get("/api/v1/users/01900000-0000-7000-8000-000000000000")
      .set("Authorization", admin);
    expect(missing.status).toBe(404);
  });

  it("refuse l'accès sans la permission users.view", async () => {
    await createUser({ username: "vendeur", password: "Vendeur2026x", permissions: ["sales.view"] });
    const vendeur = await bearerFor(app, "vendeur", "Vendeur2026x");
    expect((await request(app).get("/api/v1/users").set("Authorization", vendeur)).status).toBe(403);
  });
});

describe("Modification, rôles et autorisations individuelles", () => {
  it("modifie les informations et n'enregistre dans l'audit que ce qui a changé", async () => {
    const user = await createUser({ username: "fanta", permissions: [] });
    const res = await request(app)
      .patch(`/api/v1/users/${user.id}`)
      .set("Authorization", admin)
      .send({ email: "Fanta@Exemple.GN", fullName: user.fullName });
    expect(res.status).toBe(200);
    expect(res.body.email).toBe("fanta@exemple.gn");

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "user.update" } });
    expect(audit.before).toEqual({ email: null });
    expect(audit.after).toEqual({ email: "fanta@exemple.gn" });
  });

  it("changer les rôles s'applique dès la requête suivante de l'utilisateur", async () => {
    await createUser({ username: "ibrahima", password: "Ibrahima2026", permissions: ["sales.view"] });
    const user = await prisma.user.findUniqueOrThrow({ where: { username: "ibrahima" } });
    const token = await bearerFor(app, "ibrahima", "Ibrahima2026");
    expect((await request(app).get("/api/v1/users").set("Authorization", token)).status).toBe(403);

    const gestion = await makeRole("Gestion des comptes", [{ code: "users.view" }]);
    const res = await request(app)
      .put(`/api/v1/users/${user.id}/roles`)
      .set("Authorization", admin)
      .send({ roleIds: [gestion.id] });
    expect(res.status).toBe(200);

    expect((await request(app).get("/api/v1/users").set("Authorization", token)).status).toBe(200);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "user.roles_changed" } });
    expect(audit.before).toEqual({ roles: ["Rôle ibrahima"] });
    expect(audit.after).toEqual({ roles: ["Gestion des comptes"] });
  });

  it("autorisations individuelles : un retrait l'emporte, un ajout peut préciser le périmètre", async () => {
    const user = await createUser({ username: "kadiatou", permissions: ["sales.view", "sales.create"] });
    const res = await request(app)
      .put(`/api/v1/users/${user.id}/permissions`)
      .set("Authorization", admin)
      .send({
        overrides: [
          { code: "sales.create", granted: false },
          { code: "cash.view", granted: true, scope: "own" },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.effectivePermissions).toEqual([
      { code: "cash.view", scope: "own" },
      { code: "sales.view", scope: "all" },
    ]);
    expect(await prisma.auditLog.count({ where: { action: "user.permissions_changed" } })).toBe(1);
  });
});

describe("Mot de passe et statut du compte", () => {
  it("réinitialisation : nouveau mot de passe provisoire, compte débloqué, sessions fermées", async () => {
    const user = await createUser({ username: "sekou", password: "Sekou2026xx", permissions: [] });
    await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: new Date(Date.now() + 600_000) } });
    await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: null } });
    const token = await bearerFor(app, "sekou", "Sekou2026xx");
    await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: new Date(Date.now() + 600_000) } });

    const res = await request(app).post(`/api/v1/users/${user.id}/reset-password`).set("Authorization", admin);
    expect(res.status).toBe(200);
    expect(res.body.temporaryPassword).toEqual(expect.any(String));

    expect((await request(app).get("/api/v1/auth/me").set("Authorization", token)).status).toBe(401);
    const login = await request(app)
      .post("/api/v1/auth/login")
      .send({ login: "sekou", password: res.body.temporaryPassword, client: "mobile" });
    expect(login.status).toBe(200);
    expect(login.body.mustChangePassword).toBe(true);
  });

  it("désactivation : fin immédiate des sessions et connexion refusée ; réactivation possible", async () => {
    const user = await createUser({ username: "mariama", password: "Mariama2026", permissions: [] });
    const token = await bearerFor(app, "mariama", "Mariama2026");

    const off = await request(app).post(`/api/v1/users/${user.id}/disable`).set("Authorization", admin);
    expect(off.body.status).toBe("DISABLED");
    expect(off.body.activeSessions).toBe(0);
    expect((await request(app).get("/api/v1/auth/me").set("Authorization", token)).status).toBe(401);
    const refused = await request(app).post("/api/v1/auth/login").send({ login: "mariama", password: "Mariama2026" });
    expect(refused.body.error.code).toBe("ACCOUNT_DISABLED");

    await request(app).post(`/api/v1/users/${user.id}/enable`).set("Authorization", admin);
    expect((await request(app).post("/api/v1/auth/login").send({ login: "mariama", password: "Mariama2026" })).status).toBe(200);

    const actions = (await prisma.auditLog.findMany({ where: { entityId: user.id }, select: { action: true } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["user.disabled", "user.enabled"]));
  });

  it("archivage : compte masqué et non modifiable tant qu'il n'est pas réactivé", async () => {
    const user = await createUser({ username: "alpha", permissions: [] });
    await request(app).post(`/api/v1/users/${user.id}/archive`).set("Authorization", admin);
    const res = await request(app).patch(`/api/v1/users/${user.id}`).set("Authorization", admin).send({ fullName: "Alpha B" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("USER_ARCHIVED");
  });

  it("on ne peut ni se désactiver, ni s'archiver, ni se retirer son rôle d'administrateur", async () => {
    expect((await request(app).post(`/api/v1/users/${adminId}/disable`).set("Authorization", admin)).body.error.code).toBe(
      "SELF_ACTION",
    );
    expect((await request(app).post(`/api/v1/users/${adminId}/archive`).set("Authorization", admin)).status).toBe(400);

    const other = await makeRole("Autre", [{ code: "sales.view" }]);
    const res = await request(app)
      .put(`/api/v1/users/${adminId}/roles`)
      .set("Authorization", admin)
      .send({ roleIds: [other.id] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("SELF_ACTION");
    expect((await request(app).post(`/api/v1/users/${adminId}/reset-password`).set("Authorization", admin)).status).toBe(400);
  });
});

describe("Pas de prise de pouvoir (gestionnaire qui n'est pas Administrateur général)", () => {
  let manager: string;

  beforeEach(async () => {
    await createUser({
      username: "rh",
      password: "Ressources2026",
      permissions: ["users.view", "users.create", "users.update", "users.disable", "roles.view", "roles.manage", "sales.view"],
    });
    manager = await bearerFor(app, "rh", "Ressources2026");
  });

  it("ne peut pas attribuer le rôle Administrateur général", async () => {
    const res = await createViaApi(manager, { fullName: "Pirate", username: "pirate", roleIds: [adminRoleId] });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("SYSTEM_ADMIN_REQUIRED");
  });

  it("ne peut pas attribuer un rôle contenant des permissions qu'il n'a pas", async () => {
    const finance = await makeRole("Finance", [{ code: "finance.transfer" }]);
    const res = await createViaApi(manager, { fullName: "Trésorier", username: "tresorier", roleIds: [finance.id] });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("PRIVILEGE_ESCALATION");
    expect(res.body.error.details.permissions[0].code).toBe("finance.transfer");
  });

  it("peut créer un compte avec des permissions qu'il possède", async () => {
    const vendeur = await makeRole("Vendeur", [{ code: "sales.view", scope: "OWN" }]);
    expect((await createViaApi(manager, { fullName: "Vendeur Un", username: "vendeur1", roleIds: [vendeur.id] })).status).toBe(201);
  });

  it("ne peut ni modifier, ni réinitialiser, ni désactiver un administrateur", async () => {
    for (const call of [
      request(app).patch(`/api/v1/users/${adminId}`).set("Authorization", manager).send({ fullName: "Pirate" }),
      request(app).post(`/api/v1/users/${adminId}/reset-password`).set("Authorization", manager),
      request(app).post(`/api/v1/users/${adminId}/disable`).set("Authorization", manager),
    ]) {
      const res = await call;
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("SYSTEM_ADMIN_REQUIRED");
    }
  });

  it("ne peut pas accorder individuellement une permission qu'il n'a pas", async () => {
    const user = await createUser({ username: "cible", permissions: [] });
    const res = await request(app)
      .put(`/api/v1/users/${user.id}/permissions`)
      .set("Authorization", manager)
      .send({ overrides: [{ code: "audit.view", granted: true }] });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("PRIVILEGE_ESCALATION");
  });
});
