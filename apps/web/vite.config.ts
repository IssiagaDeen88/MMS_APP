import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  /** Version du site, pour le suivi des erreurs. */
  define: { __APP_VERSION__: JSON.stringify(version) },
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  // Développement : toutes les dépendances préparées en une seule passe. Sinon, celles découvertes
  // tard (pages chargées à la demande) sont préparées à part avec une 2e copie de React (« Invalid hook call »).
  optimizeDeps: {
    include: [
      "react",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "react-dom",
      "react-dom/client",
      "react-router",
      "@tanstack/react-query",
      "react-hook-form",
      "@hookform/resolvers/zod",
      "radix-ui",
      "lucide-react",
      "sonner",
      "clsx",
      "class-variance-authority",
      "tailwind-merge",
      "zod",
    ],
  },
  server: {
    port: 5173,
    // En développement, /api est redirigé vers l'API : le site et l'API partagent la même adresse
    // (le cookie de session fonctionne sans réglage particulier).
    proxy: { "/api": { target: process.env.API_PROXY_TARGET ?? "http://localhost:4000", changeOrigin: false } },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
