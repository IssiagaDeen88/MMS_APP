import {
  createUserSchema,
  isPermissionCode,
  listUsersQuerySchema,
  paginationSchema,
  resolveScopedPermissions,
  setUserOverridesSchema,
  setUserRolesSchema,
  updateUserSchema,
  widestScope,
  type DataScope,
  type PermissionCode,
  type ScopedPermission,
} from "@micka/shared";
import type { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { generateTemporaryPassword, hashPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";
import { computeEffectivePermissions, toDataScope, toDbScope } from "../auth/permissions.service.js";
import {
  assertCanGrant,
  assertNotLastAdmin,
  assertSystemAdmin,
  grantedOrWidened,
  userIsSystemAdmin,
} from "./access-rules.js";

type Tx = Prisma.TransactionClient;

// ---------------------------------------------------------------------------
// Sélections et mises en forme
// ---------------------------------------------------------------------------

const userSummarySelect = {
  id: true,
  fullName: true,
  username: true,
  email: true,
  phone: true,
  status: true,
  mustChangePassword: true,
  lockedUntil: true,
  lastLoginAt: true,
  createdAt: true,
  branch: { select: { id: true, name: true } },
  roles: { select: { role: { select: { id: true, name: true, isSystem: true, isActive: true } } } },
} satisfies Prisma.UserSelect;

type UserSummaryRow = Prisma.UserGetPayload<{ select: typeof userSummarySelect }>;

function toUserSummary(user: UserSummaryRow) {
  const { roles, lockedUntil, ...rest } = user;
  return {
    ...rest,
    locked: !!lockedUntil && lockedUntil > new Date(),
    lockedUntil,
    roles: roles.map(({ role }) => role).sort((a, b) => a.name.localeCompare(b.name, "fr")),
  };
}

const notFound = () => new HttpError(404, "USER_NOT_FOUND", "Utilisateur introuvable.");

// ---------------------------------------------------------------------------
// Contrôles communs
// ---------------------------------------------------------------------------

interface Target {
  id: string;
  companyId: string;
  status: "ACTIVE" | "DISABLED" | "ARCHIVED";
  isSystemAdmin: boolean;
}

/** Utilisateur de la même entreprise, que l'utilisateur connecté a le droit de gérer. */
async function loadTarget(tx: Tx, auth: AuthContext, userId: string): Promise<Target> {
  const user = await tx.user.findFirst({
    where: { id: userId, companyId: auth.companyId },
    select: { id: true, companyId: true, status: true },
  });
  if (!user) throw notFound();
  const isSystemAdmin = await userIsSystemAdmin(tx, user.id);
  if (isSystemAdmin && !auth.isSystemAdmin) {
    throw new HttpError(403, "SYSTEM_ADMIN_REQUIRED", "Seul un Administrateur général peut modifier le compte d'un administrateur.");
  }
  return { ...user, isSystemAdmin };
}

function assertNotArchived(target: Target) {
  if (target.status === "ARCHIVED") {
    throw new HttpError(409, "USER_ARCHIVED", "Ce compte est archivé. Réactivez-le avant de le modifier.");
  }
}

function assertNotSelf(auth: AuthContext, userId: string, message: string) {
  if (auth.userId === userId) throw new HttpError(400, "SELF_ACTION", message);
}

/**
 * Identifiant, e-mail et téléphone uniques. L'identifiant ne doit pas non plus être l'e-mail
 * d'un autre utilisateur (et inversement) : la connexion accepte l'un ou l'autre.
 */
async function assertIdentityAvailable(
  tx: Tx,
  fields: { username?: string | undefined; email?: string | null | undefined; phone?: string | null | undefined },
  excludeUserId?: string,
) {
  const notSelf = excludeUserId ? { id: { not: excludeUserId } } : {};
  const conflicts: { champ: string; message: string }[] = [];

  if (fields.username) {
    const taken = await tx.user.findFirst({
      where: { ...notSelf, OR: [{ username: fields.username }, { email: fields.username }] },
      select: { id: true },
    });
    if (taken) conflicts.push({ champ: "username", message: "Cet identifiant est déjà utilisé." });
  }
  if (fields.email) {
    const taken = await tx.user.findFirst({
      where: { ...notSelf, OR: [{ email: fields.email }, { username: fields.email }] },
      select: { id: true },
    });
    if (taken) conflicts.push({ champ: "email", message: "Cette adresse e-mail est déjà utilisée." });
  }
  if (fields.phone) {
    const taken = await tx.user.findFirst({ where: { ...notSelf, phone: fields.phone }, select: { id: true } });
    if (taken) conflicts.push({ champ: "phone", message: "Ce numéro de téléphone est déjà utilisé." });
  }

  if (conflicts.length > 0) {
    throw new HttpError(409, "DUPLICATE", conflicts.map((c) => c.message).join(" "), conflicts);
  }
}

async function assertBranch(tx: Tx, companyId: string, branchId: string | null | undefined) {
  if (!branchId) return;
  const branch = await tx.branch.findFirst({ where: { id: branchId, companyId }, select: { isActive: true } });
  if (!branch) throw new HttpError(400, "INVALID_BRANCH", "Agence introuvable.");
  if (!branch.isActive) throw new HttpError(400, "INVALID_BRANCH", "Cette agence est désactivée.");
}

interface LoadedRole {
  id: string;
  name: string;
  isSystem: boolean;
  permissions: ScopedPermission[];
}

async function loadRoles(tx: Tx, companyId: string, roleIds: string[]): Promise<LoadedRole[]> {
  const roles = await tx.role.findMany({
    where: { id: { in: roleIds }, companyId },
    select: { id: true, name: true, isSystem: true, isActive: true, permissions: { select: { permission: true, scope: true } } },
  });
  if (roles.length !== roleIds.length) throw new HttpError(400, "INVALID_ROLE", "Un des rôles choisis est introuvable.");
  const inactive = roles.find((r) => !r.isActive);
  if (inactive) throw new HttpError(400, "INVALID_ROLE", `Le rôle « ${inactive.name} » est désactivé.`);
  return roles.map((r) => ({
    id: r.id,
    name: r.name,
    isSystem: r.isSystem,
    permissions: r.permissions
      .filter((p) => isPermissionCode(p.permission))
      .map((p) => ({ code: p.permission as PermissionCode, scope: toDataScope(p.scope) })),
  }));
}

/** Permissions cumulées d'un ensemble de rôles (périmètre le plus large). */
function mergeRolePermissions(roles: LoadedRole[]): Map<PermissionCode, DataScope> {
  const merged = new Map<PermissionCode, DataScope>();
  for (const role of roles) {
    for (const { code, scope } of role.permissions) {
      const current = merged.get(code);
      merged.set(code, current ? widestScope(current, scope) : scope);
    }
  }
  return merged;
}

const asScoped = (map: ReadonlyMap<PermissionCode, DataScope>): ScopedPermission[] =>
  [...map].map(([code, scope]) => ({ code, scope }));

async function revokeAllSessions(tx: Tx, userId: string) {
  await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

export async function listUsers(auth: AuthContext, rawQuery: unknown) {
  const query = listUsersQuerySchema.parse(rawQuery);
  const where: Prisma.UserWhereInput = {
    companyId: auth.companyId,
    ...(query.status ? { status: query.status } : !query.includeArchived && { status: { not: "ARCHIVED" } }),
    ...(query.roleId && { roles: { some: { roleId: query.roleId } } }),
    ...(query.branchId && { branchId: query.branchId }),
    ...(query.q && {
      OR: [
        { fullName: { contains: query.q, mode: "insensitive" } },
        { username: { contains: query.q, mode: "insensitive" } },
        { email: { contains: query.q, mode: "insensitive" } },
        { phone: { contains: query.q.replace(/\s/g, "") } },
      ],
    }),
  };

  const [rows, total] = await Promise.all([
    prisma.user.findMany({ where, select: userSummarySelect, orderBy: { fullName: "asc" }, ...toSkipTake(query) }),
    prisma.user.count({ where }),
  ]);
  return toPage(rows.map(toUserSummary), total, query);
}

export async function getUser(auth: AuthContext, userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, companyId: auth.companyId },
    select: {
      ...userSummarySelect,
      failedLoginCount: true,
      updatedAt: true,
      createdById: true,
      permissionOverrides: { select: { permission: true, granted: true, scope: true }, orderBy: { permission: "asc" } },
      _count: { select: { sessions: { where: { revokedAt: null, expiresAt: { gt: new Date() } } } } },
    },
  });
  if (!user) throw notFound();

  const [effective, createdBy] = await Promise.all([
    computeEffectivePermissions(user.id),
    user.createdById
      ? prisma.user.findUnique({ where: { id: user.createdById }, select: { id: true, fullName: true } })
      : null,
  ]);

  const { permissionOverrides, _count, createdById: _createdById, failedLoginCount, updatedAt, ...summary } = user;
  return {
    ...toUserSummary(summary),
    failedLoginCount,
    updatedAt,
    createdBy,
    activeSessions: _count.sessions,
    isSystemAdmin: effective.isSystemAdmin,
    overrides: permissionOverrides.map((o) => ({
      code: o.permission,
      granted: o.granted,
      scope: o.scope ? toDataScope(o.scope) : null,
    })),
    effectivePermissions: [...effective.scopes]
      .map(([code, scope]) => ({ code, scope }))
      .sort((a, b) => a.code.localeCompare(b.code)),
  };
}

