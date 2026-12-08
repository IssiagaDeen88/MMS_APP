import { PERMISSION_CODES } from "@micka/shared";
import express from "express";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { errorHandler } from "../../middlewares/error-handler.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import { ADMIN_PASSWORD, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";
import { REFRESH_COOKIE } from "./auth.routes.js";

const app = createApp();

/** Petite application avec deux routes protégées, pour tester authenticate / requirePermission. */
const protectedApp = express();
protectedApp.get("/ventes", authenticate(), requirePermission("sales.view"), (_req, res) => {
  res.json({ ok: true });
});
protectedApp.post("/ventes", authenticate(), requirePermission("sales.create"), (_req, res) => {
  res.json({ ok: true });
});
protectedApp.use(errorHandler);

function getRefreshCookie(res: request.Response): string | undefined {
  const cookies = ([] as string[]).concat(res.headers["set-cookie"] ?? []);
  return cookies.find((c) => c.startsWith(`${REFRESH_COOKIE}=`));
}

async function loginAs(login: string, password: string, client: "web" | "mobile" = "web") {
  return request(app).post("/api/v1/auth/login").send({ login, password, client });
}

beforeEach(async () => {
  await resetDatabase();
  await seedAdmin();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("POST /api/v1/auth/login", () => {
  it("connecte avec l'e-mail (Web) : jeton d'accès + cookie httpOnly, pas de jeton de session dans le corps", async () => {
    const res = await loginAs("ADMIN@test.gn", ADMIN_PASSWORD);

    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.refreshToken).toBeUndefined();
    expect(res.body.mustChangePassword).toBe(false);

    const cookie = getRefreshCookie(res);
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
  });

  it("connecte avec l'identifiant court", async () => {
    expect((await loginAs("admin", ADMIN_PASSWORD)).status).toBe(200);
  });

  it("mobile : le jeton de session est renvoyé dans le corps, sans cookie", async () => {
    const res = await loginAs("admin", ADMIN_PASSWORD, "mobile");
    expect(res.status).toBe(200);
    expect(res.body.refreshToken).toEqual(expect.any(String));
    expect(getRefreshCookie(res)).toBeUndefined();
  });

  it("même message pour un mauvais mot de passe et un compte inexistant", async () => {
    const wrongPassword = await loginAs("admin", "mauvais-mot-de-passe1");
    const unknownUser = await loginAs("personne", "mauvais-mot-de-passe1");

    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownUser.body);
    expect(wrongPassword.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("refuse une requête incomplète avec des messages en français", async () => {
    const res = await request(app).post("/api/v1/auth/login").send({ login: "admin" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details[0].message).toBe("Le mot de passe est obligatoire.");
  });

  it("bloque le compte après 5 échecs, même avec le bon mot de passe ensuite", async () => {
    for (let i = 1; i <= 4; i++) expect((await loginAs("admin", `faux-${i}-motdepasse`)).status).toBe(401);

    const fifth = await loginAs("admin", "faux-5-motdepasse");
    expect(fifth.status).toBe(423);
    expect(fifth.body.error.code).toBe("ACCOUNT_LOCKED");

    const correct = await loginAs("admin", ADMIN_PASSWORD);
    expect(correct.status).toBe(423);

    const actions = (await prisma.auditLog.findMany({ select: { action: true } })).map((a) => a.action);
    expect(actions.filter((a) => a === "auth.login_failed")).toHaveLength(4);
    expect(actions).toContain("auth.locked");
  });

  it("le compteur d'échecs repart à zéro après une connexion réussie", async () => {
    for (let i = 1; i <= 4; i++) await loginAs("admin", `faux-${i}-motdepasse`);
    expect((await loginAs("admin", ADMIN_PASSWORD)).status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { username: "admin" } })).failedLoginCount).toBe(0);
  });

  it("refuse un compte désactivé", async () => {
    await createUser({ username: "inactif", password: "Inactif2026x", status: "DISABLED" });
    const res = await loginAs("inactif", "Inactif2026x");
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ACCOUNT_DISABLED");
  });
});

describe("GET /api/v1/auth/me", () => {
  it("renvoie l'utilisateur, l'entreprise et TOUTES les permissions pour l'Administrateur général", async () => {
    const { body } = await loginAs("admin", ADMIN_PASSWORD);
    const res = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${body.accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body.user.username).toBe("admin");
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.company.name).toBe("Entreprise Test");
    expect(res.body.branch.name).toBe("Siège");
    expect(res.body.roles[0]).toMatchObject({ name: "Administrateur général", isSystem: true });
    expect(res.body.permissions).toHaveLength(PERMISSION_CODES.length);
    expect(res.body.modules).toContain("sales");
  });

  it("refuse sans jeton ou avec un jeton falsifié", async () => {
    expect((await request(app).get("/api/v1/auth/me")).status).toBe(401);
    const forged = await request(app).get("/api/v1/auth/me").set("Authorization", "Bearer abc.def.ghi");
    expect(forged.status).toBe(401);
    expect(forged.body.error.code).toBe("UNAUTHENTICATED");
  });
});

