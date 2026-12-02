import { closeCashSessionSchema, listCashSessionsQuerySchema, openCashSessionSchema, validateCashSessionSchema } from "@micka/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { notify } from "../../lib/notifications.js";
import { HttpError } from "../../lib/http-error.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";
import { formatAmount } from "../partners/partners.shared.js";
import { AUTO_CLOSE_LABEL, autoCloseExpiredSessions, companyTimezone, isCashDayOver, isSessionExpired } from "./cash-auto-close.js";

/**
 * Sessions de caisse (section 4.7) :
 * - ouverture avec un fond de caisse en espèces ; une seule session ouverte par caisse et par utilisateur
 *   (garanti aussi par des index uniques partiels en base) ;
 * - toute vente et tout encaissement sont rattachés à la session ouverte du caissier ;
 * - clôture : pour chaque mode, le caissier déclare le montant constaté ; l'écart avec l'attendu est
 *   calculé par mode. Sans écart, la session est validée d'office ; avec écart, un responsable
 *   (« Valider une clôture de caisse avec écart ») doit la valider ;
 * - clôture automatique à 23 h 55 (voir cash-auto-close.ts) : la session passe « à compter » et un
 *   responsable saisit ensuite les montants réels (countSession).
 */

type Db = Prisma.TransactionClient;

const sessionSelect = {
  id: true,
  status: true,
  openingFloat: true,
  openedAt: true,
  closedAt: true,
  validatedAt: true,
  note: true,
  closingNote: true,
  validationNote: true,
  autoClosed: true,
  cashRegister: { select: { id: true, name: true } },
  openedBy: { select: { id: true, fullName: true } },
  closedBy: { select: { id: true, fullName: true } },
  validatedById: true,
} satisfies Prisma.CashSessionSelect;

type SessionRow = Prisma.CashSessionGetPayload<{ select: typeof sessionSelect }>;

const notFound = () => new HttpError(404, "CASH_SESSION_NOT_FOUND", "Session de caisse introuvable.");

/** Session de la même entreprise (les caisses sont rattachées aux agences de l'entreprise). */
const companyWhere = (auth: AuthContext) => ({ cashRegister: { branch: { companyId: auth.companyId } } });

export interface SessionMethodLine {
  paymentMethodId: string;
  name: string;
  kind: string;
  requiresReference: boolean;
  isActive: boolean;
  /** Montants encaissés pendant la session dans ce mode. */
  received: number;
  paymentsCount: number;
  /** Montants sortis de la caisse pendant la session dans ce mode (règlements fournisseurs, dépenses). */
  paidOut: number;
  /** Transferts entre modes pendant la session : reçu − envoyé (ex. retrait Orange Money → espèces). */
  transfers: number;
  /** Fond de caisse (premier mode « espèces » seulement). */
  openingFloat: number;
  /** Montant qui devrait se trouver dans ce mode à la clôture. */
  expected: number;
  declared: number | null;
  difference: number | null;
}

