import type { PermissionCode } from "./catalog.js";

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