/** Historique des actions réalisées par l'utilisateur (journal d'audit). */
export async function getUserActivity(auth: AuthContext, userId: string, rawQuery: unknown) {
  const query = paginationSchema.parse(rawQuery);
  const exists = await prisma.user.count({ where: { id: userId, companyId: auth.companyId } });
  if (!exists) throw notFound();

  const where = { companyId: auth.companyId, userId };
  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      select: { id: true, action: true, entityType: true, entityId: true, ipAddress: true, createdAt: true },
      ...toSkipTake(query),
    }),
    prisma.auditLog.count({ where }),
  ]);
  return toPage(rows, total, query);
}

// ---------------------------------------------------------------------------
// Création et modification
// ---------------------------------------------------------------------------

export async function createUser(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = createUserSchema.parse(rawInput);
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  const userId = await prisma.$transaction(async (tx) => {
    await assertIdentityAvailable(tx, input);
    await assertBranch(tx, auth.companyId, input.branchId);
    const roles = await loadRoles(tx, auth.companyId, input.roleIds);
    if (roles.some((r) => r.isSystem)) {
      assertSystemAdmin(auth, "Seul un Administrateur général peut attribuer le rôle « Administrateur général ».");
    }
    assertCanGrant(auth, asScoped(mergeRolePermissions(roles)));

    const user = await tx.user.create({
      data: {
        companyId: auth.companyId,
        branchId: input.branchId ?? null,
        fullName: input.fullName,
        username: input.username,
        email: input.email ?? null,
        phone: input.phone ?? null,
        passwordHash,
        mustChangePassword: true,
        createdById: auth.userId,
        roles: { create: roles.map((r) => ({ roleId: r.id, assignedById: auth.userId })) },
      },
      select: { id: true },
    });

    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "user.create",
        entityType: "User",
        entityId: user.id,
        after: {
          fullName: input.fullName,
          username: input.username,
          email: input.email ?? null,
          phone: input.phone ?? null,
          branchId: input.branchId ?? null,
          roles: roles.map((r) => r.name),
        },
        meta,
      },
      tx,
    );
    return user.id;
  }, TX_OPTIONS);

  return { user: await getUser(auth, userId), temporaryPassword };
}

