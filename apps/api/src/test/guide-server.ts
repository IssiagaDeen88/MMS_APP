/**
 * API des captures d'écran du guide utilisateur (apps/web/guide), lancée par Playwright lui-même.
 *
 * - Base « micka_guide » sur le serveur des tests automatiques (TEST_DATABASE_URL de .env.test, de
 *   préférence PostgreSQL installé sur le poste : rapide et indépendant d'Internet). Jamais la base de
 *   développement ni la production. Elle est vidée et remplie à chaque lancement : captures identiques.
 * - Contenu : l'entreprise « Micka Multi-Services » avec son logo, puis les 30 jours de données de
 *   démonstration (src/scripts/seed-demo.ts : comptes directeur, commercial, stock, caissier1…).
 * - Port 4200 (GUIDE_API_PORT).
 */
import { execSync } from "node:child_process";
import { PrismaPg } from "@prisma/adapter-pg";
import { GUIDE_DATABASE, buildTestEnv } from "./test-env.js";

const ADMIN = { login: "admin", password: "AdminGuide2026" };

const port = process.env.GUIDE_API_PORT ?? "4200";
const webOrigin = process.env.GUIDE_WEB_ORIGIN ?? "http://localhost:5175";

const { ADMIN_DIRECT_URL, ...env } = buildTestEnv(GUIDE_DATABASE);
if (!ADMIN_DIRECT_URL) throw new Error("Captures du guide : définissez TEST_DATABASE_URL (PostgreSQL du poste) dans apps/api/.env.test.");
// Mode « test » : pas de limite de 10 connexions par quart d'heure (une connexion par test de capture), pas de notification push.
Object.assign(process.env, env, { NODE_ENV: "test", PORT: port, WEB_ORIGIN: webOrigin, LOG_LEVEL: "warn" });

// Création de la base et migrations, avant de charger le code de l'API (qui lit DATABASE_URL au chargement).
const { PrismaClient } = await import("../generated/prisma/client.js");
const server = new PrismaClient({ adapter: new PrismaPg({ connectionString: ADMIN_DIRECT_URL }) });
try {
  const existing = await server.$queryRaw<unknown[]>`SELECT 1 FROM pg_database WHERE datname = ${GUIDE_DATABASE}`;
  if (existing.length === 0) await server.$executeRawUnsafe(`CREATE DATABASE ${GUIDE_DATABASE}`);
} finally {
  await server.$disconnect();
}
execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DIRECT_URL: env.DIRECT_URL } });

const { createApp } = await import("../app.js");
const { resetDatabase } = await import("./helpers.js");
const { prisma } = await import("../lib/prisma.js");
const { createFirstAdmin } = await import("../modules/setup/install.service.js");

await resetDatabase();
await createFirstAdmin(prisma, {
  companyName: "Micka Multi-Services",
  adminFullName: "Administrateur",
  adminEmail: "admin@micka.gn",
  adminUsername: ADMIN.login,
  password: ADMIN.password,
});
// Pas de logo envoyé : le site affiche alors le logo Micka Multi-Services par défaut.

// 30 jours d'activité de démonstration (script séparé : il crée sa propre application).
execSync("npx tsx src/scripts/seed-demo.ts", { stdio: "inherit", env: { ...process.env } });

createApp().listen(Number(port), () => console.log(`API des captures du guide prête sur http://localhost:${port}`));
