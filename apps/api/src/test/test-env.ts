import { existsSync } from "node:fs";

/**
 * Variables d'environnement des tests. La base « micka_test » n'est JAMAIS la base de développement.
 *
 * - De préférence : PostgreSQL installé sur le poste (fichier .env.test, variable TEST_DATABASE_URL).
 *   Rapide et indépendant d'Internet.
 * - Sinon : même serveur Neon que le .env, base séparée « micka_test ».
 */
export const TEST_DATABASE = "micka_test";
/** Base des tests de parcours du site (Playwright, apps/web/e2e) : séparée, recréée à chaque lancement. */
export const E2E_DATABASE = "micka_e2e";
/** Base des captures d'écran du guide utilisateur (apps/web/guide) : séparée, recréée à chaque lancement. */
export const GUIDE_DATABASE = "micka_guide";

function withDatabase(rawUrl: string, database: string): string {
  const url = new URL(rawUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

export function buildTestEnv(database = TEST_DATABASE): Record<string, string> {
  if (existsSync(".env.test")) process.loadEnvFile(".env.test");
  if (existsSync(".env")) process.loadEnvFile(".env");

  const common = {
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    WEB_ORIGIN: "http://localhost:5173",
    JWT_SECRET: "cle-de-test-uniquement-pour-les-tests-automatiques",
  };

  const local = process.env.TEST_DATABASE_URL;
  if (local) {
    const url = withDatabase(local, database);
    return {
      ...common,
      DATABASE_URL: url,
      DIRECT_URL: url,
      /** Base d'administration du serveur local, utilisée seulement pour créer micka_test. */
      ADMIN_DIRECT_URL: withDatabase(local, "postgres"),
    };
  }

  const { DATABASE_URL, DIRECT_URL } = process.env;
  if (!DATABASE_URL || !DIRECT_URL) {
    throw new Error("Configurez TEST_DATABASE_URL (.env.test) ou DATABASE_URL et DIRECT_URL (.env) pour les tests.");
  }
  return {
    ...common,
    DATABASE_URL: withDatabase(DATABASE_URL, database),
    DIRECT_URL: withDatabase(DIRECT_URL, database),
    /** Adresse de la base de développement, utilisée seulement pour créer micka_test. */
    ADMIN_DIRECT_URL: DIRECT_URL,
  };
}
