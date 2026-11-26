import { PERMISSIONS, widestScope, type DataScope, type PermissionCode, type ScopedPermission } from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/http-error.js";
import type { AuthContext } from "../../types/express.js";

/**
 * Règles de sécurité du module Utilisateurs & rôles.
 * 1. Pas de prise de pouvoir : on ne peut accorder que ce que l'on possède soi-même
 *    (l'Administrateur général peut tout accorder).
 * 2. Seul un Administrateur général peut attribuer le rôle système ou agir sur un autre administrateur.
 * 3. L'entreprise garde toujours au moins un Administrateur général actif.
 */

const SCOPE_LABELS: Record<DataScope, string> = { own: "ses propres données", branch: "son agence", all: "tout" };

/** Permissions ajoutées, ou dont le périmètre s'élargit, entre l'état avant et l'état après. */
export function grantedOrWidened(
  before: ReadonlyMap<PermissionCode, DataScope>,
  after: readonly ScopedPermission[],
): ScopedPermission[] {
  return after.filter(({ code, scope }) => {
    const previous = before.get(code);
    return !previous || (previous !== scope && widestScope(previous, scope) === scope);
  });
}

/** Refuse si l'utilisateur connecté accorde une permission (ou un périmètre) qu'il n'a pas lui-même. */
export function assertCanGrant(auth: AuthContext, permissions: readonly ScopedPermission[]): void {
  if (auth.isSystemAdmin) return;
  const exceeding = permissions.filter(({ code, scope }) => {
    const own = auth.scopes.get(code);
    return !own || widestScope(own, scope) !== own;
  });
  if (exceeding.length === 0) return;
  throw new HttpError(
    403,
    "PRIVILEGE_ESCALATION",
    "Vous ne pouvez accorder que des permissions que vous possédez vous-même (avec un périmètre au plus égal au vôtre).",
    {
      permissions: exceeding.map(({ code, scope }) => ({
        code,
        libelle: PERMISSIONS[code].label,
        perimetre: SCOPE_LABELS[scope],
      })),
    },
  );
}

export function assertSystemAdmin(auth: AuthContext, message: string): void {
  if (!auth.isSystemAdmin) throw new HttpError(403, "SYSTEM_ADMIN_REQUIRED", message);
}

/** Vrai si l'utilisateur a le rôle système actif. */
export async function userIsSystemAdmin(tx: Prisma.TransactionClient, userId: string): Promise<boolean> {
  return (await tx.userRole.count({ where: { userId, role: { isSystem: true, isActive: true } } })) > 0;
}

/** Nombre d'Administrateurs généraux actifs, en excluant éventuellement un utilisateur. */
export async function countActiveAdmins(
  tx: Prisma.TransactionClient,
  companyId: string,
  excludeUserId?: string,
): Promise<number> {
  return tx.user.count({
    where: {
      companyId,
      status: "ACTIVE",
      ...(excludeUserId && { id: { not: excludeUserId } }),
      roles: { some: { role: { isSystem: true, isActive: true } } },
    },
  });
}

export async function assertNotLastAdmin(tx: Prisma.TransactionClient, companyId: string, userId: string): Promise<void> {
  if ((await countActiveAdmins(tx, companyId, userId)) === 0) {
    throw new HttpError(
      409,
      "LAST_ADMIN",
      "Impossible : l'entreprise doit garder au moins un Administrateur général actif.",
    );
  }
}
