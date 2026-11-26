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

  // Plusieurs essais : Neon (offre gratuite) peut mettre quelques secondes à sortir de veille.
  for (let attempt = 1; ; attempt++) {
    try {
      execSync("npx prisma migrate deploy", {
        stdio: "pipe",
        env: { ...process.env, DIRECT_URL: testEnv.DIRECT_URL },
      });
      return;
    } catch (err) {
      if (attempt >= 3) {
        const output = String((err as { stderr?: Buffer }).stderr ?? err).replace(/postgres(ql)?:\/\/[^@\s]*@/g, "postgresql://***@");
        throw new Error(`Migration de la base de test impossible :\n${output}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 3_000));
    }
  }
}
