import { defineConfig, devices } from "@playwright/test";

/**
 * Captures d'écran du guide utilisateur (docs/guide-utilisateur/images/).
 *
 *   pnpm --filter @micka/web guide:captures
 *
 * Playwright démarre :
 * - l'API des captures sur le port 4200 (apps/api/src/test/guide-server.ts) : base locale « micka_guide »,
 *   vidée puis remplie des 30 jours de données de démonstration à chaque lancement (quelques minutes) ;
 *   jamais la base de développement ni la production ;
 * - le site compilé sur le port 5175, relié à cette API.
 * Compte utilisé : le compte de démonstration « directeur ».
 * À relancer quand un écran change : les images sont remplacées.
 */
const API_PORT = 4200;
const WEB_PORT = 5175;
const WEB_URL = `http://localhost:${WEB_PORT}`;

export default defineConfig({
  testDir: "./guide",
  testMatch: "*.capture.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    baseURL: WEB_URL,
    locale: "fr-FR",
    timezoneId: "Africa/Conakry",
    // Captures nettes et sans animation en cours.
    viewport: { width: 1366, height: 800 },
    reducedMotion: "reduce",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 800 }, launchOptions: { args: ["--lang=fr-FR"] } } }],
  webServer: [
    {
      command: "pnpm --filter @micka/api guide:server",
      url: `http://localhost:${API_PORT}/api/v1/health`,
      env: { GUIDE_API_PORT: String(API_PORT), GUIDE_WEB_ORIGIN: WEB_URL },
      reuseExistingServer: false,
      // Remplissage des 30 jours de démonstration avant le démarrage.
      timeout: 600_000,
      stdout: "pipe",
    },
    {
      // Site compilé (comme en production) : plus stable que le serveur de développement.
      command: `pnpm exec vite build && pnpm exec vite preview --port ${WEB_PORT} --strictPort`,
      url: WEB_URL,
      env: { API_PROXY_TARGET: `http://localhost:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
