import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Tests de la logique du téléphone qui ne dépend pas de l'affichage (file hors ligne, panier hors ligne),
 * lancés sous Node : la base SQLite du téléphone est remplacée par celle de Node (src/test/expo-sqlite.ts).
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
