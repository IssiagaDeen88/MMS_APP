import {
  createRoleSchema,
  isPermissionCode,
  PERMISSION_CODES,
  ROLE_TEMPLATES,
  setRolePermissionsSchema,
  updateRoleSchema,
  type DataScope,
  type PermissionCode,
  type ScopedPermission,
} from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";
import { toDataScope, toDbScope } from "../auth/permissions.service.js";
import { assertCanGrant, grantedOrWidened } from "../users/access-rules.js";

type Tx = Prisma.TransactionClient;

const notFound = () => new HttpError(404, "ROLE_NOT_FOUND", "Rôle introuvable.");
const systemProtected = (message: string) => new HttpError(400, "SYSTEM_ROLE_PROTECTED", message);

/** Toutes les permissions, périmètre « all » : ce qu'a le rôle système. */
const ALL_PERMISSIONS: ScopedPermission[] = PERMISSION_CODES.map((code) => ({ code, scope: "all" }));

function toScoped(rows: { permission: string; scope: Prisma.RolePermissionGetPayload<object>["scope"] }[]): ScopedPermission[] {
  return rows
    .filter((p) => isPermissionCode(p.permission))
    .map((p) => ({ code: p.permission as PermissionCode, scope: toDataScope(p.scope) }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

async function nameTaken(tx: Tx, companyId: string, name: string, excludeId?: string) {
  const existing = await tx.role.findFirst({
    where: { companyId, name: { equals: name, mode: "insensitive" }, ...(excludeId && { id: { not: excludeId } }) },
    select: { id: true },
  });
  if (existing) throw new HttpError(409, "DUPLICATE", "Un rôle porte déjà ce nom.", [{ champ: "name", message: "Un rôle porte déjà ce nom." }]);
}

async function loadRole(tx: Tx, companyId: string, roleId: string) {
  const role = await tx.role.findFirst({
    where: { id: roleId, companyId },
    include: { permissions: { select: { permission: true, scope: true } } },
  });
  if (!role) throw notFound();
  return role;
}

/** Les utilisateurs du rôle verront le changement dès leur requête suivante. */
async function bumpRoleUsers(tx: Tx, roleId: string) {
  await tx.user.updateMany({ where: { roles: { some: { roleId } } }, data: { permissionsVersion: { increment: 1 } } });
}

async function replacePermissions(tx: Tx, roleId: string, permissions: ScopedPermission[]) {
  await tx.rolePermission.deleteMany({ where: { roleId } });
  if (permissions.length > 0) {
    await tx.rolePermission.createMany({
      data: permissions.map((p) => ({ roleId, permission: p.code, scope: toDbScope(p.scope) })),
    });
  }
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

export async function listRoles(auth: AuthContext) {
  const roles = await prisma.role.findMany({
    where: { companyId: auth.companyId },
    orderBy: [{ isSystem: "desc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      description: true,
      isSystem: true,
      isActive: true,
      createdAt: true,
      _count: { select: { permissions: true, users: { where: { user: { status: { not: "ARCHIVED" } } } } } },
    },
  });
  return roles.map(({ _count, ...role }) => ({
    ...role,
    usersCount: _count.users,
    permissionsCount: role.isSystem ? PERMISSION_CODES.length : _count.permissions,
  }));
}

export async function getRole(auth: AuthContext, roleId: string) {
  const role = await prisma.role.findFirst({
    where: { id: roleId, companyId: auth.companyId },
    select: {
      id: true,
      name: true,
      description: true,
      isSystem: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      permissions: { select: { permission: true, scope: true } },
      users: {
        where: { user: { status: { not: "ARCHIVED" } } },
        select: { user: { select: { id: true, fullName: true, username: true, status: true } } },
      },
    },
  });
  if (!role) throw notFound();
  const { permissions, users, ...rest } = role;
  return {
    ...rest,
    permissions: rest.isSystem ? ALL_PERMISSIONS : toScoped(permissions),
    users: users.map(({ user }) => user).sort((a, b) => a.fullName.localeCompare(b.fullName, "fr")),
  };
}

export function listTemplates() {
  return ROLE_TEMPLATES;
}

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------

export async function createRole(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = createRoleSchema.parse(rawInput);
  assertCanGrant(auth, input.permissions);

  const roleId = await prisma.$transaction(async (tx) => {
    await nameTaken(tx, auth.companyId, input.name);
    const role = await tx.role.create({
      data: { companyId: auth.companyId, name: input.name, description: input.description ?? null },
      select: { id: true },
    });
    await replacePermissions(tx, role.id, input.permissions);
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "role.create",
        entityType: "Role",
        entityId: role.id,
        after: { name: input.name, description: input.description ?? null, permissions: auditPerms(input.permissions) },
        meta,
      },
      tx,
    );
    return role.id;
  }, TX_OPTIONS);

  return getRole(auth, roleId);
}

export async function updateRole(auth: AuthContext, roleId: string, rawInput: unknown, meta: RequestMeta) {
  const input = updateRoleSchema.parse(rawInput);

  await prisma.$transaction(async (tx) => {
    const role = await loadRole(tx, auth.companyId, roleId);
    if (role.isSystem && (input.name !== undefined || input.isActive === false)) {
      throw systemProtected("Le rôle « Administrateur général » ne peut être ni renommé ni désactivé.");
    }
    if (input.name !== undefined) await nameTaken(tx, auth.companyId, input.name, roleId);

    const before = { name: role.name, description: role.description, isActive: role.isActive };
    const after = {
      name: input.name ?? role.name,
      description: input.description !== undefined ? input.description : role.description,
      isActive: input.isActive ?? role.isActive,
    };
    const changed = (Object.keys(before) as (keyof typeof before)[]).filter((k) => before[k] !== after[k]);
    if (changed.length === 0) return;

    // Réactiver un rôle redonne ses permissions à ses utilisateurs : même règle que pour les accorder.
    if (!role.isActive && after.isActive) assertCanGrant(auth, toScoped(role.permissions));

    await tx.role.update({ where: { id: roleId }, data: after });
    if (before.isActive !== after.isActive) await bumpRoleUsers(tx, roleId);
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "role.update",
        entityType: "Role",
        entityId: roleId,
        before: Object.fromEntries(changed.map((k) => [k, before[k]])),
        after: Object.fromEntries(changed.map((k) => [k, after[k]])),
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);

  return getRole(auth, roleId);
}

export async function setRolePermissions(auth: AuthContext, roleId: string, rawInput: unknown, meta: RequestMeta) {
  const input = setRolePermissionsSchema.parse(rawInput);

  await prisma.$transaction(async (tx) => {
    const role = await loadRole(tx, auth.companyId, roleId);
    if (role.isSystem) {
      throw systemProtected("Le rôle « Administrateur général » a toujours toutes les permissions : il ne peut pas être restreint.");
    }
    const before = toScoped(role.permissions);
    const beforeMap = new Map<PermissionCode, DataScope>(before.map((p) => [p.code, p.scope]));
    assertCanGrant(auth, grantedOrWidened(beforeMap, input.permissions));

    await replacePermissions(tx, roleId, input.permissions);
    await bumpRoleUsers(tx, roleId);
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "role.permissions_changed",
        entityType: "Role",
        entityId: roleId,
        before: { permissions: auditPerms(before) },
        after: { permissions: auditPerms(input.permissions) },
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);

  return getRole(auth, roleId);
}

export async function deleteRole(auth: AuthContext, roleId: string, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const role = await loadRole(tx, auth.companyId, roleId);
    if (role.isSystem) throw systemProtected("Le rôle « Administrateur général » ne peut pas être supprimé.");

    const usersCount = await tx.userRole.count({ where: { roleId } });
    if (usersCount > 0) {
      throw new HttpError(
        409,
        "ROLE_IN_USE",
        `Ce rôle est attribué à ${usersCount} utilisateur${usersCount > 1 ? "s" : ""} (y compris archivés) : retirez-le d'abord, ou désactivez-le.`,
      );
    }

    await tx.role.delete({ where: { id: roleId } });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "role.delete",
        entityType: "Role",
        entityId: roleId,
        before: { name: role.name, description: role.description, permissions: auditPerms(toScoped(role.permissions)) },
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);
}

function auditPerms(permissions: readonly ScopedPermission[]) {
  return [...permissions].sort((a, b) => a.code.localeCompare(b.code)).map((p) => `${p.code}:${p.scope}`);
}
