import { defineConfig, devices } from "@playwright/test";

/**
 * Parcours critiques du site (cahier des charges, section 2 « Qualité » : Playwright).
 *
 *   pnpm --filter @micka/web e2e
 *
 * Playwright démarre lui-même :
 * - l'API de test sur le port 4100 (apps/api/src/test/e2e-server.ts) : base « micka_e2e », vidée et
 *   remplie d'un jeu de départ à chaque lancement, jamais la base de développement ;
 * - le site compilé sur le port 5174 (vite preview), relié à cette API.
 * Les parcours s'exécutent l'un après l'autre (même base).
 */
const API_PORT = 4100;
const WEB_PORT = 5174;
const WEB_URL = `http://localhost:${WEB_PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: WEB_URL,
    locale: "fr-FR",
    timezoneId: "Africa/Conakry",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "pnpm --filter @micka/api e2e:server",
      url: `http://localhost:${API_PORT}/api/v1/health`,
      env: { E2E_API_PORT: String(API_PORT), E2E_WEB_ORIGIN: WEB_URL },
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: "pipe",
    },
    {
      // Site compilé (comme en production) : plus stable que le serveur de développement.
      command: process.env.E2E_WEB_DEV ? `pnpm exec vite --port ${WEB_PORT} --strictPort` : `pnpm exec vite build && pnpm exec vite preview --port ${WEB_PORT} --strictPort`,
      url: WEB_URL,
      env: { API_PROXY_TARGET: `http://localhost:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