/** Attendu par mode : fond de caisse (espèces) + encaissements − sorties (fournisseurs, dépenses) ± transferts de la session. */
export async function sessionTotals(db: Db, companyId: string, session: { id: string; openingFloat: bigint }) {
  // L'une après l'autre : appelée aussi dans une transaction (une requête à la fois par connexion).
  const methods = await db.paymentMethod.findMany({ where: { companyId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const received = await db.payment.groupBy({
    by: ["paymentMethodId"],
    where: { cashSessionId: session.id, cancelledAt: null },
    _sum: { amount: true },
    _count: true,
  });
  const paidOut = await db.supplierPayment.groupBy({
    by: ["paymentMethodId"],
    where: { cashSessionId: session.id, cancelledAt: null },
    _sum: { amount: true },
  });
  const expenses = await db.expense.groupBy({
    by: ["paymentMethodId"],
    where: { cashSessionId: session.id, status: "APPROVED", cancelledAt: null },
    _sum: { amount: true },
  });
  const transfersOut = await db.fundTransfer.groupBy({ by: ["fromPaymentMethodId"], where: { cashSessionId: session.id, cancelledAt: null }, _sum: { amount: true } });
  const transfersIn = await db.fundTransfer.groupBy({ by: ["toPaymentMethodId"], where: { cashSessionId: session.id, cancelledAt: null }, _sum: { amount: true } });
  const sales = await db.sale.aggregate({ where: { cashSessionId: session.id, status: { not: "CANCELLED" } }, _sum: { total: true, paidAmount: true }, _count: true });
  const counts = await db.cashSessionCount.findMany({ where: { cashSessionId: session.id } });
  const receivedBy = new Map(received.map((r) => [r.paymentMethodId, r]));
  const paidOutBy = new Map(paidOut.map((r) => [r.paymentMethodId, Number(r._sum.amount ?? 0)]));
  for (const e of expenses) paidOutBy.set(e.paymentMethodId, (paidOutBy.get(e.paymentMethodId) ?? 0) + Number(e._sum.amount ?? 0));
  const transfersBy = new Map<string, number>();
  for (const t of transfersIn) transfersBy.set(t.toPaymentMethodId, (transfersBy.get(t.toPaymentMethodId) ?? 0) + Number(t._sum.amount ?? 0));
  for (const t of transfersOut) transfersBy.set(t.fromPaymentMethodId, (transfersBy.get(t.fromPaymentMethodId) ?? 0) - Number(t._sum.amount ?? 0));
  const countBy = new Map(counts.map((c) => [c.paymentMethodId, c]));
  const firstCash = methods.find((m) => m.kind === "CASH" && m.isActive) ?? methods.find((m) => m.kind === "CASH");

  const lines: SessionMethodLine[] = methods
    // Modes actifs, et modes désactivés depuis mais utilisés pendant la session.
    .filter((m) => m.isActive || receivedBy.has(m.id) || paidOutBy.has(m.id) || transfersBy.has(m.id) || countBy.has(m.id))
    .map((m) => {
      const got = Number(receivedBy.get(m.id)?._sum.amount ?? 0);
      const out = paidOutBy.get(m.id) ?? 0;
      const moved = transfersBy.get(m.id) ?? 0;
      const float = m.id === firstCash?.id ? Number(session.openingFloat) : 0;
      const count = countBy.get(m.id);
      return {
        paymentMethodId: m.id,
        name: m.name,
        kind: m.kind,
        requiresReference: m.requiresReference,
        isActive: m.isActive,
        received: got,
        paymentsCount: receivedBy.get(m.id)?._count ?? 0,
        paidOut: out,
        transfers: moved,
        openingFloat: float,
        expected: count ? Number(count.expectedAmount) : got + float - out + moved,
        declared: count ? Number(count.declaredAmount) : null,
        difference: count ? Number(count.difference) : null,
      };
    });

  const salesTotal = Number(sales._sum.total ?? 0);
  const salesPaid = Number(sales._sum.paidAmount ?? 0);
  return {
    methods: lines,
    salesCount: sales._count,
    salesTotal,
    /** Part des ventes de la session laissée à crédit (créances clients). */
    creditTotal: salesTotal - salesPaid,
    receivedTotal: lines.reduce((s, l) => s + l.received, 0),
    paidOutTotal: lines.reduce((s, l) => s + l.paidOut, 0),
    expectedTotal: lines.reduce((s, l) => s + l.expected, 0),
    differenceTotal: counts.length ? lines.reduce((s, l) => s + (l.difference ?? 0), 0) : null,
  };
}

async function toSession(db: Db, companyId: string, row: SessionRow) {
  const totals = await sessionTotals(db, companyId, { id: row.id, openingFloat: row.openingFloat });
  const validatedBy = row.validatedById
    ? await db.user.findUnique({ where: { id: row.validatedById }, select: { id: true, fullName: true } })
    : null;
  const { validatedById: _v, ...rest } = row;
  // Clôture automatique pas encore comptée : aucun montant constaté.
  const needsCount = row.status === "CLOSED" && row.autoClosed && totals.differenceTotal === null;
  return { ...rest, openingFloat: Number(row.openingFloat), validatedBy, needsCount, ...totals };
}
export type CashSessionDto = Awaited<ReturnType<typeof toSession>>;

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

/**
 * Session ouverte de l'utilisateur connecté (ou null). Une session qui a dépassé 23 h 55 ne reçoit plus rien,
 * même si la tâche de clôture automatique n'est pas encore passée.
 */
export async function findOpenSession(db: Db, auth: AuthContext) {
  const row = await db.cashSession.findFirst({ where: { ...companyWhere(auth), openedById: auth.userId, status: "OPEN" }, select: sessionSelect });
  if (row && (await isSessionExpired(row, auth.companyId))) return null;
  return row;
}

export async function getCurrentSession(auth: AuthContext) {
  await autoCloseExpiredSessions(new Date(), { companyId: auth.companyId, openedById: auth.userId });
  const row = await findOpenSession(prisma, auth);
  return row ? toSession(prisma, auth.companyId, row) : null;
}

/** Dernière session de l'utilisateur si elle a été clôturée automatiquement (message à l'ouverture suivante). */
export async function getLastAutoClosed(auth: AuthContext) {
  const last = await prisma.cashSession.findFirst({
    where: { ...companyWhere(auth), openedById: auth.userId },
    orderBy: { openedAt: "desc" },
    select: { id: true, autoClosed: true, status: true, closedAt: true, cashRegister: { select: { name: true } } },
  });
  return last?.autoClosed && last.status !== "OPEN" ? { id: last.id, closedAt: last.closedAt, cashRegister: last.cashRegister.name } : null;
}

/** La journée de caisse est-elle terminée (entre 23 h 55 et minuit) ? */
export async function cashDayOver(auth: AuthContext, now = new Date()) {
  return isCashDayOver(now, await companyTimezone(auth.companyId));
}

export async function getSession(auth: AuthContext, id: string) {
  const row = await prisma.cashSession.findFirst({ where: { id, ...companyWhere(auth) }, select: sessionSelect });
  if (!row) throw notFound();
  if (!auth.isSystemAdmin && row.openedBy.id !== auth.userId) throw notFound();
  return toSession(prisma, auth.companyId, row);
}

export async function listSessions(auth: AuthContext, rawQuery: unknown) {
  const query = listCashSessionsQuerySchema.parse(rawQuery);
  const where: Prisma.CashSessionWhereInput = {
    ...companyWhere(auth),
    ...(query.status && { status: query.status }),
    ...(query.cashRegisterId && { cashRegisterId: query.cashRegisterId }),
    // Chacun ne voit que ses propres sessions ; seul l'administrateur voit les caisses de tous les employés.
    ...(!auth.isSystemAdmin && { openedById: auth.userId }),
  };
  const [rows, total] = await Promise.all([
    prisma.cashSession.findMany({ where, select: sessionSelect, orderBy: [{ openedAt: "desc" }, { id: "desc" }], ...toSkipTake(query) }),
    prisma.cashSession.count({ where }),
  ]);
  const items = [];
  for (const row of rows) items.push(await toSession(prisma, auth.companyId, row));
  return toPage(items, total, query);
}

/** Caisses actives de l'entreprise, avec la session ouverte de chacune (pour choisir à l'ouverture). */
export async function listRegistersForOpening(auth: AuthContext) {
  await autoCloseExpiredSessions(new Date(), { companyId: auth.companyId });
  const registers = await prisma.cashRegister.findMany({
    // Un employé ne voit que les caisses qui lui sont attribuées ; l'administrateur les voit toutes.
    where: { branch: { companyId: auth.companyId }, isActive: true, ...(!auth.isSystemAdmin && { users: { some: { userId: auth.userId } } }) },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      sessions: { where: { status: "OPEN" }, select: { id: true, openedAt: true, openedBy: { select: { id: true, fullName: true } } } },
    },
  });
  return registers.map(({ sessions, ...r }) => ({ ...r, openSession: sessions[0] ?? null }));
}

// ---------------------------------------------------------------------------
// Ouverture, clôture, validation
// ---------------------------------------------------------------------------

export async function openSession(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = openCashSessionSchema.parse(rawInput);
  if (await cashDayOver(auth)) {
    throw new HttpError(409, "CASH_DAY_OVER", `Les caisses sont clôturées automatiquement à ${AUTO_CLOSE_LABEL} : vous pourrez ouvrir une nouvelle session à partir de minuit.`);
  }
  // Libère d'abord les caisses restées ouvertes la veille (si la tâche automatique n'est pas encore passée).
  await autoCloseExpiredSessions(new Date(), { companyId: auth.companyId });
  try {
    const id = await prisma.$transaction(async (tx) => {
      const register = await tx.cashRegister.findFirst({
        where: { id: input.cashRegisterId, branch: { companyId: auth.companyId } },
        select: { name: true, isActive: true, users: { where: { userId: auth.userId }, select: { userId: true } } },
      });
      if (!register) throw new HttpError(404, "CASH_REGISTER_NOT_FOUND", "Caisse introuvable.");
      if (!register.isActive) throw new HttpError(409, "CASH_REGISTER_INACTIVE", `La caisse « ${register.name} » est désactivée.`);
      if (!auth.isSystemAdmin && register.users.length === 0) {
        throw new HttpError(403, "REGISTER_NOT_ASSIGNED", `La caisse « ${register.name} » ne vous est pas attribuée : demandez à l'administrateur.`);
      }

      const mine = await findOpenSession(tx, auth);
      if (mine) throw new HttpError(409, "SESSION_ALREADY_OPEN", `Vous avez déjà une session ouverte sur « ${mine.cashRegister.name} » : clôturez-la d'abord.`);
      const busy = await tx.cashSession.findFirst({ where: { cashRegisterId: input.cashRegisterId, status: "OPEN" }, select: { openedBy: { select: { fullName: true } } } });
      if (busy) throw new HttpError(409, "REGISTER_BUSY", `La caisse « ${register.name} » est déjà ouverte par ${busy.openedBy.fullName}.`);

      const session = await tx.cashSession.create({
        data: { cashRegisterId: input.cashRegisterId, openedById: auth.userId, openingFloat: BigInt(input.openingFloat), note: input.note ?? null },
        select: { id: true },
      });
      await writeAudit(
        {
          companyId: auth.companyId,
          userId: auth.userId,
          action: "cash.open",
          entityType: "CashSession",
          entityId: session.id,
          after: { caisse: register.name, fondDeCaisse: input.openingFloat },
          meta,
        },
        tx,
      );
      return session.id;
    }, TX_OPTIONS);
    return getSession(auth, id);
  } catch (err) {
    // Ouverture simultanée de la même caisse : l'index unique partiel tranche.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new HttpError(409, "REGISTER_BUSY", "Cette caisse vient d'être ouverte par quelqu'un d'autre.");
    }
    throw err;
  }
}

export async function closeSession(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = closeCashSessionSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    // Verrou : aucune vente ne peut s'ajouter à la session pendant sa clôture.
    const [locked] = await tx.$queryRaw<{ status: string; openedById: string }[]>`
      SELECT s."status", s."openedById" FROM "cash_sessions" s
      JOIN "cash_registers" r ON r."id" = s."cashRegisterId"
      JOIN "branches" b ON b."id" = r."branchId"
      WHERE s."id" = ${id}::uuid AND b."companyId" = ${auth.companyId}::uuid
      FOR UPDATE OF s`;
    if (!locked) throw notFound();
    if (locked.status !== "OPEN") throw new HttpError(409, "SESSION_NOT_OPEN", "Cette session est déjà clôturée.");
    if (locked.openedById !== auth.userId && !auth.isSystemAdmin) {
      throw new HttpError(403, "FORBIDDEN", "Seul le caissier qui a ouvert la session (ou l'administrateur) peut la clôturer.");
    }

    const session = await tx.cashSession.findUniqueOrThrow({ where: { id }, select: { openingFloat: true, cashRegister: { select: { name: true } } } });
    const { totals, lines } = await saveCounts(tx, auth.companyId, { id, openingFloat: session.openingFloat }, input.counts);
    const hasDifference = lines.some((l) => l.difference !== 0);
    const now = new Date();
    await tx.cashSession.update({
      where: { id },
      data: {
        status: hasDifference ? "CLOSED" : "VALIDATED",
        closedById: auth.userId,
        closedAt: now,
        closingNote: input.note ?? null,
        // Sans écart : validée d'office (aucun responsable n'a besoin d'intervenir).
        ...(!hasDifference && { validatedAt: now }),
      },
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "cash.close",
        entityType: "CashSession",
        entityId: id,
        after: {
          caisse: session.cashRegister.name,
          ventes: totals.salesCount,
          ecartTotal: lines.reduce((s, l) => s + l.difference, 0),
          modes: lines.map((l) => ({ mode: l.name, attendu: l.expected, constate: l.declared, ecart: l.difference })),
        },
        meta,
      },
      tx,
    );
    if (hasDifference) {
      const total = lines.reduce((s, l) => s + l.difference, 0);
      await notify(tx, {
        companyId: auth.companyId,
        type: "cash_to_validate",
        title: `Clôture à valider : ${session.cashRegister.name}`,
        body: `Écart constaté de ${formatAmount(total)} (${lines.filter((l) => l.difference !== 0).map((l) => `${l.name} : ${formatAmount(l.difference)}`).join(", ")}).`,
        link: `/ventes/sessions/${id}`,
        key: `cash_validate:${id}`,
        to: { admins: true },
        excludeUserId: auth.userId,
      });
      await alertCashDifference(tx, auth.companyId, id, session.cashRegister.name, lines, auth.userId);
    }
  }, TX_OPTIONS);
  return getSession(auth, id);
}

