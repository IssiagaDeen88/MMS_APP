import { PERMISSIONS, type PermissionCode } from "@micka/shared";
import type { RequestHandler } from "express";
import { describeAccess } from "../docs/access.js";
import { HttpError } from "../lib/http-error.js";
import { getAuth } from "./authenticate.js";

/**
 * Refuse l'accès si l'utilisateur connecté n'a pas TOUTES les permissions demandées.
 * Exemple : router.post("/", authenticate(), requirePermission("sales.create"), handler)
 */
export function requirePermission(...codes: [PermissionCode, ...PermissionCode[]]): RequestHandler {
  return describeAccess({ allOf: codes }, (req, _res, next) => {
    const { permissions } = getAuth(req);
    const missing = codes.filter((code) => !permissions.has(code));
    if (missing.length === 0) return next();

    next(
      new HttpError(403, "FORBIDDEN", "Vous n'avez pas l'autorisation d'effectuer cette action.", {
        permissionsManquantes: missing.map((code) => ({ code, libelle: PERMISSIONS[code].label })),
      }),
    );
  });
}

/** Réservé à l'administrateur (compte administrateur système), quels que soient les rôles. */
export function requireSystemAdmin(message = "Action réservée à l'administrateur."): RequestHandler {
  return describeAccess({ systemAdmin: true }, (req, _res, next) =>
    getAuth(req).isSystemAdmin ? next() : next(new HttpError(403, "FORBIDDEN", message)),
  );
}

/** Autorise si l'utilisateur connecté a AU MOINS UNE des permissions demandées. */
export function requireAnyPermission(...codes: [PermissionCode, ...PermissionCode[]]): RequestHandler {
  return describeAccess({ anyOf: codes }, (req, _res, next) => {
    const { permissions } = getAuth(req);
    if (codes.some((code) => permissions.has(code))) return next();
    next(
      new HttpError(403, "FORBIDDEN", "Vous n'avez pas l'autorisation d'effectuer cette action.", {
        uneDesPermissions: codes.map((code) => ({ code, libelle: PERMISSIONS[code].label })),
      }),
    );
  });
}