export async function updateUser(auth: AuthContext, userId: string, rawInput: unknown, meta: RequestMeta) {
  const input: z.output<typeof updateUserSchema> = updateUserSchema.parse(rawInput);

  await prisma.$transaction(async (tx) => {
    const target = await loadTarget(tx, auth, userId);
    assertNotArchived(target);
    await assertIdentityAvailable(tx, input, userId);
    if (input.branchId !== undefined) await assertBranch(tx, auth.companyId, input.branchId);

    const before = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { fullName: true, username: true, email: true, phone: true, branchId: true },
    });
    const data = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) as Prisma.UserUncheckedUpdateInput;
    const changed = Object.keys(data).filter(
      (key) => (before as Record<string, unknown>)[key] !== (data as Record<string, unknown>)[key],
    );
    if (changed.length === 0) return;

    await tx.user.update({ where: { id: userId }, data });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "user.update",
        entityType: "User",
        entityId: userId,
        before: Object.fromEntries(changed.map((k) => [k, (before as Record<string, unknown>)[k] ?? null])) as Prisma.InputJsonObject,
        after: Object.fromEntries(changed.map((k) => [k, (data as Record<string, unknown>)[k] ?? null])) as Prisma.InputJsonObject,
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);

  return getUser(auth, userId);
}