/** Activité inhabituelle : un écart (en plus ou en moins) dépasse le seuil des Paramètres. */
async function alertCashDifference(
  tx: Db,
  companyId: string,
  sessionId: string,
  register: string,
  lines: { name: string; difference: number }[],
  authorId: string | null,
) {
  const { cashDifferenceAlert } = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { cashDifferenceAlert: true } });
  const threshold = Number(cashDifferenceAlert);
  const big = lines.filter((l) => threshold > 0 && Math.abs(l.difference) > threshold);
  if (big.length === 0) return;
  await notify(tx, {
    companyId,
    type: "unusual_cash_difference",
    title: `Écart de caisse important : ${register}`,
    body: `${big.map((l) => `${l.name} : ${formatAmount(l.difference)}`).join(", ")} (seuil : ${formatAmount(threshold)}).`,
    link: `/ventes/sessions/${sessionId}`,
    key: `cash_big:${sessionId}`,
    to: { admins: true },
    excludeUserId: authorId,
  });
}

/** Montants constatés par mode : contrôle (tous les modes, aucun inconnu) puis enregistrement avec l'écart. */
async function saveCounts(tx: Db, companyId: string, session: { id: string; openingFloat: bigint }, counts: { paymentMethodId: string; declaredAmount: number }[]) {
  const totals = await sessionTotals(tx, companyId, session);
  const declared = new Map(counts.map((c) => [c.paymentMethodId, c.declaredAmount]));
  const missing = totals.methods.filter((m) => !declared.has(m.paymentMethodId));
  if (missing.length > 0) {
    throw new HttpError(400, "COUNTS_MISSING", `Indiquez le montant constaté pour : ${missing.map((m) => m.name).join(", ")}.`);
  }
  const unknown = counts.filter((c) => !totals.methods.some((m) => m.paymentMethodId === c.paymentMethodId));
  if (unknown.length > 0) throw new HttpError(400, "INVALID_PAYMENT_METHOD", "Mode de paiement inconnu dans la clôture.");

  const lines = totals.methods.map((m) => {
    const d = declared.get(m.paymentMethodId)!;
    return { paymentMethodId: m.paymentMethodId, name: m.name, expected: m.expected, declared: d, difference: d - m.expected };
  });
  await tx.cashSessionCount.createMany({
    data: lines.map((l) => ({
      cashSessionId: session.id,
      paymentMethodId: l.paymentMethodId,
      expectedAmount: BigInt(l.expected),
      declaredAmount: BigInt(l.declared),
      difference: BigInt(l.difference),
    })),
  });
  return { totals, lines };
}

