import { financeReasonSchema, fundTransferSchema, listTransfersQuerySchema } from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { assertCashAvailable } from "../../lib/cash-out.js";
import { HttpError } from "../../lib/http-error.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { resolveBranchId } from "../../lib/stock.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";
import { findOpenSession } from "../cash/cash-sessions.service.js";
import { formatAmount } from "../partners/partners.shared.js";
import { methodBalance } from "./treasury.service.js";

/**
 * Transferts entre modes (section 4.7) : « un mouvement d'un mode vers un autre (ex. retrait Orange
 * Money converti en espèces) est enregistré comme un transfert tracé, sans modifier le total général ».
 * - Jamais plus que le solde du mode de départ.
 * - Fait depuis une caisse ouverte : l'attendu de la session change pour les deux modes.
 * - Annulable avec motif, tant que la caisse concernée est ouverte.
 */

export async function createTransfer(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = fundTransferSchema.parse(rawInput);
  const id = await prisma.$transaction(async (tx) => {
    const methods = await tx.paymentMethod.findMany({ where: { id: { in: [input.fromPaymentMethodId, input.toPaymentMethodId] }, companyId: auth.companyId, isActive: true } });
    const from = methods.find((m) => m.id === input.fromPaymentMethodId);
    const to = methods.find((m) => m.id === input.toPaymentMethodId);
    if (!from || !to) throw new HttpError(400, "INVALID_PAYMENT_METHOD", "Mode de paiement inconnu ou désactivé.");
    if ((from.requiresReference || to.requiresReference) && !input.reference) {
      throw new HttpError(400, "REFERENCE_REQUIRED", `Indiquez la référence de l'opération ${from.requiresReference ? from.name : to.name}.`);
    }

    // Un seul transfert à la fois depuis un même mode : le contrôle du solde reste juste.
    await tx.$queryRaw`SELECT 1 AS "ok" FROM (SELECT pg_advisory_xact_lock(hashtext(${`transfer:${from.id}`}))) AS "l"`;
    const balance = await methodBalance(tx, auth.companyId, from.id);
    if (input.amount > balance) {
      throw new HttpError(409, "INSUFFICIENT_BALANCE", `Le solde de « ${from.name} » n'est que de ${formatAmount(Math.max(0, balance))}.`, { balance });
    }
    const session = await findOpenSession(tx, auth);
    if (session) await assertCashAvailable(tx, auth.companyId, session, from, input.amount);

    const transfer = await tx.fundTransfer.create({
      data: {
        companyId: auth.companyId,
        branchId: await resolveBranchId(tx, auth.companyId, auth.branchId),
        fromPaymentMethodId: from.id,
        toPaymentMethodId: to.id,
        amount: BigInt(input.amount),
        reference: input.reference ?? null,
        note: input.note ?? null,
        cashSessionId: session?.id ?? null,
        createdById: auth.userId,
      },
      select: { id: true },
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "treasury.transfer",
        entityType: "FundTransfer",
        entityId: transfer.id,
        after: { de: from.name, vers: to.name, montant: input.amount, ...(input.reference && { reference: input.reference }), caisse: session?.cashRegister.name ?? null },
        meta,
      },
      tx,
    );
    return transfer.id;
  }, TX_OPTIONS);
  return getTransfer(auth, id);
}

