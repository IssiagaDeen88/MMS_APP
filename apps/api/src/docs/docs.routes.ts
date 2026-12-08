import { Router, type Router as ExpressRouter } from "express";
import swaggerUi from "swagger-ui-express";
import { API_VERSION } from "../lib/version.js";
import { buildOpenApi } from "./openapi.js";

/**
 * Documentation de l'API : page Swagger sur /api/v1/docs, document OpenAPI sur /api/v1/docs/openapi.json.
 * Le document est construit une fois, à partir des routes réellement montées.
 */
export function docsRouter(modules: readonly (readonly [string, ExpressRouter])[]): ExpressRouter {
  const document = buildOpenApi(modules, API_VERSION);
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