/**
 * Comptage d'une session clôturée automatiquement (personne n'avait compté le tiroir à 23 h 55) :
 * un responsable saisit les montants réels ; il justifie l'écart éventuel et la session est validée.
 * Contrôle à 2 personnes : on ne compte pas sa propre caisse (sauf administrateur général).
 */
export async function countSession(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = closeCashSessionSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<{ status: string; openedById: string; autoClosed: boolean }[]>`
      SELECT s."status", s."openedById", s."autoClosed" FROM "cash_sessions" s
      JOIN "cash_registers" r ON r."id" = s."cashRegisterId"
      JOIN "branches" b ON b."id" = r."branchId"
      WHERE s."id" = ${id}::uuid AND b."companyId" = ${auth.companyId}::uuid
      FOR UPDATE OF s`;
    if (!locked) throw notFound();
    const already = await tx.cashSessionCount.count({ where: { cashSessionId: id } });
    if (locked.status !== "CLOSED" || !locked.autoClosed || already > 0) {
      throw new HttpError(409, "COUNT_NOT_EXPECTED", "Cette session n'attend pas de comptage (seules les clôtures automatiques non comptées).");
    }
    const session = await tx.cashSession.findUniqueOrThrow({ where: { id }, select: { openingFloat: true, cashRegister: { select: { name: true } } } });
    const { totals, lines } = await saveCounts(tx, auth.companyId, { id, openingFloat: session.openingFloat }, input.counts);
    const ecartTotal = lines.reduce((s, l) => s + l.difference, 0);
    if (lines.some((l) => l.difference !== 0) && !input.note) {
      throw new HttpError(400, "NOTE_REQUIRED", "Expliquez l'écart constaté dans la note.");
    }
    await tx.cashSession.update({
      where: { id },
      data: { status: "VALIDATED", validatedById: auth.userId, validatedAt: new Date(), validationNote: input.note ?? null },
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "cash.count",
        entityType: "CashSession",
        entityId: id,
        after: {
          caisse: session.cashRegister.name,
          ventes: totals.salesCount,
          ecartTotal,
          modes: lines.map((l) => ({ mode: l.name, attendu: l.expected, constate: l.declared, ecart: l.difference })),
          note: input.note ?? null,
        },
        meta,
      },
      tx,
    );
    await alertCashDifference(tx, auth.companyId, id, session.cashRegister.name, lines, auth.userId);
  }, TX_OPTIONS);
  return getSession(auth, id);
}

