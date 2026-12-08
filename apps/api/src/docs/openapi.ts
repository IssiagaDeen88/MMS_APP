import { PERMISSIONS, type PermissionCode } from "@micka/shared";
import type { Router } from "express";
import { z, type ZodType } from "zod";
import type { Access } from "./access.js";
import { CATALOG, type RouteDoc } from "./catalog.js";
import { listRoutes, openApiPath, routeKey, type MountedRoute } from "./routes.js";

type JsonSchema = Record<string, unknown>;

/** Schéma Zod → JSON Schema (ce que le client envoie, avant les valeurs par défaut). */
function jsonSchema(schema: ZodType): JsonSchema {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as JsonSchema;
  return rest;
}

/** Nom lisible d'un module, pour regrouper les routes dans Swagger. */
const TAGS: Record<string, string> = {
  "/api/v1/health": "Santé",
  "/api/v1/auth": "Connexion",
  "/api/v1/users": "Utilisateurs",
  "/api/v1/roles": "Rôles",
  "/api/v1/branches": "Paramètres",
  "/api/v1/settings": "Paramètres",
  "/api/v1/payment-methods": "Paramètres",
  "/api/v1/cash-registers": "Paramètres",
  "/api/v1/categories": "Produits",
  "/api/v1/units": "Produits",
  "/api/v1/products": "Produits",
  "/api/v1/stock": "Stock",
  "/api/v1/inventories": "Stock",
  "/api/v1/customers": "Clients",
  "/api/v1/suppliers": "Fournisseurs",
  "/api/v1/cash": "Caisse",
  "/api/v1/carts": "Caisse",
  "/api/v1/pos": "Caisse",
  "/api/v1/sales": "Ventes",
  "/api/v1/quotes": "Ventes",
  "/api/v1/receipts": "Ventes",
  "/api/v1/dashboard": "Tableau de bord et rapports",
  "/api/v1/reports": "Tableau de bord et rapports",
  "/api/v1/finance": "Finances",
  "/api/v1/audit": "Journal d'audit",
  "/api/v1/notifications": "Notifications",
  "/api/v1/offline": "Hors connexion (mobile)",
  "/api/v1/search": "Recherche",
  "/api/v1/service-categories": "Prestations",
  "/api/v1/services": "Prestations",
  "/api/v1/service-orders": "Prestations",
  "/api/v1/purchases": "Achats",
  "/api/v1/purchase-orders": "Achats",
  "/api/v1/goods-receipts": "Achats",
  "/api/v1/supplier-returns": "Achats",
  "/api/v1/supplier-invoices": "Achats",
  "/api/v1/supplier-payments": "Achats",
};

const label = (code: PermissionCode) => `\`${code}\` (${PERMISSIONS[code].label})`;

/** Texte « Accès » affiché sous chaque route. */
function describe(access: Access): string {
  if (!access.authenticated) return "**Accès** : public, sans connexion.";
  const rules: string[] = [];
  if (access.systemAdmin) rules.push("administrateur de l'entreprise");
  if (access.allOf?.length) rules.push(`droits ${[...new Set(access.allOf)].map(label).join(" et ")}`);
  if (access.anyOf?.length) rules.push(`l'un des droits ${access.anyOf.map(label).join(" ou ")}`);
  return `**Accès** : ${rules.length ? rules.join(" ; ") : "tout utilisateur connecté"}.`;
}

const errorRef = (description: string) => ({
  description,
  content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
});

const FILE_BODIES = {
  csv: { "text/csv": { schema: { type: "string" } } },
  image: { "image/png": { schema: { type: "string", format: "binary" } }, "image/jpeg": { schema: { type: "string", format: "binary" } }, "image/webp": { schema: { type: "string", format: "binary" } } },
  attachment: { "image/jpeg": { schema: { type: "string", format: "binary" } }, "image/png": { schema: { type: "string", format: "binary" } }, "application/pdf": { schema: { type: "string", format: "binary" } } },
} as const;

const FILE_RESPONSES = {
  csv: { "text/csv": { schema: { type: "string" } } },
  image: { "image/*": { schema: { type: "string", format: "binary" } } },
  attachment: { "application/octet-stream": { schema: { type: "string", format: "binary" } } },
  report: {
    "application/json": { schema: { type: "object" } },
    "application/pdf": { schema: { type: "string", format: "binary" } },
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { schema: { type: "string", format: "binary" } },
  },
} as const;

/** Paramètres d'adresse (?cle=valeur) tirés d'un schéma d'objet. */
function queryParameters(schema: ZodType) {
  const json = jsonSchema(schema);
  const properties = (json.properties ?? {}) as Record<string, JsonSchema>;
  const required = new Set((json.required as string[] | undefined) ?? []);
  return Object.entries(properties).map(([name, property]) => ({
    name,
    in: "query",
    required: required.has(name),
    schema: property,
    ...(typeof property.description === "string" && { description: property.description }),
  }));
}

