import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { notify } from "../../lib/notifications.js";
import { prisma } from "../../lib/prisma.js";
import { sendPendingPushes, setPushTransport, type PushMessage, type PushTicket } from "../../lib/push.js";
import { createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

/** Notifications push : appareils rattachés aux sessions, envoi après coup, destinataires, nettoyage. */

const app = createApp();
const TOKEN_A = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]";
const TOKEN_B = "ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]";

let companyId: string;
let sent: PushMessage[];
let reply: (m: PushMessage) => PushTicket;

/** Connexion mobile : jeton d'accès et jeton de session. */
async function login(username: string, password = "Utilisateur2026") {
  const res = await request(app).post("/api/v1/auth/login").send({ login: username, password, client: "mobile" });
  expect(res.status).toBe(200);
  return { bearer: `Bearer ${res.body.accessToken as string}`, refreshToken: res.body.refreshToken as string };
}
const register = (bearer: string, token: string) =>
  request(app).post("/api/v1/notifications/devices").set("Authorization", bearer).send({ token, platform: "android" });
const ping = (userId: string, title = "Rupture : Riz 25 kg") =>
  notify(prisma, { companyId, type: "stock_out", title, body: "Il reste 0.", link: "/produits/123", to: { userIds: [userId] } });

beforeEach(async () => {
  await resetDatabase();
  companyId = (await seedAdmin()).companyId;
  sent = [];
  reply = () => ({ status: "ok" });
  setPushTransport(async (messages) => {
    sent.push(...messages);
    return messages.map((m) => reply(m));
  });
});

afterEach(() => setPushTransport(null));

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Notifications push", () => {
  it("enregistre l'appareil sur la session en cours ; jeton invalide refusé ; un autre compte reprend le même téléphone", async () => {
    const vendeur = await createUser({ username: "vendeur" });
    const caissier = await createUser({ username: "caissier" });
    const v = await login("vendeur");

    expect((await register(v.bearer, "n'importe quoi")).status).toBe(400);
    expect((await request(app).post("/api/v1/notifications/devices").send({ token: TOKEN_A, platform: "android" })).status).toBe(401);
    expect((await register(v.bearer, TOKEN_A)).status).toBe(204);
    expect((await register(v.bearer, TOKEN_A)).status).toBe(204); // idempotent
    const device = await prisma.pushDevice.findUniqueOrThrow({ where: { token: TOKEN_A } });
    expect(device.userId).toBe(vendeur.id);

    // Même téléphone, autre compte : l'appareil change de propriétaire.
    const c = await login("caissier");
    expect((await register(c.bearer, TOKEN_A)).status).toBe(204);
    expect(await prisma.pushDevice.count()).toBe(1);
    expect((await prisma.pushDevice.findUniqueOrThrow({ where: { token: TOKEN_A } })).userId).toBe(caissier.id);

    // Retrait : seulement par son propriétaire.
    expect((await request(app).post("/api/v1/notifications/devices/remove").set("Authorization", v.bearer).send({ token: TOKEN_A })).status).toBe(204);
    expect(await prisma.pushDevice.count()).toBe(1);
    expect((await request(app).post("/api/v1/notifications/devices/remove").set("Authorization", c.bearer).send({ token: TOKEN_A })).status).toBe(204);
    expect(await prisma.pushDevice.count()).toBe(0);
  });

  it("envoie une fois chaque notification enregistrée, avec le lien et le nombre de non lues ; rien sans appareil", async () => {
    const vendeur = await createUser({ username: "vendeur" });
    const autre = await createUser({ username: "autre" });
    const v = await login("vendeur");
    await register(v.bearer, TOKEN_A);

    await ping(vendeur.id);
    await ping(autre.id); // aucun appareil
    expect(await sendPendingPushes()).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: TOKEN_A,
      title: "Rupture : Riz 25 kg",
      body: "Il reste 0.",
      data: { type: "stock_out", link: "/produits/123", badge: 1 },
    });
    expect(await prisma.notification.count({ where: { pushedAt: null } })).toBe(0);

    // Déjà traitées : pas de second envoi.
    expect(await sendPendingPushes()).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it("plus rien après la déconnexion, la désactivation du compte ou une session fermée ; l'appareil suit le renouvellement de session", async () => {
    const vendeur = await createUser({ username: "vendeur" });
    const v = await login("vendeur");
    await register(v.bearer, TOKEN_A);

    // Renouvellement : nouvelle session, l'appareil la suit et reçoit toujours.
    const refreshed = await request(app).post("/api/v1/auth/refresh").send({ client: "mobile", refreshToken: v.refreshToken });
    expect(refreshed.status).toBe(200);
    const device = await prisma.pushDevice.findUniqueOrThrow({ where: { token: TOKEN_A }, include: { session: true } });
    expect(device.session.revokedAt).toBeNull();
    await ping(vendeur.id);
    expect(await sendPendingPushes()).toBe(1);

    // Compte désactivé : rien.
    await prisma.user.update({ where: { id: vendeur.id }, data: { status: "DISABLED" } });
    await ping(vendeur.id, "Après désactivation");
    expect(await sendPendingPushes()).toBe(0);
    await prisma.user.update({ where: { id: vendeur.id }, data: { status: "ACTIVE" } });

    // Session fermée par ailleurs (mot de passe changé sur un autre appareil, etc.) : rien.
    await prisma.session.update({ where: { id: device.sessionId }, data: { revokedAt: new Date() } });
    await ping(vendeur.id, "Après fermeture");
    expect(await sendPendingPushes()).toBe(0);

    // Déconnexion : l'appareil est oublié.
    const again = await login("vendeur");
    await register(again.bearer, TOKEN_A);
    expect((await request(app).post("/api/v1/auth/logout").send({ refreshToken: again.refreshToken })).status).toBe(204);
    expect(await prisma.pushDevice.count()).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it("oublie les appareils désinstallés ; garde la notification en attente si le service est en panne ; ignore les trop anciennes", async () => {
    const vendeur = await createUser({ username: "vendeur" });
    await register((await login("vendeur")).bearer, TOKEN_A);
    await register((await login("vendeur")).bearer, TOKEN_B);

    reply = (m) => (m.to === TOKEN_B ? { status: "error", details: { error: "DeviceNotRegistered" } } : { status: "ok" });
    await ping(vendeur.id);
    expect(await sendPendingPushes()).toBe(2);
    expect((await prisma.pushDevice.findMany()).map((d) => d.token)).toEqual([TOKEN_A]);

    // Panne du service : la notification reste à envoyer, puis part au passage suivant.
    setPushTransport(async () => {
      throw new Error("réseau");
    });
    await ping(vendeur.id, "Pendant la panne");
    await expect(sendPendingPushes()).rejects.toThrow("réseau");
    expect(await prisma.notification.count({ where: { pushedAt: null } })).toBe(1);
    setPushTransport(async (messages) => {
      sent.push(...messages);
      return messages.map(() => ({ status: "ok" as const }));
    });
    sent = [];
    expect(await sendPendingPushes()).toBe(1);
    expect(sent[0]!.title).toBe("Pendant la panne");

    // Plus de 15 minutes : abandonnée (reste visible dans la cloche).
    await ping(vendeur.id, "Ancienne");
    expect(await sendPendingPushes(new Date(Date.now() + 16 * 60_000))).toBe(0);
  });
});
