import type { NotificationType, PermissionCode } from "@micka/shared";
import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "./prisma.js";
import { kickPush } from "./push.js";

/**
 * Notifications (section 4.10). Elles sont créées DANS la transaction de l'opération qui les déclenche :
 * si l'opération échoue, aucune notification n'est envoyée.
 *
 * Destinataires : utilisateurs actifs de l'entreprise qui ont la permission indiquée (rôles actifs et
 * autorisations individuelles, comme les permissions effectives), les administrateurs généraux, ou une
 * liste précise. L'auteur de l'opération n'est pas notifié de sa propre action (sauf alertes de stock).
 */

type Db = Prisma.TransactionClient | typeof prisma;

export interface NotifyInput {
  companyId: string;
  type: NotificationType;
  title: string;
  body?: string | null;
  /** Page de l'application à ouvrir. */
  link?: string | null;
  /** Anti-doublon : un destinataire qui a déjà une notification non lue de même clé n'en reçoit pas d'autre. */
  key?: string | null;
  data?: Prisma.InputJsonValue;
  to: {
    permission?: PermissionCode;
    /** Administrateurs généraux (rôle système). */
    admins?: boolean;
    userIds?: (string | null | undefined)[];
  };
  /** Auteur de l'opération : pas notifié de sa propre action. */
  excludeUserId?: string | null;
}

/** Utilisateurs actifs ayant la permission (ou administrateurs généraux). */
async function usersWith(db: Db, companyId: string, permission: PermissionCode | null): Promise<string[]> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT u."id" FROM "users" u
    WHERE u."companyId" = ${companyId}::uuid AND u."status" = 'ACTIVE'
      AND (
        EXISTS (SELECT 1 FROM "user_roles" ur JOIN "roles" r ON r."id" = ur."roleId" WHERE ur."userId" = u."id" AND r."isActive" AND r."isSystem")
        ${
          permission
            ? Prisma.sql`OR (
          (
            EXISTS (SELECT 1 FROM "user_roles" ur JOIN "roles" r ON r."id" = ur."roleId" JOIN "role_permissions" rp ON rp."roleId" = r."id"
                    WHERE ur."userId" = u."id" AND r."isActive" AND rp."permission" = ${permission})
            OR EXISTS (SELECT 1 FROM "user_permission_overrides" o WHERE o."userId" = u."id" AND o."permission" = ${permission} AND o."granted")
          )
          AND NOT EXISTS (SELECT 1 FROM "user_permission_overrides" o WHERE o."userId" = u."id" AND o."permission" = ${permission} AND NOT o."granted")
        )`
            : Prisma.empty
        }
      )`;
  return rows.map((r) => r.id);
}

export async function notify(db: Db, input: NotifyInput): Promise<number> {
  const ids = new Set<string>();
  if (input.to.permission) for (const id of await usersWith(db, input.companyId, input.to.permission)) ids.add(id);
  if (input.to.admins) for (const id of await usersWith(db, input.companyId, null)) ids.add(id);
  if (input.to.userIds?.length) {
    const listed = input.to.userIds.filter((v): v is string => !!v);
    const active = await db.user.findMany({ where: { id: { in: listed }, companyId: input.companyId, status: "ACTIVE" }, select: { id: true } });
    for (const u of active) ids.add(u.id);
  }
  if (input.excludeUserId) ids.delete(input.excludeUserId);
  if (ids.size === 0) return 0;

  let recipients = [...ids];
  if (input.key) {
    const pending = await db.notification.findMany({ where: { key: input.key, readAt: null, userId: { in: recipients } }, select: { userId: true } });
    const already = new Set(pending.map((p) => p.userId));
    recipients = recipients.filter((id) => !already.has(id));
    if (recipients.length === 0) return 0;
  }

  await db.notification.createMany({
    data: recipients.map((userId) => ({
      userId,
      type: input.type,
      title: input.title.slice(0, 200),
      body: input.body ?? null,
      link: input.link ?? null,
      key: input.key ?? null,
      ...(input.data !== undefined && { data: input.data }),
    })),
  });
  // Le push part après la validation de la transaction (voir lib/push.ts).
  kickPush();
  return recipients.length;
}

/** Nettoyage : notifications lues depuis plus de 90 jours (le journal d'audit garde la trace des opérations). */
export async function purgeOldNotifications(db: Db = prisma, now = new Date()): Promise<number> {
  const limit = new Date(now.getTime() - 90 * 86_400_000);
  const { count } = await db.notification.deleteMany({ where: { readAt: { lt: limit } } });
  return count;
}
