import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Router, type Router as ExpressRouter } from "express";
import swaggerUi from "swagger-ui-express";
import { buildOpenApi } from "./openapi.js";

/** Version de l'API : celle du package.json le plus proche (src/ comme dist/). */
function apiVersion(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const file = join(dir, "package.json");
    if (existsSync(file)) return (JSON.parse(readFileSync(file, "utf8")) as { version?: string }).version ?? "0.0.0";
    const parent = dirname(dir);
    if (parent === dir) return "0.0.0";
    dir = parent;
  }
}

/**
 * Documentation de l'API : page Swagger sur /api/docs, document OpenAPI sur /api/docs/openapi.json.
 * Le document est construit une fois, à partir des routes réellement montées.
 */
export function docsRouter(modules: readonly (readonly [string, ExpressRouter])[]): ExpressRouter {
  const document = buildOpenApi(modules, apiVersion());
  const router = Router();
  router.get("/openapi.json", (_req, res) => {
    res.json(document);
  });
  router.use(
    "/",
    swaggerUi.serve,
    swaggerUi.setup(document, {
      customSiteTitle: "API Micka Multi-Services",
      swaggerOptions: { validatorUrl: null, persistAuthorization: true, docExpansion: "none", tagsSorter: "alpha", operationsSorter: "alpha" },
    }),
  );
  return router;
}
