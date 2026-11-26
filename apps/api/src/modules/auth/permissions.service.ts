import {
  isPermissionCode,
  PERMISSION_CODES,
  resolveScopedPermissions,
  type DataScope,
  type PermissionCode,
  type ScopedPermissionOverride,
} from "@micka/shared";
import type { DataScope as DbDataScope } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

/**
 * Permissions effectives d'un utilisateur (cahier des charges, sections 3.4 et 3.5).
 * - Rôle système actif (Administrateur général) : toutes les permissions du catalogue, périmètre « all ».
 * - Sinon : cumul des rôles actifs (périmètre le plus large), puis ajouts / retraits individuels.
 *
 * Résultat gardé en mémoire et recalculé dès que User.permissionsVersion change
 * (incrémenté à chaque modification de rôles ou de permissions).
 */

export interface EffectivePermissions {
  isSystemAdmin: boolean;
  permissions: ReadonlySet<PermissionCode>;
  scopes: ReadonlyMap<PermissionCode, DataScope>;
}

/** Conversion entre l'énumération de la base (OWN…) et celle du code partagé (own…). */
export const toDataScope = (scope: DbDataScope): DataScope => scope.toLowerCase() as DataScope;
export const toDbScope = (scope: DataScope): DbDataScope => scope.toUpperCase() as DbDataScope;

interface CacheEntry {
  version: number;
  value: EffectivePermissions;
}

const cache = new Map<string, CacheEntry>();
const MAX_CACHE_ENTRIES = 5_000;

const ALL_SCOPES: ReadonlyMap<PermissionCode, DataScope> = new Map(PERMISSION_CODES.map((code) => [code, "all"]));

/** Calcul sans cache (utilisé aussi pour afficher les permissions effectives d'un autre utilisateur). */
export async function computeEffectivePermissions(userId: string): Promise<EffectivePermissions> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      roles: {
        where: { role: { isActive: true } },
        select: { role: { select: { isSystem: true, permissions: { select: { permission: true, scope: true } } } } },
      },
      permissionOverrides: { select: { permission: true, granted: true, scope: true } },
    },
  });

  if (user.roles.some(({ role }) => role.isSystem)) {
    return { isSystemAdmin: true, permissions: new Set(PERMISSION_CODES), scopes: ALL_SCOPES };
  }

  // Les codes inconnus (permission retirée du catalogue) sont ignorés.
  const roles = user.roles.map(({ role }) =>
    role.permissions
      .filter((p) => isPermissionCode(p.permission))
      .map((p) => ({ code: p.permission as PermissionCode, scope: toDataScope(p.scope) })),
  );
  const overrides: ScopedPermissionOverride[] = user.permissionOverrides
    .filter((o) => isPermissionCode(o.permission))
    .map((o) => ({
      code: o.permission as PermissionCode,
      granted: o.granted,
      scope: o.scope ? toDataScope(o.scope) : null,
    }));

  const scopes = resolveScopedPermissions(roles, overrides);
  return { isSystemAdmin: false, permissions: new Set(scopes.keys()), scopes };
}

export async function getEffectivePermissions(userId: string, permissionsVersion: number): Promise<EffectivePermissions> {
  const cached = cache.get(userId);
  if (cached && cached.version === permissionsVersion) return cached.value;

  const value = await computeEffectivePermissions(userId);
  if (cache.size >= MAX_CACHE_ENTRIES) cache.clear();
  cache.set(userId, { version: permissionsVersion, value });
  return value;
}

/** Vide le cache (tests). */
export function clearPermissionsCache(): void {
  cache.clear();
}
