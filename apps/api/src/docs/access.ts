import type { PermissionCode } from "@micka/shared";
import type { RequestHandler } from "express";

/**
 * Droits exigés par un middleware, lus par la documentation de l'API (docs/openapi.ts) :
 * la permission affichée pour chaque route est celle que l'API contrôle vraiment.
 */
export interface Access {
  authenticated?: boolean;
  allOf?: readonly PermissionCode[];
  anyOf?: readonly PermissionCode[];
  systemAdmin?: boolean;
}

const ACCESS = Symbol.for("micka.access");

export function describeAccess<H extends RequestHandler>(access: Access, handler: H): H {
  return Object.assign(handler, { [ACCESS]: access });
}

export function accessOf(handler: unknown): Access | null {
  return (handler as { [ACCESS]?: Access } | null)?.[ACCESS] ?? null;
}