export async function cancelTransfer(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = financeReasonSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "fund_transfers" WHERE "id" = ${id}::uuid AND "companyId" = ${auth.companyId}::uuid FOR UPDATE`;
    if (!row) throw new HttpError(404, "TRANSFER_NOT_FOUND", "Transfert introuvable.");
    const transfer = await tx.fundTransfer.findUniqueOrThrow({ where: { id } });
    if (transfer.cancelledAt) throw new HttpError(409, "TRANSFER_CANCELLED", "Ce transfert est déjà annulé.");
    if (transfer.cashSessionId) {
      const session = await tx.cashSession.findUniqueOrThrow({ where: { id: transfer.cashSessionId }, select: { status: true } });
      if (session.status !== "OPEN") throw new HttpError(409, "SESSION_CLOSED", "La caisse de ce transfert est clôturée : il ne peut plus être annulé.");
    }
    // Annuler, c'est reprendre l'argent au mode d'arrivée : il doit encore l'avoir.
    const balance = await methodBalance(tx, auth.companyId, transfer.toPaymentMethodId);
    if (balance < Number(transfer.amount)) throw new HttpError(409, "INSUFFICIENT_BALANCE", "Le mode d'arrivée n'a plus ce montant : faites plutôt un transfert inverse.");
    await tx.fundTransfer.update({ where: { id }, data: { cancelledAt: new Date(), cancelledById: auth.userId, cancelReason: input.reason } });
    await writeAudit({ companyId: auth.companyId, userId: auth.userId, action: "treasury.transfer_cancel", entityType: "FundTransfer", entityId: id, after: { montant: Number(transfer.amount), motif: input.reason }, meta }, tx);
  }, TX_OPTIONS);
  return getTransfer(auth, id);
}

const toDtos = async (auth: AuthContext, rows: Prisma.FundTransferGetPayload<object>[]) => {
  const [methods, users, sessions] = await Promise.all([
    prisma.paymentMethod.findMany({ where: { companyId: auth.companyId }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.createdById, r.cancelledById]).filter((v): v is string => !!v))] } }, select: { id: true, fullName: true } }),
    prisma.cashSession.findMany({ where: { id: { in: rows.map((r) => r.cashSessionId).filter((v): v is string => !!v) } }, select: { id: true, status: true, cashRegister: { select: { name: true } } } }),
  ]);
  const method = new Map(methods.map((m) => [m.id, m.name]));
  const user = new Map(users.map((u) => [u.id, u.fullName]));
  const session = new Map(sessions.map((s) => [s.id, s]));
  return rows.map((t) => {
    const s = t.cashSessionId ? session.get(t.cashSessionId) : undefined;
    return {
      id: t.id,
      createdAt: t.createdAt,
      from: { id: t.fromPaymentMethodId, name: method.get(t.fromPaymentMethodId) ?? "—" },
      to: { id: t.toPaymentMethodId, name: method.get(t.toPaymentMethodId) ?? "—" },
      amount: Number(t.amount),
      reference: t.reference,
      note: t.note,
      cashRegister: s?.cashRegister.name ?? null,
      createdBy: user.get(t.createdById) ?? "—",
      cancellation: t.cancelledAt ? { at: t.cancelledAt, by: user.get(t.cancelledById ?? "") ?? "—", reason: t.cancelReason } : null,
      canCancel: !t.cancelledAt && auth.permissions.has("finance.transfer") && (!s || s.status === "OPEN"),
    };
  });
};

export async function getTransfer(auth: AuthContext, id: string) {
  const row = await prisma.fundTransfer.findFirst({ where: { id, companyId: auth.companyId } });
  if (!row) throw new HttpError(404, "TRANSFER_NOT_FOUND", "Transfert introuvable.");
  return (await toDtos(auth, [row]))[0]!;
}

export async function listTransfers(auth: AuthContext, rawQuery: unknown) {
  const query = listTransfersQuerySchema.parse(rawQuery);
  const where: Prisma.FundTransferWhereInput = {
    companyId: auth.companyId,
    ...((query.from || query.to) && {
      createdAt: {
        ...(query.from && { gte: new Date(`${query.from}T00:00:00.000Z`) }),
        ...(query.to && { lt: new Date(new Date(`${query.to}T00:00:00.000Z`).getTime() + 86_400_000) }),
      },
    }),
  };
  const [rows, total] = await Promise.all([
    prisma.fundTransfer.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], ...toSkipTake(query) }),
    prisma.fundTransfer.count({ where }),
  ]);
  return toPage(await toDtos(auth, rows), total, query);
}

/** Modes de paiement actifs (formulaires de dépense et de transfert). */
export async function listActiveMethods(auth: AuthContext) {
  return prisma.paymentMethod.findMany({
    where: { companyId: auth.companyId, isActive: true },
    select: { id: true, name: true, kind: true, requiresReference: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}