function operation(route: MountedRoute, doc: RouteDoc) {
  const path = openApiPath(route.path);
  const parameters: unknown[] = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({
    name,
    in: "path",
    required: true,
    schema: name === "key" ? { type: "string" } : { type: "string", format: "uuid" },
  }));
  if (doc.query) parameters.push(...queryParameters(doc.query));
  if (doc.produces === "report") {
    parameters.push({ name: "format", in: "query", schema: { type: "string", enum: ["json", "pdf", "xlsx"], default: "json" } });
  }

  const status = doc.status ?? 200;
  const success = doc.produces
    ? { description: "Fichier", content: FILE_RESPONSES[doc.produces] }
    : status === 204
      ? { description: "Fait (pas de contenu)" }
      : { description: status === 201 ? "Créé" : "Succès", content: { "application/json": { schema: { type: "object" } } } };

  const responses: Record<string, unknown> = { [status]: success };
  if (doc.body || doc.query || parameters.length) responses[400] = errorRef("Données invalides (`VALIDATION_ERROR`, détail par champ)");
  if (route.access.authenticated) {
    responses[401] = errorRef("Non connecté ou jeton expiré (`UNAUTHENTICATED`, `TOKEN_EXPIRED`)");
    responses[403] = errorRef("Droit manquant (`FORBIDDEN`) ou compte désactivé");
  }
  if (path.includes("{")) responses[404] = errorRef("Introuvable (`NOT_FOUND`, `…_NOT_FOUND`)");
  if (route.method !== "get") responses[409] = errorRef("Refus métier : l'état actuel ne permet pas l'action (code précis dans `error.code`)");

  return {
    tags: [TAGS[route.module] ?? route.module],
    summary: doc.summary,
    description: [doc.description, describe(route.access)].filter(Boolean).join("\n\n"),
    operationId: routeKey(route).replace(/[^\w]+/g, "_").replace(/^_|_$/g, ""),
    ...(route.access.authenticated ? {} : { security: [] }),
    ...(parameters.length && { parameters }),
    ...(doc.body && {
      requestBody: {
        required: true,
        content: typeof doc.body === "string" ? FILE_BODIES[doc.body] : { "application/json": { schema: jsonSchema(doc.body) } },
      },
    }),
    responses,
  };
}

const DESCRIPTION = `API de gestion de Micka Multi-Services (caisse, stock, clients, prestations, achats, finances), utilisée par le site Web et l'application mobile.

## Connexion
1. \`POST /api/v1/auth/login\` renvoie un **jeton d'accès** (\`accessToken\`, valable quelques minutes).
2. Chaque appel l'envoie dans l'en-tête \`Authorization: Bearer <jeton>\` (bouton **Authorize** ci-dessus).
3. À expiration (\`401 TOKEN_EXPIRED\`), \`POST /api/v1/auth/refresh\` en donne un nouveau : le Web utilise le cookie de session, le mobile envoie \`refreshToken\`.

Chaque route indique les **droits** nécessaires. L'administrateur de l'entreprise a tous les droits.

## Erreurs
Toutes les erreurs ont la même forme : \`{ "error": { "code": "…", "message": "…", "details"?: … } }\`.
- \`message\` est en français et peut être montré tel quel à l'utilisateur.
- \`code\` est stable et sert au programme : \`VALIDATION_ERROR\` (400, \`details\` = liste \`{ champ, message }\`), \`UNAUTHENTICATED\` / \`TOKEN_EXPIRED\` (401), \`FORBIDDEN\` / \`PASSWORD_CHANGE_REQUIRED\` (403), \`NOT_FOUND\` (404), puis les refus métier, surtout en 409 : \`NO_CASH_SESSION\`, \`CART_CHANGED\`, \`INSUFFICIENT_STOCK\`, \`CREDIT_LIMIT_EXCEEDED\`, \`INSUFFICIENT_BALANCE\`…
- \`500 INTERNAL_ERROR\` : erreur inattendue, le détail reste dans le journal du serveur.

## Listes
Les listes paginées acceptent \`page\` (à partir de 1) et \`pageSize\` (100 au plus) et renvoient \`{ items, total, page, pageSize, pageCount }\`.

## Montants et dates
Montants en **francs guinéens entiers** (pas de centimes). Dates au format \`AAAA-MM-JJ\`, heures en ISO 8601 ; les journées sont comptées dans le fuseau horaire de l'entreprise.`;

/** Document OpenAPI 3.1 de l'API, construit à partir des routes montées et du catalogue. */
export function buildOpenApi(modules: readonly (readonly [string, Router])[], version: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of listRoutes(modules)) {
    const doc = CATALOG[routeKey(route)];
    if (!doc) throw new Error(`Route absente du catalogue de la documentation : ${routeKey(route)}`);
    (paths[openApiPath(route.path)] ??= {})[route.method] = operation(route, doc);
  }

  return {
    openapi: "3.1.0",
    info: { title: "API Micka Multi-Services", version, description: DESCRIPTION },
    servers: [{ url: "/" }],
    security: [{ bearerAuth: [] }],
    tags: [...new Set(Object.values(TAGS))].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "Jeton d'accès renvoyé par /api/v1/auth/login." },
      },
      schemas: {
        Error: {
          type: "object",
          required: ["error"],
          properties: {
            error: {
              type: "object",
              required: ["code", "message"],
              properties: {
                code: { type: "string", examples: ["VALIDATION_ERROR"] },
                message: { type: "string", examples: ["Certaines données envoyées sont invalides."] },
                details: {},
              },
            },
          },
        },
      },
    },
  };
}
