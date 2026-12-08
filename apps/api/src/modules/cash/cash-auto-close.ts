import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit } from "../../lib/audit.js";
import { logger } from "../../lib/logger.js";
import { notify } from "../../lib/notifications.js";
import { prisma } from "../../lib/prisma.js";
import { reportError } from "../../lib/sentry.js";
import { fromWallTime, wallTime } from "../../lib/timezone.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import { sessionTotals } from "./cash-sessions.service.js";

/**
 * Clôture automatique des caisses (journée de caisse) :
 * - chaque jour à 23 h 55 (heure de l'entreprise), toute session encore ouverte est clôturée : les ventes
 *   d'après minuit appartiennent ainsi à la journée suivante ;
 * - entre 23 h 55 et minuit, aucune caisse ne peut être ouverte ;
 * - personne n'a compté le tiroir : la session passe « à compter », un responsable saisira les montants réels.
 * Rattrapage : si le serveur était arrêté à 23 h 55, la clôture se fait au redémarrage (session ouverte un jour
 * précédent), puis à chaque minute.
 */

export const AUTO_CLOSE_TIME = { hour: 23, minute: 55 } as const;
export const AUTO_CLOSE_LABEL = "23 h 55";

/** Instant de clôture automatique de la journée de caisse où la session a été ouverte. */
export function autoCloseAt(openedAt: Date, timeZone: string): Date {
  const w = wallTime(openedAt, timeZone);
  return fromWallTime({ year: w.year, month: w.month, day: w.day, ...AUTO_CLOSE_TIME }, timeZone);
}

/** Entre 23 h 55 et minuit : la journée de caisse est terminée, on n'ouvre plus de caisse. */
export function isCashDayOver(now: Date, timeZone: string): boolean {
  const w = wallTime(now, timeZone);
  return w.hour * 60 + w.minute >= AUTO_CLOSE_TIME.hour * 60 + AUTO_CLOSE_TIME.minute;
}

/** Fuseau de l'entreprise (mis en cache quelques minutes : il ne change presque jamais). */
const tzCache = new Map<string, { tz: string; until: number }>();
export async function companyTimezone(companyId: string): Promise<string> {
  const hit = tzCache.get(companyId);
  if (hit && hit.until > Date.now()) return hit.tz;
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { timezone: true } });
  const tz = company?.timezone || "Africa/Conakry";
  tzCache.set(companyId, { tz, until: Date.now() + 5 * 60_000 });
  return tz;
}

/** La session (ouverte) a-t-elle dépassé l'heure de clôture automatique ? */
export async function isSessionExpired(session: { openedAt: Date }, companyId: string, now = new Date()): Promise<boolean> {
  return now >= autoCloseAt(session.openedAt, await companyTimezone(companyId));
}

/**
 * Clôture les sessions ouvertes qui ont dépassé leur heure de clôture automatique.
 * Le filtre limite la recherche (une entreprise, un utilisateur) ; renvoie le nombre de sessions clôturées.
 */
export async function autoCloseExpiredSessions(now = new Date(), filter: { companyId?: string; openedById?: string } = {}): Promise<number> {
  const where: Prisma.CashSessionWhereInput = {
    status: "OPEN",
    ...(filter.openedById && { openedById: filter.openedById }),
    ...(filter.companyId && { cashRegister: { branch: { companyId: filter.companyId } } }),
  };
  const open = await prisma.cashSession.findMany({
    where,
    select: { id: true, openedAt: true, cashRegister: { select: { branch: { select: { companyId: true } } } } },
  });
  let closed = 0;
  for (const s of open) {
    const companyId = s.cashRegister.branch.companyId;
    const cutoff = autoCloseAt(s.openedAt, await companyTimezone(companyId));
    if (now < cutoff) continue;
    try {
      if (await closeOne(s.id, companyId, cutoff)) closed++;
    } catch (err) {
      logger.error({ err, sessionId: s.id }, "Clôture automatique de caisse impossible");
      reportError(err, { source: "clôture automatique", companyId, sessionId: s.id });
    }
  }
  return closed;
}

async function closeOne(id: string, companyId: string, cutoff: Date): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    // Même verrou que la clôture manuelle : pas de vente ni de double clôture pendant l'opération.
    const [locked] = await tx.$queryRaw<{ status: string }[]>`SELECT "status" FROM "cash_sessions" WHERE "id" = ${id}::uuid FOR UPDATE`;
    if (!locked || locked.status !== "OPEN") return false;
    const session = await tx.cashSession.findUniqueOrThrow({
      where: { id },
      select: { openingFloat: true, cashRegister: { select: { name: true } }, openedBy: { select: { fullName: true } } },
    });
    const totals = await sessionTotals(tx, companyId, { id, openingFloat: session.openingFloat });
    await tx.cashSession.update({
      where: { id },
      data: {
        status: "CLOSED",
        autoClosed: true,
        closedAt: cutoff,
        closingNote: `Clôture automatique à ${AUTO_CLOSE_LABEL} : le comptage reste à faire par un responsable.`,
      },
    });
    await writeAudit(
      {
        companyId,
        userId: null,
        action: "cash.auto_close",
        entityType: "CashSession",
        entityId: id,
        after: { caisse: session.cashRegister.name, caissier: session.openedBy.fullName, ventes: totals.salesCount, attendu: totals.expectedTotal },
      },
      tx,
    );
    await notify(tx, {
      companyId,
      type: "cash_to_count",
      title: `Caisse à compter : ${session.cashRegister.name}`,
      body: `Session de ${session.openedBy.fullName} clôturée automatiquement à ${AUTO_CLOSE_LABEL} : comptez le tiroir et validez.`,
      link: `/ventes/sessions/${id}`,
      key: `cash_count:${id}`,
      to: { admins: true },
    });
    return true;
  }, TX_OPTIONS);
}

/** Tâche de fond du serveur : un passage au démarrage (rattrapage), puis chaque minute. */
export function startCashAutoCloseJob(): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const n = await autoCloseExpiredSessions();
      if (n > 0) logger.info(`Clôture automatique : ${n} session(s) de caisse clôturée(s).`);
    } catch (err) {
      logger.error({ err }, "Clôture automatique des caisses : échec du passage");
      reportError(err, { source: "clôture automatique" });
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
