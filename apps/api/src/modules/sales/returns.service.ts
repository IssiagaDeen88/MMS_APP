import { cancelSaleSchema, saleReturnSchema } from "@micka/shared";
import type { PaymentStatus, Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { recordBalanceEntry } from "../../lib/balances.js";
import { assertCashAvailable } from "../../lib/cash-out.js";
import { HttpError } from "../../lib/http-error.js";
import { notify } from "../../lib/notifications.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { prisma } from "../../lib/prisma.js";
import { recordStockMovement } from "../../lib/stock.js";
import type { AuthContext } from "../../types/express.js";
import { assertMethodBalance } from "../finance/treasury.service.js";
import { findOpenSession } from "../cash/cash-sessions.service.js";
import { formatAmount } from "../partners/partners.shared.js";
import { cancelOrdersOfSaleItems } from "../services/service-orders.service.js";

/**
 * Annulations et retours (section 4.2) : jamais de suppression. Le stock, la caisse et la créance du
 * client sont régularisés automatiquement, avec motif, auteur et date.
 *
 * - Annulation complète : seulement tant que la session de caisse de la vente est ouverte
 *   (erreur de saisie) ; ensuite, on fait un retour.
 * - Retour (avoir AVO-…) : articles et quantités rendus, remis en stock ou non (produit abîmé).
 *   Le montant rendu réduit d'abord le reste dû de la vente ; le surplus est remboursé dans un mode
 *   de paiement, depuis la caisse ouverte de l'utilisateur.
 */

type Tx = Prisma.TransactionClient;
const TX = { maxWait: 15_000, timeout: 60_000 } as const;
const toMilli = (q: number | Prisma.Decimal) => Math.round(Number(q) * 1000);

/** État du paiement : reste dû = total − retourné − encaissé net. */
export function paymentStatusOf(total: bigint, returned: bigint, paid: bigint): PaymentStatus {
  const due = total - returned - paid;
  if (due <= 0n) return "PAID";
  return paid > 0n ? "PARTIAL" : "UNPAID";
}

/** Verrouille la vente (une seule annulation / un seul retour à la fois sur une vente). */
async function lockSale(tx: Tx, auth: AuthContext, id: string) {
  const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "sales" WHERE "id" = ${id}::uuid AND "companyId" = ${auth.companyId}::uuid FOR UPDATE`;
  if (!row) throw new HttpError(404, "SALE_NOT_FOUND", "Vente introuvable.");
  return tx.sale.findUniqueOrThrow({
    where: { id },
    include: {
      items: { include: { product: { select: { name: true, trackStock: true, unit: { select: { allowsDecimal: true, symbol: true } } } }, returnItems: true } },
      payments: { where: { cancelledAt: null }, include: { cashSession: { select: { status: true } } } },
      cashSession: { select: { id: true, status: true } },
    },
  });
}

// ---------------------------------------------------------------------------
// Annulation complète
// ---------------------------------------------------------------------------

export async function cancelSale(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = cancelSaleSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const sale = await lockSale(tx, auth, id);
    if (sale.status === "CANCELLED") throw new HttpError(409, "SALE_CANCELLED", "Cette vente est déjà annulée.");
    if (sale.status !== "COMPLETED") throw new HttpError(409, "SALE_HAS_RETURNS", "Cette vente a déjà un retour : faites un nouveau retour pour les articles restants.");
    if (sale.cashSession?.status !== "OPEN" || sale.payments.some((p) => p.cashSessionId !== sale.cashSessionId)) {
      throw new HttpError(409, "SESSION_CLOSED", "La caisse de cette vente est clôturée : l'annulation n'est plus possible, faites un retour (avoir).");
    }

    // Stock : chaque article revient au coût figé de la vente.
    for (const item of sale.items) {
      if (item.productId && item.product?.trackStock) {
        await recordStockMovement(tx, {
          companyId: auth.companyId,
          branchId: sale.branchId,
          productId: item.productId,
          type: "SALE_CANCELLATION",
          quantity: Number(item.quantity),
          unitCost: Number(item.unitCost),
          reason: `Annulation ${sale.number}`,
          sourceType: "sale.cancel",
          sourceId: sale.id,
          userId: auth.userId,
        });
      }
    }

    // Caisse : les paiements sont annulés (l'attendu de la session baisse d'autant).
    const now = new Date();
    await tx.payment.updateMany({
      where: { saleId: sale.id, cancelledAt: null },
      data: { cancelledAt: now, cancelledById: auth.userId, cancelReason: input.reason },
    });

    // Créance : la part à crédit est retirée du solde du client.
    const due = sale.total - sale.returnedAmount - sale.paidAmount;
    if (due > 0n && sale.customerId) {
      await recordBalanceEntry(tx, {
        companyId: auth.companyId,
        party: { kind: "customer", id: sale.customerId },
        type: "SALE_RETURN",
        amount: -Number(due),
        reason: `Annulation ${sale.number}`,
        sourceType: "sale.cancel",
        sourceId: sale.id,
        userId: auth.userId,
      });
    }

    await tx.sale.update({
      where: { id: sale.id },
      data: { status: "CANCELLED", cancelledAt: now, cancelledById: auth.userId, cancelReason: input.reason },
    });
    // Prestations vendues : leurs fiches encore ouvertes sont annulées.
    await cancelOrdersOfSaleItems(
      tx,
      auth,
      sale.items.filter((i) => i.serviceId).map((i) => i.id),
      `Vente ${sale.number} annulée : ${input.reason}`,
    );
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "sale.cancel",
        entityType: "Sale",
        entityId: sale.id,
        before: { statut: sale.status, total: Number(sale.total), paye: Number(sale.paidAmount) },
        after: { numero: sale.number, motif: input.reason, paiementsAnnules: Number(sale.paidAmount), creditRetire: Number(due > 0n ? due : 0n) },
        meta,
      },
      tx,
    );
    await alertRepeatedCancellations(tx, auth, now);
  }, TX);
}

/** Activité inhabituelle : un même employé annule plusieurs ventes dans la journée (seuil des Paramètres). */
async function alertRepeatedCancellations(tx: Prisma.TransactionClient, auth: AuthContext, now: Date) {
  const { cancellationAlertCount } = await tx.company.findUniqueOrThrow({ where: { id: auth.companyId }, select: { cancellationAlertCount: true } });
  if (cancellationAlertCount <= 0) return;
  // Journée de l'entreprise (Conakry = UTC).
  const day = now.toISOString().slice(0, 10);
  const count = await tx.sale.count({ where: { companyId: auth.companyId, cancelledById: auth.userId, cancelledAt: { gte: new Date(`${day}T00:00:00Z`) } } });
  if (count < cancellationAlertCount) return;
  const user = await tx.user.findUniqueOrThrow({ where: { id: auth.userId }, select: { fullName: true } });
  await notify(tx, {
    companyId: auth.companyId,
    type: "unusual_cancellations",
    title: `Annulations répétées : ${user.fullName}`,
    body: `${count} ventes annulées aujourd'hui (seuil : ${cancellationAlertCount}).`,
    link: `/journal?utilisateur=${auth.userId}&action=sale.cancel&du=${day}&au=${day}`,
    key: `cancels:${auth.userId}:${day}`,
    to: { admins: true },
    excludeUserId: auth.userId,
  });
}

