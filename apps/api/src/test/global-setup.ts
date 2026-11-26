import { execSync } from "node:child_process";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { buildTestEnv, TEST_DATABASE } from "./test-env.js";

/** Avant tous les tests : crée la base micka_test si besoin et lui applique les migrations. */
export default async function setup() {
  const testEnv = buildTestEnv();

  const admin = new PrismaClient({ adapter: new PrismaPg({ connectionString: testEnv.ADMIN_DIRECT_URL }) });
  try {
    const existing = await admin.$queryRaw<unknown[]>`SELECT 1 FROM pg_database WHERE datname = ${TEST_DATABASE}`;
    if (existing.length === 0) await admin.$executeRawUnsafe(`CREATE DATABASE ${TEST_DATABASE}`);
  } finally {
    await admin.$disconnect();
  }

  execSync("npx prisma migrate deploy", {
    stdio: "ignore",
    env: { ...process.env, DIRECT_URL: testEnv.DIRECT_URL },
  });
}