export async function setUserRoles(auth: AuthContext, userId: string, rawInput: unknown, meta: RequestMeta) {
  const input = setUserRolesSchema.parse(rawInput);

  await prisma.$transaction(async (tx) => {
    const target = await loadTarget(tx, auth, userId);
    assertNotArchived(target);

    const currentIds = (await tx.userRole.findMany({ where: { userId }, select: { roleId: true } })).map((r) => r.roleId);
    const [current, next] = await Promise.all([
      currentIds.length ? loadRolesForDiff(tx, auth.companyId, currentIds) : Promise.resolve([]),
      loadRoles(tx, auth.companyId, input.roleIds),
    ]);

    const hadSystem = current.some((r) => r.isSystem);
    const hasSystem = next.some((r) => r.isSystem);
    if (hadSystem !== hasSystem) {
      assertSystemAdmin(auth, "Seul un Administrateur général peut attribuer ou retirer le rôle « Administrateur général ».");
    }
    if (hadSystem && !hasSystem) {
      assertNotSelf(auth, userId, "Vous ne pouvez pas retirer votre propre rôle d'Administrateur général.");
      if (target.status === "ACTIVE") await assertNotLastAdmin(tx, auth.companyId, userId);
    }
    assertCanGrant(auth, grantedOrWidened(mergeRolePermissions(current), asScoped(mergeRolePermissions(next))));

    const sameSet = currentIds.length === next.length && next.every((r) => currentIds.includes(r.id));
    if (sameSet) return;

    await tx.userRole.deleteMany({ where: { userId } });
    await tx.userRole.createMany({ data: next.map((r) => ({ userId, roleId: r.id, assignedById: auth.userId })) });
    await tx.user.update({ where: { id: userId }, data: { permissionsVersion: { increment: 1 } } });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "user.roles_changed",
        entityType: "User",
        entityId: userId,
        before: { roles: current.map((r) => r.name).sort() },
        after: { roles: next.map((r) => r.name).sort() },
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);

  return getUser(auth, userId);
}

/** Rôles actuels (y compris désactivés) pour comparer avant / après. */
async function loadRolesForDiff(tx: Tx, companyId: string, roleIds: string[]): Promise<LoadedRole[]> {
  const roles = await tx.role.findMany({
    where: { id: { in: roleIds }, companyId },
    select: { id: true, name: true, isSystem: true, isActive: true, permissions: { select: { permission: true, scope: true } } },
  });
  return roles.map((r) => ({
    id: r.id,
    name: r.name,
    isSystem: r.isSystem && r.isActive,
    permissions: r.isActive
      ? r.permissions
          .filter((p) => isPermissionCode(p.permission))
          .map((p) => ({ code: p.permission as PermissionCode, scope: toDataScope(p.scope) }))
      : [],
  }));
}

export async function setUserOverrides(auth: AuthContext, userId: string, rawInput: unknown, meta: RequestMeta) {
  const input = setUserOverridesSchema.parse(rawInput);

  await prisma.$transaction(async (tx) => {
    const target = await loadTarget(tx, auth, userId);
    assertNotArchived(target);

    const currentOverrides = await tx.userPermissionOverride.findMany({
      where: { userId },
      select: { permission: true, granted: true, scope: true },
    });
    const currentRoleIds = (await tx.userRole.findMany({ where: { userId }, select: { roleId: true } })).map((r) => r.roleId);
    const roles = currentRoleIds.length ? await loadRolesForDiff(tx, auth.companyId, currentRoleIds) : [];

    // Permissions effectives avant / après (hors rôle système, qui a déjà tout).
    const rolePerms = roles.map((r) => r.permissions);
    const before = resolveScopedPermissions(
      rolePerms,
      currentOverrides
        .filter((o) => isPermissionCode(o.permission))
        .map((o) => ({ code: o.permission as PermissionCode, granted: o.granted, scope: o.scope ? toDataScope(o.scope) : null })),
    );
    const after = resolveScopedPermissions(rolePerms, input.overrides);
    assertCanGrant(auth, grantedOrWidened(before, asScoped(after)));

    await tx.userPermissionOverride.deleteMany({ where: { userId } });
    if (input.overrides.length > 0) {
      await tx.userPermissionOverride.createMany({
        data: input.overrides.map((o) => ({
          userId,
          permission: o.code,
          granted: o.granted,
          scope: o.scope ? toDbScope(o.scope) : null,
          createdById: auth.userId,
        })),
      });
    }
    await tx.user.update({ where: { id: userId }, data: { permissionsVersion: { increment: 1 } } });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "user.permissions_changed",
        entityType: "User",
        entityId: userId,
        before: {
          autorisations: currentOverrides.map((o) => ({
            code: o.permission,
            granted: o.granted,
            scope: o.scope ? toDataScope(o.scope) : null,
          })),
        },
        after: { autorisations: input.overrides.map((o) => ({ code: o.code, granted: o.granted, scope: o.scope ?? null })) },
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);

  return getUser(auth, userId);
}

// ---------------------------------------------------------------------------
// Mot de passe et statut
// ---------------------------------------------------------------------------

export async function resetUserPassword(auth: AuthContext, userId: string, meta: RequestMeta) {
  assertNotSelf(auth, userId, "Pour votre propre compte, utilisez « Changer mon mot de passe ».");
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  await prisma.$transaction(async (tx) => {
    const target = await loadTarget(tx, auth, userId);
    assertNotArchived(target);
    await tx.user.update({
      where: { id: userId },
      data: { passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null },
    });
    await revokeAllSessions(tx, userId);
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "user.password_reset",
        entityType: "User",
        entityId: userId,
        after: { changementObligatoire: true, sessionsFermees: true },
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);

  return { temporaryPassword };
}

type StatusAction = "disable" | "enable" | "archive";

const STATUS_CHANGES: Record<StatusAction, { status: "ACTIVE" | "DISABLED" | "ARCHIVED"; audit: string }> = {
  disable: { status: "DISABLED", audit: "user.disabled" },
  enable: { status: "ACTIVE", audit: "user.enabled" },
  archive: { status: "ARCHIVED", audit: "user.archived" },
};

export async function changeUserStatus(auth: AuthContext, userId: string, action: StatusAction, meta: RequestMeta) {
  if (action !== "enable") {
    assertNotSelf(auth, userId, "Vous ne pouvez pas désactiver ni archiver votre propre compte.");
  }
  const change = STATUS_CHANGES[action];

  await prisma.$transaction(async (tx) => {
    const target = await loadTarget(tx, auth, userId);
    if (target.status === change.status) return;

    if (change.status !== "ACTIVE" && target.isSystemAdmin && target.status === "ACTIVE") {
      await assertNotLastAdmin(tx, auth.companyId, userId);
    }

    await tx.user.update({
      where: { id: userId },
      data: {
        status: change.status,
        // Réactivation : on repart d'un compteur d'échecs vierge.
        ...(change.status === "ACTIVE" && { failedLoginCount: 0, lockedUntil: null }),
      },
    });
    // Désactivation / archivage : fin immédiate de toutes les sessions, Web et mobile (section 3.6).
    if (change.status !== "ACTIVE") await revokeAllSessions(tx, userId);

    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: change.audit,
        entityType: "User",
        entityId: userId,
        before: { status: target.status },
        after: { status: change.status },
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);

  return getUser(auth, userId);
}