// ---------------------------------------------------------------------------
// Retour (avoir)
// ---------------------------------------------------------------------------

export async function createReturn(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = saleReturnSchema.parse(rawInput);
  const returnId = await prisma.$transaction(async (tx) => {
    const sale = await lockSale(tx, auth, id);
    if (sale.status === "CANCELLED") throw new HttpError(409, "SALE_CANCELLED", "Cette vente est annulée.");

    const seen = new Set<string>();
    const lines = input.items.map((entry) => {
      if (seen.has(entry.saleItemId)) throw new HttpError(400, "DUPLICATE_LINE", "Un même article apparaît deux fois dans le retour.");
      seen.add(entry.saleItemId);
      const item = sale.items.find((i) => i.id === entry.saleItemId);
      if (!item) throw new HttpError(400, "INVALID_LINE", "Article introuvable dans cette vente.");
      const soldMilli = toMilli(item.quantity);
      const remainingMilli = soldMilli - toMilli(item.returnedQuantity);
      const qtyMilli = toMilli(entry.quantity);
      if (item.product?.unit && !item.product.unit.allowsDecimal && qtyMilli % 1000 !== 0) {
        throw new HttpError(400, "INVALID_QUANTITY", `« ${item.description} » se compte en ${item.product.unit.symbol} entiers.`);
      }
      if (qtyMilli > remainingMilli) {
        throw new HttpError(409, "QUANTITY_TOO_HIGH", `« ${item.description} » : ${remainingMilli / 1000} au plus peut encore être retourné.`);
      }
      // Montant au prix réellement payé (remises comprises) ; le dernier retour reprend le solde exact.
      const alreadyAmount = item.returnItems.reduce((s, r) => s + Number(r.amount), 0);
      const amount = qtyMilli === remainingMilli ? Number(item.lineTotal) - alreadyAmount : Math.round((Number(item.lineTotal) * qtyMilli) / soldMilli);
      return { item, quantity: qtyMilli / 1000, amount, restock: entry.restock, fully: qtyMilli === remainingMilli };
    });

    const total = lines.reduce((s, l) => s + l.amount, 0);
    const due = Number(sale.total - sale.returnedAmount - sale.paidAmount);
    const creditAmount = Math.min(total, Math.max(0, due));
    const refundAmount = total - creditAmount;

    let sessionId: string | null = null;
    let refundMethod: { id: string; name: string } | null = null;
    if (refundAmount > 0) {
      if (!input.refund) throw new HttpError(400, "REFUND_METHOD_REQUIRED", `${formatAmount(refundAmount)} à rembourser : choisissez le mode de remboursement.`);
      const session = await findOpenSession(tx, auth);
      if (!session) throw new HttpError(409, "NO_CASH_SESSION", `${formatAmount(refundAmount)} à rembourser : ouvrez une session de caisse.`);
      sessionId = session.id;
      const method = await tx.paymentMethod.findFirst({ where: { id: input.refund.paymentMethodId, companyId: auth.companyId, isActive: true } });
      if (!method) throw new HttpError(400, "INVALID_PAYMENT_METHOD", "Mode de remboursement inconnu ou désactivé.");
      // Jamais plus que le solde du mode, ni plus d'espèces que la caisse n'en contient.
      await assertMethodBalance(tx, auth.companyId, method, refundAmount);
      await assertCashAvailable(tx, auth.companyId, session, method, refundAmount);
      refundMethod = { id: method.id, name: method.name };
    }

    const number = await nextDocumentNumber(tx, auth.companyId, "SALE_RETURN");
    const saleReturn = await tx.saleReturn.create({
      data: {
        companyId: auth.companyId,
        saleId: sale.id,
        number,
        reason: input.reason,
        refundAmount: BigInt(refundAmount),
        creditAmount: BigInt(creditAmount),
        cashSessionId: sessionId,
        createdById: auth.userId,
      },
      select: { id: true },
    });

    for (const line of lines) {
      await tx.saleReturnItem.create({
        data: { saleReturnId: saleReturn.id, saleItemId: line.item.id, quantity: line.quantity, amount: BigInt(line.amount), restock: line.restock },
      });
      await tx.saleItem.update({ where: { id: line.item.id }, data: { returnedQuantity: { increment: line.quantity } } });
      if (line.restock && line.item.productId && line.item.product?.trackStock) {
        await recordStockMovement(tx, {
          companyId: auth.companyId,
          branchId: sale.branchId,
          productId: line.item.productId,
          type: "SALE_RETURN",
          quantity: line.quantity,
          unitCost: Number(line.item.unitCost),
          reason: `Avoir ${number} (${sale.number})`,
          sourceType: "sale.return",
          sourceId: saleReturn.id,
          userId: auth.userId,
        });
      }
    }

    // Prestation entièrement retournée : sa fiche encore ouverte est annulée.
    await cancelOrdersOfSaleItems(
      tx,
      auth,
      lines.filter((l) => l.item.serviceId && l.fully).map((l) => l.item.id),
      `Retour ${number} (${sale.number}) : ${input.reason}`,
    );

    if (creditAmount > 0 && sale.customerId) {
      await recordBalanceEntry(tx, {
        companyId: auth.companyId,
        party: { kind: "customer", id: sale.customerId },
        type: "SALE_RETURN",
        amount: -creditAmount,
        reason: `Avoir ${number} (${sale.number})`,
        sourceType: "sale.return",
        sourceId: saleReturn.id,
        userId: auth.userId,
      });
    }
    if (refundAmount > 0) {
      await tx.payment.create({
        data: {
          companyId: auth.companyId,
          branchId: sale.branchId,
          paymentMethodId: refundMethod!.id,
          amount: BigInt(-refundAmount),
          reference: input.refund?.reference ?? null,
          saleId: sale.id,
          saleReturnId: saleReturn.id,
          customerId: sale.customerId,
          cashSessionId: sessionId,
          receivedById: auth.userId,
        },
      });
    }

    // État de la vente : entièrement retournée ou non ; reste dû recalculé.
    const remainingAfter = sale.items.some((i) => {
      const line = lines.find((l) => l.item.id === i.id);
      return toMilli(i.quantity) - toMilli(i.returnedQuantity) - (line ? toMilli(line.quantity) : 0) > 0;
    });
    const returned = sale.returnedAmount + BigInt(total);
    const paid = sale.paidAmount - BigInt(refundAmount);
    await tx.sale.update({
      where: { id: sale.id },
      data: {
        status: remainingAfter ? "PARTIALLY_RETURNED" : "RETURNED",
        returnedAmount: returned,
        paidAmount: paid,
        paymentStatus: paymentStatusOf(sale.total, returned, paid),
      },
    });

    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "sale.return",
        entityType: "Sale",
        entityId: sale.id,
        after: {
          avoir: number,
          vente: sale.number,
          motif: input.reason,
          montant: total,
          creditReduit: creditAmount,
          rembourse: refundAmount,
          ...(refundMethod && { modeRemboursement: refundMethod.name }),
          articles: lines.map((l) => ({ article: l.item.description, quantite: l.quantity, montant: l.amount, remisEnStock: l.restock })),
        },
        meta,
      },
      tx,
    );
    return saleReturn.id;
  }, TX);
  return getReturn(auth, returnId);
}