describe("POST /api/v1/auth/refresh", () => {
  it("Web : renouvelle via le cookie et change le jeton de session (rotation)", async () => {
    const login = await loginAs("admin", ADMIN_PASSWORD);
    const cookie = getRefreshCookie(login)!;

    const res = await request(app).post("/api/v1/auth/refresh").set("Cookie", cookie).send({});
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    const newCookie = getRefreshCookie(res)!;
    expect(newCookie.split(";")[0]).not.toBe(cookie.split(";")[0]);

    const me = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${res.body.accessToken}`);
    expect(me.status).toBe(200);
  });

  it("mobile : renouvelle via le corps de la requête", async () => {
    const login = await loginAs("admin", ADMIN_PASSWORD, "mobile");
    const res = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ client: "mobile", refreshToken: login.body.refreshToken });
    expect(res.status).toBe(200);
    expect(res.body.refreshToken).not.toBe(login.body.refreshToken);
  });

  it("ancien jeton réutilisé juste après renouvellement (2 onglets) : refusé sans tout déconnecter", async () => {
    const login = await loginAs("admin", ADMIN_PASSWORD, "mobile");
    const first = await request(app).post("/api/v1/auth/refresh").send({ client: "mobile", refreshToken: login.body.refreshToken });
    const again = await request(app).post("/api/v1/auth/refresh").send({ client: "mobile", refreshToken: login.body.refreshToken });

    expect(again.status).toBe(401);
    const stillValid = await request(app).post("/api/v1/auth/refresh").send({ client: "mobile", refreshToken: first.body.refreshToken });
    expect(stillValid.status).toBe(200);
  });

  it("ancien jeton réutilisé plus tard (vol probable) : toutes les sessions sont fermées", async () => {
    const login = await loginAs("admin", ADMIN_PASSWORD, "mobile");
    const first = await request(app).post("/api/v1/auth/refresh").send({ client: "mobile", refreshToken: login.body.refreshToken });

    // On simule un renouvellement effectué il y a 5 minutes.
    await prisma.session.updateMany({
      where: { replacedById: { not: null } },
      data: { revokedAt: new Date(Date.now() - 5 * 60_000) },
    });

    const stolen = await request(app).post("/api/v1/auth/refresh").send({ client: "mobile", refreshToken: login.body.refreshToken });
    expect(stolen.status).toBe(401);

    const legit = await request(app).post("/api/v1/auth/refresh").send({ client: "mobile", refreshToken: first.body.refreshToken });
    expect(legit.status).toBe(401);
    expect(await prisma.auditLog.count({ where: { action: "auth.token_reuse" } })).toBe(1);
  });

  it("refuse sans cookie", async () => {
    expect((await request(app).post("/api/v1/auth/refresh").send({})).status).toBe(401);
  });
});

describe("POST /api/v1/auth/logout", () => {
  it("ferme la session : le jeton d'accès et le cookie ne fonctionnent plus", async () => {
    const login = await loginAs("admin", ADMIN_PASSWORD);
    const cookie = getRefreshCookie(login)!;

    const res = await request(app).post("/api/v1/auth/logout").set("Cookie", cookie).send({});
    expect(res.status).toBe(204);

    const me = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${login.body.accessToken}`);
    expect(me.status).toBe(401);
    expect((await request(app).post("/api/v1/auth/refresh").set("Cookie", cookie).send({})).status).toBe(401);
    expect(await prisma.auditLog.count({ where: { action: "auth.logout" } })).toBe(1);
  });

  it("fonctionne aussi avec le seul jeton d'accès, et reste sans erreur si répétée", async () => {
    const login = await loginAs("admin", ADMIN_PASSWORD, "mobile");
    const auth = `Bearer ${login.body.accessToken}`;
    expect((await request(app).post("/api/v1/auth/logout").set("Authorization", auth)).status).toBe(204);
    expect((await request(app).post("/api/v1/auth/logout").set("Authorization", auth)).status).toBe(204);
    expect((await request(app).get("/api/v1/auth/me").set("Authorization", auth)).status).toBe(401);
  });
});

