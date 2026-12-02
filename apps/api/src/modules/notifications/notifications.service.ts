import { NOTIFICATION_TYPES, notificationListSchema, notificationReadSchema, type NotificationItem, type NotificationType } from "@micka/shared";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";

/** Notifications de l'utilisateur connecté : chacun ne voit et ne marque que les siennes. */

const label = (type: string) => NOTIFICATION_TYPES[type as NotificationType] ?? type;

export async function listNotifications(auth: AuthContext, rawQuery: unknown) {
  const query = notificationListSchema.parse(rawQuery);
  const where = { userId: auth.userId, ...(query.etat === "non_lues" && { readAt: null }) };
  const [rows, total, unread] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId: auth.userId, readAt: null } }),
  ]);
  const items: NotificationItem[] = rows.map((n) => ({
    id: n.id,
    type: n.type as NotificationType,
    typeLabel: label(n.type),
    title: n.title,
    body: n.body,
    link: n.link,
    read: n.readAt !== null,
    createdAt: n.createdAt.toISOString(),
  }));
  return { items, total, unread, page: query.page, pageSize: query.pageSize, pageCount: Math.max(1, Math.ceil(total / query.pageSize)) };
}

export async function unreadCount(auth: AuthContext) {
  return { unread: await prisma.notification.count({ where: { userId: auth.userId, readAt: null } }) };
}

/** Marque comme lues les notifications indiquées, ou toutes celles de l'utilisateur. */
export async function markRead(auth: AuthContext, rawInput: unknown) {
  const input = notificationReadSchema.parse(rawInput ?? {});
  const { count } = await prisma.notification.updateMany({
    where: { userId: auth.userId, readAt: null, ...(input.ids && { id: { in: input.ids } }) },
    data: { readAt: new Date() },
  });
  return { updated: count, ...(await unreadCount(auth)) };
}
