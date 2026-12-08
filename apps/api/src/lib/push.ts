import { env } from "../config/env.js";
import { logger } from "./logger.js";
import { prisma } from "./prisma.js";
import { reportError } from "./sentry.js";

/**
 * Notifications push (application mobile), par le service d'Expo (qui passe par FCM pour Android).
 *
 * Les notifications sont créées dans la transaction de l'opération ; le push n'est envoyé qu'APRÈS, par
 * cette tâche, qui lit les notifications enregistrées et non encore traitées (pushedAt null) : une
 * opération annulée n'envoie donc jamais de push. Destinataires : appareils dont la session est ouverte
 * et le compte actif. Un échec d'envoi n'affecte jamais la notification elle-même (visible dans la cloche).
 */

export interface PushMessage {
  to: string;
  title: string;
  body?: string;
  data: Record<string, unknown>;
  sound: "default";
  priority: "high";
  channelId: string;
}

/** Réponse d'Expo pour un message : "ok", ou "error" avec le code (DeviceNotRegistered = jeton à oublier). */
export interface PushTicket {
  status: "ok" | "error";
  message?: string;
  details?: { error?: string };
}

export type PushTransport = (messages: PushMessage[]) => Promise<PushTicket[]>;

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
/** Au-delà, une notification n'est plus envoyée en push (serveur arrêté, panne réseau prolongée). */
const MAX_AGE_MS = 15 * 60_000;
const BATCH = 100;

const expoTransport: PushTransport = async (messages) => {
  const res = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "Accept-Encoding": "gzip, deflate" },
    body: JSON.stringify(messages),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Service de notifications Expo : HTTP ${res.status}`);
  const json = (await res.json()) as { data?: PushTicket[] };
  return json.data ?? [];
};

let transport: PushTransport = expoTransport;

/** Tests : remplace l'envoi réel (aucun appel réseau). */
export function setPushTransport(t: PushTransport | null) {
  transport = t ?? expoTransport;
}

/**
 * Envoie les notifications en attente. Renvoie le nombre de messages push envoyés.
 * Une notification sans appareil est marquée traitée ; en cas de panne du service, elle reste en attente
 * et sera retentée au passage suivant (dans la limite de MAX_AGE_MS).
 */
export async function sendPendingPushes(now = new Date()): Promise<number> {
  let sent = 0;
  for (;;) {
    const pending = await prisma.notification.findMany({
      where: { pushedAt: null, createdAt: { gt: new Date(now.getTime() - MAX_AGE_MS) } },
      orderBy: { createdAt: "asc" },
      take: BATCH,
      select: { id: true, userId: true, type: true, title: true, body: true, link: true },
    });
    if (pending.length === 0) break;

    const devices = await prisma.pushDevice.findMany({
      where: {
        userId: { in: [...new Set(pending.map((n) => n.userId))] },
        session: { revokedAt: null, expiresAt: { gt: now } },
        user: { status: "ACTIVE" },
      },
      select: { token: true, userId: true },
    });
    const byUser = new Map<string, string[]>();
    for (const d of devices) byUser.set(d.userId, [...(byUser.get(d.userId) ?? []), d.token]);

    // Badge de l'icône : nombre de notifications non lues de chaque destinataire.
    const unread = new Map<string, number>();
    if (devices.length > 0) {
      const counts = await prisma.notification.groupBy({
        by: ["userId"],
        where: { userId: { in: [...byUser.keys()] }, readAt: null },
        _count: { _all: true },
      });
      for (const c of counts) unread.set(c.userId, c._count._all);
    }

    const messages: PushMessage[] = [];
    for (const n of pending) {
      for (const to of byUser.get(n.userId) ?? []) {
        messages.push({
          to,
          title: n.title,
          ...(n.body && { body: n.body }),
          data: { notificationId: n.id, type: n.type, link: n.link, badge: unread.get(n.userId) ?? 0 },
          sound: "default",
          priority: "high",
          channelId: "default",
        });
      }
    }

    if (messages.length > 0) {
      const forgotten: string[] = [];
      for (let i = 0; i < messages.length; i += BATCH) {
        const chunk = messages.slice(i, i + BATCH);
        // Une panne du service interrompt le passage : les notifications restent en attente.
        const tickets = await transport(chunk);
        tickets.forEach((t, j) => {
          if (t.status === "error") {
            if (t.details?.error === "DeviceNotRegistered") forgotten.push(chunk[j]!.to);
            else logger.warn({ error: t.details?.error, message: t.message }, "Notification push refusée");
          }
        });
        sent += chunk.length;
      }
      if (forgotten.length > 0) await prisma.pushDevice.deleteMany({ where: { token: { in: forgotten } } });
    }

    await prisma.notification.updateMany({ where: { id: { in: pending.map((n) => n.id) } }, data: { pushedAt: now } });
    if (pending.length < BATCH) break;
  }
  return sent;
}

// ---------------------------------------------------------------------------
// Tâche de fond
// ---------------------------------------------------------------------------

let running = false;
let again = false;
let started = false;
let kickTimer: NodeJS.Timeout | null = null;

async function tick() {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    do {
      again = false;
      const n = await sendPendingPushes();
      if (n > 0) logger.debug(`Notifications push : ${n} message(s) envoyé(s).`);
    } while (again);
  } catch (err) {
    logger.error({ err }, "Notifications push : échec de l'envoi");
    reportError(err, { source: "notifications push" });
  } finally {
    running = false;
  }
}

/**
 * Demande un envoi rapide (appelé après la création de notifications). Le délai laisse à la transaction
 * de l'opération le temps d'être validée ; le passage périodique rattrape les transactions plus longues.
 * Sans effet tant que la tâche n'est pas démarrée (tests).
 */
export function kickPush() {
  if (!started || kickTimer) return;
  kickTimer = setTimeout(() => {
    kickTimer = null;
    void tick();
  }, 2_000);
  kickTimer.unref();
}

/** Tâche de fond du serveur : un passage toutes les 30 secondes, plus un passage rapide après chaque notification. */
export function startPushJob(): () => void {
  if (env.NODE_ENV === "test") return () => {};
  started = true;
  void tick();
  const timer = setInterval(() => void tick(), 30_000);
  timer.unref();
  return () => {
    started = false;
    clearInterval(timer);
    if (kickTimer) clearTimeout(kickTimer);
  };
}
