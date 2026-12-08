import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { ADMIN_PASSWORD, bearerFor, createUser, resetDatabase, seedAdmin } from "../../test/helpers.js";

const app = createApp();

beforeEach(async () => {
  await resetDatabase();
  await seedAdmin();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("GET /api/v1/branches", () => {
  it("liste les agences pour qui a users.view ou settings.view, refuse les autres", async () => {
    const admin = await bearerFor(app, "admin", ADMIN_PASSWORD);
    const res = await request(app).get("/api/v1/branches").set("Authorization", admin);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([expect.objectContaining({ name: "Siège", isActive: true })]);

    await createUser({ username: "parametres", password: "Parametres2026", permissions: ["settings.view"] });
    await createUser({ username: "vendeur", password: "Vendeur2026x", permissions: ["sales.view"] });
    const settings = await bearerFor(app, "parametres", "Parametres2026");
    const vendeur = await bearerFor(app, "vendeur", "Vendeur2026x");
    expect((await request(app).get("/api/v1/branches").set("Authorization", settings)).status).toBe(200);
    expect((await request(app).get("/api/v1/branches").set("Authorization", vendeur)).status).toBe(403);
  });
});
