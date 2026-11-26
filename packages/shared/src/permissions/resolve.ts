import type { DataScope, PermissionCode } from "./catalog.js";

/** Autorisation particulière accordée ou retirée à un utilisateur. */
export interface PermissionOverride {
  code: PermissionCode;
  /** true = accordée en plus des rôles ; false = retirée. */
  granted: boolean;
}

/**
 * Calcule les permissions effectives d'un utilisateur (cahier des charges, section 3.5) :
 * 1. il cumule les permissions de tous ses rôles ;
 * 2. les autorisations individuelles accordées s'ajoutent ;
 * 3. un retrait individuel l'emporte toujours (sur les rôles comme sur un ajout) ;
 * 4. tout ce qui n'est pas explicitement autorisé est refusé.
 */
export function resolvePermissions(
  rolePermissions: Iterable<Iterable<PermissionCode>>,
  overrides: readonly PermissionOverride[] = [],
): Set<PermissionCode> {
  const effective = new Set<PermissionCode>();
  for (const role of rolePermissions) {
    for (const code of role) effective.add(code);
  }
  for (const override of overrides) {
    if (override.granted) effective.add(override.code);
  }
  for (const override of overrides) {
    if (!override.granted) effective.delete(override.code);
  }
  return effective;
}

// ---------------------------------------------------------------------------
// Périmètre des données (section 3.4)
// ---------------------------------------------------------------------------

/** Ordre du plus restreint au plus large. */
const SCOPE_RANK: Record<DataScope, number> = { own: 0, branch: 1, all: 2 };

/** Le plus large des deux périmètres. */
export function widestScope(a: DataScope, b: DataScope): DataScope {
  return SCOPE_RANK[a] >= SCOPE_RANK[b] ? a : b;
}

/** Permission accordée par un rôle, avec son périmètre. */
export interface ScopedPermission {
  code: PermissionCode;
  scope: DataScope;
}

/** Autorisation individuelle avec périmètre facultatif (absent = périmètre « all » pour un ajout). */
export interface ScopedPermissionOverride extends PermissionOverride {
  scope?: DataScope | null;
}

/**
 * Permissions effectives avec leur périmètre :
 * 1. plusieurs rôles accordant la même permission → le périmètre le plus large ;
 * 2. un ajout individuel accorde la permission ; s'il précise un périmètre, celui-ci remplace celui des rôles ;
 * 3. un retrait individuel l'emporte toujours ;
 * 4. tout le reste est refusé.
 */
export function resolveScopedPermissions(
  roles: Iterable<Iterable<ScopedPermission>>,
  overrides: readonly ScopedPermissionOverride[] = [],
): Map<PermissionCode, DataScope> {
  const effective = new Map<PermissionCode, DataScope>();
  for (const role of roles) {
    for (const { code, scope } of role) {
      const current = effective.get(code);
      effective.set(code, current ? widestScope(current, scope) : scope);
    }
  }
  for (const override of overrides) {
    if (override.granted) {
      effective.set(override.code, override.scope ?? effective.get(override.code) ?? "all");
    }
  }
  for (const override of overrides) {
    if (!override.granted) effective.delete(override.code);
  }
  return effective;
}
