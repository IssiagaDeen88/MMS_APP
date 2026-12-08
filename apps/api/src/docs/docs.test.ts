import request from "supertest";
import { describe, expect, it } from "vitest";
import { API_MODULES, createApp } from "../app.js";
import { CATALOG } from "./catalog.js";
import { buildOpenApi } from "./openapi.js";
import { listRoutes, routeKey } from "./routes.js";

/** Documentation Swagger : chaque route montée est décrite, et rien d'autre. */

describe("Documentation de l'API", () => {
  const routes = listRoutes(API_MODULES);

  it("décrit exactement les routes montées", () => {
    const mounted = routes.map(routeKey).sort();
    expect(new Set(mounted).size).toBe(mounted.length);
    expect(Object.keys(CATALOG).sort()).toEqual(mounted);
  });

  it("lit les droits sur les routes", () => {
    const access = (key: string) => routes.find((r) => routeKey(r) === key)!.access;
    expect(access("POST /api/v1/auth/login").authenticated).toBeFalsy();
    expect(access("GET /api/v1/dashboard/mine")).toMatchObject({ authenticated: true });
    expect(access("POST /api/v1/carts/{id}/checkout").allOf).toEqual(["sales.create", "cash.collect"]);
    expect(access("GET /api/v1/quotes").anyOf).toEqual(["sales.view", "sales.create"]);
    expect(access("POST /api/v1/cash/sessions/{id}/validate").systemAdmin).toBe(true);
  });

  it("construit un document OpenAPI complet", () => {
    const doc = buildOpenApi(API_MODULES, "1.0.0");
    const operations = Object.values(doc.paths).flatMap((methods) => Object.values(methods)) as {
      summary: string;
      description: string;
      requestBody?: { content: Record<string, { schema: Record<string, unknown> }> };
    }[];
    expect(operations).toHaveLength(routes.length);
    for (const op of operations) {
      expect(op.summary).not.toBe("");
      expect(op.description).toContain("**Accès**");
    }
    const login = doc.paths["/api/v1/auth/login"]!.post as (typeof operations)[number];
    expect(login.requestBody!.content["application/json"]!.schema).toMatchObject({
      type: "object",
      properties: { login: { type: "string" }, password: { type: "string" } },
    });
  });

  it("sert la page et le document", async () => {
    const app = createApp();
    const json = await request(app).get("/api/v1/docs/openapi.json").expect(200);
    expect(json.body.openapi).toBe("3.1.0");
    const page = await request(app).get("/api/v1/docs/").expect(200);
    expect(page.text).toContain("swagger-ui");
  });
});
