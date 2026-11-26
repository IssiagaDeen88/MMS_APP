import { existsSync } from "node:fs";

/**
 * Variables d'environnement des tests : même serveur Neon que le .env,
 * mais base séparée « micka_test » (jamais la base de développement).
 */
export const TEST_DATABASE = "micka_test";

function withDatabase(rawUrl: string, database: string): string {
  const url = new URL(rawUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

export function buildTestEnv(): Record<string, string> {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const { DATABASE_URL, DIRECT_URL } = process.env;
  if (!DATABASE_URL || !DIRECT_URL) throw new Error("DATABASE_URL et DIRECT_URL sont nécessaires pour les tests (.env).");

  return {
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    WEB_ORIGIN: "http://localhost:5173",
    JWT_SECRET: "cle-de-test-uniquement-pour-les-tests-automatiques",
    DATABASE_URL: withDatabase(DATABASE_URL, TEST_DATABASE),
    DIRECT_URL: withDatabase(DIRECT_URL, TEST_DATABASE),
    /** Adresse de la base de développement, utilisée seulement pour créer micka_test. */
    ADMIN_DIRECT_URL: DIRECT_URL,
  };
}