export async function validateSession(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = validateCashSessionSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const session = await tx.cashSession.findFirst({
      where: { id, ...companyWhere(auth) },
      select: { status: true, openedById: true, closedById: true, autoClosed: true, cashRegister: { select: { name: true } } },
    });
    if (!session) throw notFound();
    if (session.status === "CLOSED" && session.autoClosed && (await tx.cashSessionCount.count({ where: { cashSessionId: id } })) === 0) {
      throw new HttpError(409, "COUNT_REQUIRED", "Clôture automatique : saisissez d'abord le comptage de la caisse.");
    }
    if (session.status !== "CLOSED") {
      throw new HttpError(409, "SESSION_NOT_CLOSED", session.status === "OPEN" ? "La session doit d'abord être clôturée." : "Cette clôture est déjà validée.");
    }
    const diff = await tx.cashSessionCount.aggregate({ where: { cashSessionId: id }, _sum: { difference: true } });
    await tx.cashSession.update({
      where: { id },
      data: { status: "VALIDATED", validatedById: auth.userId, validatedAt: new Date(), validationNote: input.note ?? null },
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "cash.validate",
        entityType: "CashSession",
        entityId: id,
        after: { caisse: session.cashRegister.name, ecartTotal: Number(diff._sum.difference ?? 0), note: input.note ?? null },
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);
  return getSession(auth, id);
}
