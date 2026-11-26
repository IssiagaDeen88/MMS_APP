import {
  isPermissionCode,
  PERMISSION_CODES,
  resolvePermissions,
  type PermissionCode,
  type PermissionOverride,
} from "@micka/shared";
import { prisma } from "../../lib/prisma.js";

/**
 * Permissions effectives d'un utilisateur (cahier des charges, section 3.5).
 * - Rôle système actif (Administrateur général) : toutes les permissions du catalogue.
 * - Sinon : cumul des rôles actifs, puis ajouts / retraits individuels.
 *
 * Résultat gardé en mémoire et recalculé dès que User.permissionsVersion change
 * (incrémenté à chaque modification de rôles ou de permissions).
 */

interface CacheEntry {
  version: number;
  permissions: ReadonlySet<PermissionCode>;
}

const cache = new Map<string, CacheEntry>();
const MAX_CACHE_ENTRIES = 5_000;

export async function getEffectivePermissions(
  userId: string,
  permissionsVersion: number,
): Promise<ReadonlySet<PermissionCode>> {
  const cached = cache.get(userId);
  if (cached && cached.version === permissionsVersion) return cached.permissions;

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      roles: {
        where: { role: { isActive: true } },
        select: { role: { select: { isSystem: true, permissions: { select: { permission: true } } } } },
      },
      permissionOverrides: { select: { permission: true, granted: true } },
    },
  });

  let permissions: ReadonlySet<PermissionCode>;
  if (user.roles.some(({ role }) => role.isSystem)) {
    permissions = new Set(PERMISSION_CODES);
  } else {
    // Les codes inconnus (permission retirée du catalogue) sont ignorés.
    const rolePermissions = user.roles.map(({ role }) =>
      role.permissions.map((p) => p.permission).filter(isPermissionCode),
    );
    const overrides: PermissionOverride[] = user.permissionOverrides
      .filter((o) => isPermissionCode(o.permission))
      .map((o) => ({ code: o.permission as PermissionCode, granted: o.granted }));
    permissions = resolvePermissions(rolePermissions, overrides);
  }

  if (cache.size >= MAX_CACHE_ENTRIES) cache.clear();
  cache.set(userId, { version: permissionsVersion, permissions });
  return permissions;
}

/** Vide le cache (tests). */
export function clearPermissionsCache(): void {
  cache.clear();
}
