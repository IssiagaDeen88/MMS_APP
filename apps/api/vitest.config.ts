import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    globalSetup: ["./src/test/global-setup.ts"],
    setupFiles: ["./src/test/setup-env.ts"],
    // Une seule base de test partagée : les fichiers de test s'exécutent l'un après l'autre.
    fileParallelism: false,
    // Base Neon aux États-Unis : chaque requête prend du temps, un test complet peut dépasser 30 s.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