describe("POST /api/v1/auth/change-password", () => {
  it("refuse un mot de passe actuel incorrect, puis un nouveau mot de passe trop faible", async () => {
    const { body } = await loginAs("admin", ADMIN_PASSWORD);
    const auth = `Bearer ${body.accessToken}`;

    const wrong = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Authorization", auth)
      .send({ currentPassword: "pas-le-bon-1", newPassword: "NouveauMdp2027" });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe("WRONG_PASSWORD");

    const weak = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Authorization", auth)
      .send({ currentPassword: ADMIN_PASSWORD, newPassword: "court" });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("change le mot de passe et déconnecte les autres appareils, pas l'appareil en cours", async () => {
    const phone = await loginAs("admin", ADMIN_PASSWORD, "mobile");
    const web = await loginAs("admin", ADMIN_PASSWORD);

    const res = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Authorization", `Bearer ${web.body.accessToken}`)
      .send({ currentPassword: ADMIN_PASSWORD, newPassword: "NouveauMdp2027" });
    expect(res.status).toBe(204);

    expect((await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${web.body.accessToken}`)).status).toBe(200);
    expect((await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${phone.body.accessToken}`)).status).toBe(401);

    expect((await loginAs("admin", ADMIN_PASSWORD)).status).toBe(401);
    expect((await loginAs("admin", "NouveauMdp2027")).status).toBe(200);
  });

  it("un compte au mot de passe provisoire ne peut rien faire d'autre avant de le changer", async () => {
    await createUser({ username: "nouveau", password: "Provisoire2026", mustChangePassword: true, permissions: ["sales.view"] });
    const { body } = await loginAs("nouveau", "Provisoire2026");
    expect(body.mustChangePassword).toBe(true);
    const auth = `Bearer ${body.accessToken}`;

    expect((await request(app).get("/api/v1/auth/me").set("Authorization", auth)).status).toBe(200);
    const blocked = await request(protectedApp).get("/ventes").set("Authorization", auth);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("PASSWORD_CHANGE_REQUIRED");

    await request(app)
      .post("/api/v1/auth/change-password")
      .set("Authorization", auth)
      .send({ currentPassword: "Provisoire2026", newPassword: "Definitif2026" });
    expect((await request(protectedApp).get("/ventes").set("Authorization", auth)).status).toBe(200);
  });
});

describe("requirePermission", () => {
  it("autorise selon les permissions du rôle, refuse le reste avec un message en français", async () => {
    await createUser({ username: "vendeur", password: "Vendeur2026x", permissions: ["sales.view"] });
    const { body } = await loginAs("vendeur", "Vendeur2026x");
    const auth = `Bearer ${body.accessToken}`;

    expect((await request(protectedApp).get("/ventes").set("Authorization", auth)).status).toBe(200);

    const denied = await request(protectedApp).post("/ventes").set("Authorization", auth);
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("FORBIDDEN");
    expect(denied.body.error.details.permissionsManquantes[0]).toEqual({
      code: "sales.create",
      libelle: "Enregistrer une vente (panier)",
    });
  });

  it("un retrait individuel l'emporte sur le rôle, dès que permissionsVersion change", async () => {
    const user = await createUser({ username: "caissier", password: "Caissier2026", permissions: ["sales.view"] });
    const { body } = await loginAs("caissier", "Caissier2026");
    const auth = `Bearer ${body.accessToken}`;
    expect((await request(protectedApp).get("/ventes").set("Authorization", auth)).status).toBe(200);

    await prisma.userPermissionOverride.create({ data: { userId: user.id, permission: "sales.view", granted: false } });
    await prisma.user.update({ where: { id: user.id }, data: { permissionsVersion: { increment: 1 } } });

    expect((await request(protectedApp).get("/ventes").set("Authorization", auth)).status).toBe(403);
  });

  it("un compte désactivé pendant sa session est refusé dès la requête suivante", async () => {
    const user = await createUser({ username: "temporaire", password: "Temporaire2026", permissions: ["sales.view"] });
    const { body } = await loginAs("temporaire", "Temporaire2026");
    await prisma.user.update({ where: { id: user.id }, data: { status: "DISABLED" } });

    const res = await request(protectedApp).get("/ventes").set("Authorization", `Bearer ${body.accessToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ACCOUNT_DISABLED");
  });
});
