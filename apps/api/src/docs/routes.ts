import type { RequestHandler, Router } from "express";
import { accessOf, type Access } from "./access.js";

/** Route réellement montée dans Express, avec les droits contrôlés par ses middlewares. */
export interface MountedRoute {
  method: "get" | "post" | "patch" | "put" | "delete";
  /** Adresse complète au format Express, ex. /api/v1/sales/:id/cancel */
  path: string;
  /** Adresse de montage du module, ex. /api/v1/sales */
  module: string;
  access: Access;
  /** Dernier middleware de la route (le traitement), pour retrouver son code. */
  handler: RequestHandler;
}

interface Layer {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: RequestHandler }[] };
  handle: RequestHandler;
}

const merge = (a: Access, b: Access | null): Access =>
  b ? { authenticated: a.authenticated || b.authenticated, systemAdmin: a.systemAdmin || b.systemAdmin, allOf: [...(a.allOf ?? []), ...(b.allOf ?? [])], anyOf: b.anyOf ?? a.anyOf } : a;

/** Toutes les routes des modules, dans l'ordre de déclaration. */
export function listRoutes(modules: readonly (readonly [string, Router])[]): MountedRoute[] {
  const routes: MountedRoute[] = [];
  for (const [module, router] of modules) {
    // Les middlewares du routeur (router.use(...)) s'appliquent aux routes déclarées après eux.
    let inherited: Access = {};
    for (const layer of (router as unknown as { stack: Layer[] }).stack) {
      if (!layer.route) {
        inherited = merge(inherited, accessOf(layer.handle));
        continue;
      }
      const access = layer.route.stack.reduce((acc, l) => merge(acc, accessOf(l.handle)), inherited);
      for (const method of Object.keys(layer.route.methods)) {
        if (!["get", "post", "patch", "put", "delete"].includes(method)) continue;
        routes.push({
          method: method as MountedRoute["method"],
          path: (module + (layer.route.path === "/" ? "" : layer.route.path)) || "/",
          module,
          access,
          handler: layer.route.stack.at(-1)!.handle,
        });
      }
    }
  }
  return routes;
}

/** Adresse au format OpenAPI : /api/v1/sales/:id → /api/v1/sales/{id} */
export const openApiPath = (path: string) => path.replace(/:(\w+)/g, "{$1}");

/** Clé du catalogue, ex. « POST /api/v1/sales/{id}/cancel ». */
export const routeKey = (r: { method: string; path: string }) => `${r.method.toUpperCase()} ${openApiPath(r.path)}`;