/** Avoir (pour l'affichage et l'impression). */
export async function getReturn(auth: AuthContext, id: string) {
  const r = await prisma.saleReturn.findFirst({
    where: { id, companyId: auth.companyId },
    include: {
      items: { include: { saleItem: { select: { description: true, unitPrice: true, product: { select: { reference: true, unit: { select: { symbol: true } } } } } } } },
      sale: { select: { id: true, number: true, createdAt: true, customer: { select: { id: true, name: true, phone: true, address: true } } } },
    },
  });
  if (!r) throw new HttpError(404, "RETURN_NOT_FOUND", "Avoir introuvable.");
  const [author, refunds, company] = await Promise.all([
    prisma.user.findUnique({ where: { id: r.createdById }, select: { fullName: true } }),
    prisma.payment.findMany({ where: { saleReturnId: r.id, cancelledAt: null }, select: { amount: true, reference: true, paymentMethodId: true } }),
    prisma.company.findUniqueOrThrow({
      where: { id: auth.companyId },
      select: { name: true, legalName: true, nif: true, rccm: true, address: true, phone: true, email: true, logoUrl: true, invoiceFooter: true, receiptFooter: true, vatEnabled: true },
    }),
  ]);
  const methods = new Map((await prisma.paymentMethod.findMany({ where: { id: { in: refunds.map((p) => p.paymentMethodId) } } })).map((m) => [m.id, m.name]));
  return {
    id: r.id,
    number: r.number,
    createdAt: r.createdAt,
    reason: r.reason,
    createdBy: author?.fullName ?? "—",
    sale: r.sale,
    items: r.items.map((i) => ({
      id: i.id,
      description: i.saleItem.description,
      reference: i.saleItem.product?.reference ?? null,
      unit: i.saleItem.product?.unit?.symbol ?? null,
      quantity: Number(i.quantity),
      amount: Number(i.amount),
      restock: i.restock,
    })),
    total: r.items.reduce((s, i) => s + Number(i.amount), 0),
    creditAmount: Number(r.creditAmount),
    refundAmount: Number(r.refundAmount),
    refunds: refunds.map((p) => ({ method: methods.get(p.paymentMethodId) ?? "—", amount: -Number(p.amount), reference: p.reference })),
    company,
  };
}
export type SaleReturnDto = Awaited<ReturnType<typeof getReturn>>;
