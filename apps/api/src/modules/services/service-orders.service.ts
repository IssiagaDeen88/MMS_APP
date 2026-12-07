import {
  assignServiceOrderSchema,
  cancelServiceOrderSchema,
  createServiceOrderSchema,
  listServiceOrdersQuerySchema,
  SERVICE_ORDER_STATUS_LABELS,
  SERVICE_STATUS_TRANSITIONS,
  servicePaymentSchema,
  serviceStatusSchema,
  updateServiceOrderSchema,
} from "@micka/shared";
import type { Prisma, ServiceOrderStatus } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { notify } from "../../lib/notifications.js";
import { recordBalanceEntry } from "../../lib/balances.js";
import { assertCashAvailable } from "../../lib/cash-out.js";
import { HttpError } from "../../lib/http-error.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { resolveBranchId } from "../../lib/stock.js";
import type { AuthContext } from "../../types/express.js";
import { findOpenSession } from "../cash/cash-sessions.service.js";
import { assertMethodBalance } from "../finance/treasury.service.js";
import { formatAmount } from "../partners/partners.shared.js";
import { getReceipt } from "../sales/receipts.service.js";

/**
 * Prestations multiservices (section 4.5), numérotées PRE-… :
 *
 *   En attente ⇄ En cours ⇄ Terminé ──livrer──▶ Livré          (annulation possible avant la livraison)
 *
 * - Chaque changement de statut est historisé (qui, quand, note).
 * - Acomptes et solde : encaissés dans la session de caisse ouverte, reçu REC-… (comme un règlement).
 * - Livraison : le reste dû doit être payé, sauf pour un client identifié et un utilisateur ayant le droit
 *   de vendre à crédit : le reste dû passe alors en créance du client, dans la limite de son plafond.
 * - Annulation : motif obligatoire ; les acomptes sont remboursés depuis la caisse ouverte.
 * - Prestation vendue en caisse (panier mixte) : créée à la validation de la vente, déjà réglée par la facture
 *   (paiement ou crédit de la vente). Prix, client, encaissement et annulation passent par la vente
 *   (annulation de la vente ou retour) ; la fiche sert au suivi : attribution, étapes, livraison.
 * - Périmètre « ses propres données » : prestations attribuées à l'utilisateur ou créées par lui.
 */

type Tx = Prisma.TransactionClient;
const TX = { maxWait: 15_000, timeout: 60_000 } as const;

const notFound = () => new HttpError(404, "SERVICE_ORDER_NOT_FOUND", "Prestation introuvable.");
const today = () => new Date().toISOString().slice(0, 10);
const parseDay = (day: string) => new Date(`${day}T12:00:00.000Z`);
const isOpen = (status: ServiceOrderStatus) => status !== "DELIVERED" && status !== "CANCELLED";

const scopeWhere = (auth: AuthContext): Prisma.ServiceOrderWhereInput =>
  auth.scopes.get("services.view") === "own" ? { OR: [{ assignedToId: auth.userId }, { createdById: auth.userId }] } : {};

/** Verrouille la prestation (une seule opération à la fois) en respectant le périmètre de l'utilisateur. */
async function lockOrder(tx: Tx, auth: AuthContext, id: string) {
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "service_orders" WHERE "id" = ${id}::uuid AND "companyId" = ${auth.companyId}::uuid FOR UPDATE`;
  if (!row) throw notFound();
  const order = await tx.serviceOrder.findFirst({
    where: { id, ...scopeWhere(auth) },
    include: { service: { select: { name: true } }, customer: { select: { id: true, name: true } }, assignedTo: { select: { id: true, fullName: true } } },
  });
  if (!order) throw notFound();
  return order;
}

async function activeAssignee(tx: Tx, auth: AuthContext, userId: string) {
  const user = await tx.user.findFirst({ where: { id: userId, companyId: auth.companyId }, select: { id: true, fullName: true, status: true } });
  if (!user) throw new HttpError(404, "USER_NOT_FOUND", "Employé introuvable.");
  if (user.status !== "ACTIVE") throw new HttpError(409, "USER_DISABLED", `Le compte de ${user.fullName} est désactivé.`);
  return user;
}

async function activeCustomer(tx: Tx, auth: AuthContext, id: string) {
  const customer = await tx.customer.findFirst({ where: { id, companyId: auth.companyId }, select: { id: true, name: true, archivedAt: true } });
  if (!customer) throw new HttpError(404, "CUSTOMER_NOT_FOUND", "Client introuvable.");
  if (customer.archivedAt) throw new HttpError(409, "CUSTOMER_ARCHIVED", `« ${customer.name} » est archivé.`);
  return customer;
}

function computeTotal(price: number, discount: number) {
  if (discount > price) throw new HttpError(400, "INVALID_DISCOUNT", "La remise ne peut pas dépasser le prix.", [{ champ: "discount", message: "Remise supérieure au prix." }]);
  return price - discount;
}

// ---------------------------------------------------------------------------
// Enregistrement et modification
// ---------------------------------------------------------------------------

/** Ligne de prestation d'une vente validée en caisse (panier mixte). */
export interface SoldServiceLine {
  saleId: string;
  saleNumber: string;
  saleItemId: string;
  branchId: string;
  serviceId: string;
  serviceName: string;
  quantity: number;
  customer: { id: string; name: string } | null;
  /** Montant brut de la ligne, remises (ligne et part de la remise globale), net facturé. */
  gross: number;
  discount: number;
  net: number;
}

/**
 * Fiche de prestation d'une ligne vendue en caisse, dans la transaction de la vente : « En attente »,
 * réglée par la facture (payé = total), à attribuer puis suivre jusqu'à la livraison.
 */
export async function createOrderForSaleLine(tx: Tx, auth: AuthContext, line: SoldServiceLine): Promise<{ id: string; number: string }> {
  const number = await nextDocumentNumber(tx, auth.companyId, "SERVICE_ORDER");
  const order = await tx.serviceOrder.create({
    data: {
      companyId: auth.companyId,
      branchId: line.branchId,
      number,
      serviceId: line.serviceId,
      customerId: line.customer?.id ?? null,
      saleItemId: line.saleItemId,
      description: line.quantity > 1 ? `Quantité : ${line.quantity}` : null,
      price: BigInt(line.gross),
      discount: BigInt(line.discount),
      total: BigInt(line.net),
      paidAmount: BigInt(line.net),
      createdById: auth.userId,
      statusHistory: { create: { fromStatus: null, toStatus: "PENDING", note: `Vendue en caisse (facture ${line.saleNumber})`, changedById: auth.userId } },
    },
    select: { id: true },
  });
  await writeAudit(
    {
      companyId: auth.companyId,
      userId: auth.userId,
      action: "service_order.create",
      entityType: "ServiceOrder",
      entityId: order.id,
      after: { numero: number, service: line.serviceName, client: line.customer?.name ?? null, total: line.net, facture: line.saleNumber },
    },
    tx,
  );
  await notify(tx, {
    companyId: auth.companyId,
    type: "service_order",
    title: `Nouvelle prestation ${number} : ${line.serviceName}`,
    body: `Vendue en caisse (facture ${line.saleNumber}) : à attribuer à un employé${line.customer ? ` (client : ${line.customer.name})` : ""}.`,
    link: `/services/prestations/${order.id}`,
    to: { permission: "services.assign" },
    excludeUserId: auth.userId,
  });
  return { id: order.id, number };
}

/**
 * Vente annulée ou ligne de prestation entièrement retournée : ses fiches encore ouvertes sont annulées
 * (l'argent est rendu par la vente : rien à rembourser ici). Une prestation déjà livrée reste livrée.
 */
export async function cancelOrdersOfSaleItems(tx: Tx, auth: AuthContext, saleItemIds: string[], reason: string) {
  if (saleItemIds.length === 0) return;
  const orders = await tx.serviceOrder.findMany({ where: { saleItemId: { in: saleItemIds }, status: { in: ["PENDING", "IN_PROGRESS", "DONE"] } }, select: { id: true, status: true, number: true } });
  const now = new Date();
  for (const o of orders) {
    await tx.serviceOrder.update({ where: { id: o.id }, data: { status: "CANCELLED", paidAmount: 0n, cancelledAt: now, cancelledById: auth.userId, cancelReason: reason } });
    await tx.serviceOrderStatusHistory.create({ data: { serviceOrderId: o.id, fromStatus: o.status, toStatus: "CANCELLED", note: reason, changedById: auth.userId } });
    await writeAudit({ companyId: auth.companyId, userId: auth.userId, action: "service_order.cancel", entityType: "ServiceOrder", entityId: o.id, before: { statut: o.status }, after: { numero: o.number, motif: reason } }, tx);
  }
}

const SOLD_IN_CART = () => new HttpError(409, "SOLD_IN_CART", "Prestation vendue en caisse : le prix et le client se gèrent sur la vente (annulation ou retour).");

/** Prestation créée hors ligne : identifiant de l'opération (anti-doublon) et moment réel de la demande. */
export interface OfflineCreation {
  offlineId: string;
  occurredAt: Date;
}

export async function createServiceOrder(auth: AuthContext, rawInput: unknown, meta: RequestMeta, offline?: OfflineCreation) {
  const input = createServiceOrderSchema.parse(rawInput);
  // Hors ligne : la date promise se juge au jour de la demande, pas au jour de l'envoi.
  const day = offline ? offline.occurredAt.toISOString().slice(0, 10) : today();
  if (input.dueAt && input.dueAt < day) throw new HttpError(400, "INVALID_DATE", "La date promise ne peut pas être passée.");
  if (input.assignedToId && !auth.permissions.has("services.assign")) throw new HttpError(403, "FORBIDDEN", "Vous n'avez pas le droit d'attribuer une prestation.");

  const id = await prisma.$transaction(async (tx) => {
    const service = await tx.service.findFirst({ where: { id: input.serviceId, companyId: auth.companyId } });
    if (!service) throw new HttpError(404, "SERVICE_NOT_FOUND", "Service introuvable.");
    if (!service.isActive) throw new HttpError(409, "SERVICE_INACTIVE", `Le service « ${service.name} » n'est plus proposé.`);
    const customer = input.customerId ? await activeCustomer(tx, auth, input.customerId) : null;
    const assignee = input.assignedToId ? await activeAssignee(tx, auth, input.assignedToId) : null;
    const price = input.price ?? Number(service.price);
    const total = computeTotal(price, input.discount);

    const number = await nextDocumentNumber(tx, auth.companyId, "SERVICE_ORDER");
    const order = await tx.serviceOrder.create({
      data: {
        companyId: auth.companyId,
        branchId: await resolveBranchId(tx, auth.companyId, auth.branchId),
        number,
        serviceId: service.id,
        customerId: customer?.id ?? null,
        assignedToId: assignee?.id ?? null,
        description: input.description ?? null,
        price: BigInt(price),
        discount: BigInt(input.discount),
        total: BigInt(total),
        dueAt: input.dueAt ? parseDay(input.dueAt) : null,
        createdById: auth.userId,
        ...(offline && { offlineId: offline.offlineId, createdAt: offline.occurredAt }),
        statusHistory: {
          create: { fromStatus: null, toStatus: "PENDING", note: offline ? "Demande enregistrée hors ligne" : "Demande enregistrée", changedById: auth.userId, ...(offline && { changedAt: offline.occurredAt }) },
        },
      },
      select: { id: true },
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "service_order.create",
        entityType: "ServiceOrder",
        entityId: order.id,
        after: {
          numero: number,
          service: service.name,
          client: customer?.name ?? null,
          attribueA: assignee?.fullName ?? null,
          total,
          ...(offline && { horsLigne: true, demandeeLe: offline.occurredAt.toISOString() }),
        },
        meta,
      },
      tx,
    );
    // Attribuée : l'employé est prévenu ; sinon, ceux qui peuvent l'attribuer.
    await notify(tx, {
      companyId: auth.companyId,
      type: "service_order",
      title: `Nouvelle prestation ${number} : ${service.name}`,
      body: assignee ? `Elle vous est attribuée${customer ? ` (client : ${customer.name})` : ""}.` : `À attribuer à un employé${customer ? ` (client : ${customer.name})` : ""}.`,
      link: `/services/prestations/${order.id}`,
      to: assignee ? { userIds: [assignee.id] } : { permission: "services.assign" },
      excludeUserId: auth.userId,
    });
    return order.id;
  }, TX);
  return getServiceOrder(auth, id);
}

export async function updateServiceOrder(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = updateServiceOrderSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, auth, id);
    if (!isOpen(order.status)) throw new HttpError(409, "SERVICE_CLOSED", "Une prestation livrée ou annulée ne peut plus être modifiée.");
    if (order.saleItemId && (input.price !== undefined || input.discount !== undefined || (input.customerId !== undefined && input.customerId !== order.customerId))) throw SOLD_IN_CART();
    const data: Prisma.ServiceOrderUpdateInput = {};
    if (input.customerId !== undefined && input.customerId !== order.customerId) {
      if (input.customerId === null && order.paidAmount > 0n) throw new HttpError(409, "HAS_PAYMENTS", "Des acomptes ont été versés : le client ne peut plus être retiré.");
      data.customer = input.customerId ? { connect: { id: (await activeCustomer(tx, auth, input.customerId)).id } } : { disconnect: true };
    }
    if (input.description !== undefined) data.description = input.description;
    if (input.dueAt !== undefined) data.dueAt = input.dueAt ? parseDay(input.dueAt) : null;
    if (input.price !== undefined || input.discount !== undefined) {
      const price = input.price ?? Number(order.price);
      const discount = input.discount ?? Number(order.discount);
      const total = computeTotal(price, discount);
      if (BigInt(total) < order.paidAmount) {
        throw new HttpError(409, "TOTAL_BELOW_PAID", `${formatAmount(Number(order.paidAmount))} ont déjà été versés : le total ne peut pas être inférieur.`);
      }
      Object.assign(data, { price: BigInt(price), discount: BigInt(discount), total: BigInt(total) });
    }
    if (Object.keys(data).length === 0) return;
    await tx.serviceOrder.update({ where: { id }, data });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "service_order.update",
        entityType: "ServiceOrder",
        entityId: id,
        before: { prix: Number(order.price), remise: Number(order.discount), client: order.customer?.name ?? null },
        after: { numero: order.number, ...input } as Prisma.InputJsonValue,
        meta,
      },
      tx,
    );
  }, TX);
  return getServiceOrder(auth, id);
}

export async function assignServiceOrder(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = assignServiceOrderSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, auth, id);
    if (!isOpen(order.status)) throw new HttpError(409, "SERVICE_CLOSED", "Une prestation livrée ou annulée ne peut plus être attribuée.");
    if (input.assignedToId === order.assignedToId) return;
    const assignee = input.assignedToId ? await activeAssignee(tx, auth, input.assignedToId) : null;
    await tx.serviceOrder.update({ where: { id }, data: { assignedToId: assignee?.id ?? null } });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "service_order.assign",
        entityType: "ServiceOrder",
        entityId: id,
        before: { attribueA: order.assignedTo?.fullName ?? null },
        after: { numero: order.number, attribueA: assignee?.fullName ?? null },
        meta,
      },
      tx,
    );
    if (assignee) {
      await notify(tx, {
        companyId: auth.companyId,
        type: "service_assigned",
        title: `Prestation ${order.number} attribuée`,
        body: `${order.service.name} : elle vous est maintenant attribuée.`,
        link: `/services/prestations/${id}`,
        to: { userIds: [assignee.id] },
        excludeUserId: auth.userId,
      });
    }
  }, TX);
  return getServiceOrder(auth, id);
}

// ---------------------------------------------------------------------------
// Statuts et livraison
// ---------------------------------------------------------------------------

export async function changeServiceStatus(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = serviceStatusSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, auth, id);
    if (order.status === input.status) return;
    if (!SERVICE_STATUS_TRANSITIONS[order.status].includes(input.status)) {
      throw new HttpError(
        409,
        "INVALID_TRANSITION",
        `Impossible de passer de « ${SERVICE_ORDER_STATUS_LABELS[order.status]} » à « ${SERVICE_ORDER_STATUS_LABELS[input.status]} ».`,
      );
    }

    const data: Prisma.ServiceOrderUpdateInput = { status: input.status };
    let credit = 0;
    if (input.status === "DELIVERED") {
      credit = Number(order.total - order.paidAmount);
      if (credit > 0) {
        if (!order.customerId) throw new HttpError(409, "PAYMENT_REQUIRED", `Reste à payer ${formatAmount(credit)} : encaissez le solde avant la livraison (client non identifié).`);
        if (!auth.permissions.has("sales.credit")) throw new HttpError(403, "CREDIT_FORBIDDEN", `Reste à payer ${formatAmount(credit)} : vous n'avez pas le droit de livrer à crédit.`);
        const [customer] = await tx.$queryRaw<{ balance: bigint; creditLimit: bigint; name: string }[]>`
          SELECT "balance", "creditLimit", "name" FROM "customers" WHERE "id" = ${order.customerId}::uuid FOR UPDATE`;
        const available = Math.max(0, Number(customer!.creditLimit) - Number(customer!.balance));
        if (credit > available) {
          throw new HttpError(
            409,
            "CREDIT_LIMIT_EXCEEDED",
            Number(customer!.creditLimit) === 0
              ? `« ${customer!.name} » n'a pas de crédit autorisé : encaissez les ${formatAmount(credit)} restants.`
              : `Crédit disponible pour « ${customer!.name} » : ${formatAmount(available)} ; reste à payer ${formatAmount(credit)}.`,
            { available, due: credit },
          );
        }
        await recordBalanceEntry(tx, {
          companyId: auth.companyId,
          party: { kind: "customer", id: order.customerId },
          type: "SERVICE_CREDIT",
          amount: credit,
          reason: `Prestation ${order.number} (${order.service.name})`,
          sourceType: "service_order",
          sourceId: order.id,
          userId: auth.userId,
        });
        data.creditAmount = BigInt(credit);
      }
      data.deliveredAt = new Date();
    }

    await tx.serviceOrder.update({ where: { id }, data });
    await tx.serviceOrderStatusHistory.create({ data: { serviceOrderId: id, fromStatus: order.status, toStatus: input.status, note: input.note ?? null, changedById: auth.userId } });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "service_order.status",
        entityType: "ServiceOrder",
        entityId: id,
        before: { statut: order.status },
        after: { numero: order.number, statut: input.status, ...(input.note && { note: input.note }), ...(credit > 0 && { credit }) },
        meta,
      },
      tx,
    );
  }, TX);
  return getServiceOrder(auth, id);
}

// ---------------------------------------------------------------------------
// Paiements (acompte, solde) et annulation
// ---------------------------------------------------------------------------

export async function recordServicePayment(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = servicePaymentSchema.parse(rawInput);
  const paymentId = await prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, auth, id);
    if (order.status === "CANCELLED") throw new HttpError(409, "SERVICE_CANCELLED", "Cette prestation est annulée.");
    const due = Number(order.total - order.paidAmount);
    if (due <= 0) throw new HttpError(409, "NOTHING_DUE", "Cette prestation est déjà entièrement payée.");
    if (input.amount > due) throw new HttpError(400, "OVERPAYMENT", `Reste à payer ${formatAmount(due)} : le paiement ne peut pas dépasser ce montant.`, { due });

    const session = await findOpenSession(tx, auth);
    if (!session) throw new HttpError(409, "NO_CASH_SESSION", "Ouvrez une session de caisse avant d'encaisser.");
    const method = await tx.paymentMethod.findFirst({ where: { id: input.paymentMethodId, companyId: auth.companyId, isActive: true } });
    if (!method) throw new HttpError(400, "INVALID_PAYMENT_METHOD", "Mode de paiement inconnu ou désactivé.");
    if (method.requiresReference && !input.reference) throw new HttpError(400, "REFERENCE_REQUIRED", `Indiquez la référence de la transaction ${method.name}.`);
    if (input.tendered !== undefined && input.tendered < input.amount) throw new HttpError(400, "INVALID_TENDERED", "Le montant remis est inférieur au montant payé.");

    const receiptNumber = await nextDocumentNumber(tx, auth.companyId, "RECEIPT");
    const branchId = (await tx.cashRegister.findUniqueOrThrow({ where: { id: session.cashRegister.id }, select: { branchId: true } })).branchId;
    const payment = await tx.payment.create({
      data: {
        companyId: auth.companyId,
        branchId,
        paymentMethodId: method.id,
        amount: BigInt(input.amount),
        amountTendered: method.kind === "CASH" && input.tendered !== undefined ? BigInt(input.tendered) : null,
        reference: input.reference ?? null,
        receiptNumber,
        serviceOrderId: order.id,
        customerId: order.customerId,
        cashSessionId: session.id,
        receivedById: auth.userId,
      },
      select: { id: true },
    });
    await tx.serviceOrder.update({ where: { id }, data: { paidAmount: { increment: BigInt(input.amount) } } });
    // Prestation livrée à crédit : le paiement réduit la créance du client.
    if (order.status === "DELIVERED" && order.customerId) {
      await recordBalanceEntry(tx, {
        companyId: auth.companyId,
        party: { kind: "customer", id: order.customerId },
        type: "CUSTOMER_PAYMENT",
        amount: -input.amount,
        reason: `Règlement ${receiptNumber} (${method.name}) · prestation ${order.number}`,
        sourceType: "receipt",
        sourceId: payment.id,
        userId: auth.userId,
      });
    }
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "service_order.payment",
        entityType: "ServiceOrder",
        entityId: id,
        after: { numero: order.number, recu: receiptNumber, montant: input.amount, mode: method.name, resteApres: due - input.amount },
        meta,
      },
      tx,
    );
    await notify(tx, {
      companyId: auth.companyId,
      type: "payment",
      title: `Paiement de la prestation ${order.number} : ${formatAmount(input.amount)}`,
      body: `${order.service.name}${order.customer ? ` · ${order.customer.name}` : ""} · reçu ${receiptNumber} (${method.name}). Reste à payer : ${formatAmount(due - input.amount)}.`,
      link: `/services/prestations/${id}`,
      to: { permission: "finance.view" },
      excludeUserId: auth.userId,
    });
    return payment.id;
  }, TX);
  return getReceipt(auth, paymentId);
}

export async function cancelServiceOrder(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = cancelServiceOrderSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const order = await lockOrder(tx, auth, id);
    if (order.status === "CANCELLED") throw new HttpError(409, "SERVICE_CANCELLED", "Cette prestation est déjà annulée.");
    if (order.status === "DELIVERED") throw new HttpError(409, "SERVICE_DELIVERED", "Une prestation livrée ne peut plus être annulée.");
    if (order.saleItemId) throw new HttpError(409, "SOLD_IN_CART", "Prestation vendue en caisse : annulez la vente ou faites un retour de cette ligne.");

    const paid = Number(order.paidAmount);
    let refundMethod: string | null = null;
    if (paid > 0) {
      if (!input.refund) throw new HttpError(400, "REFUND_METHOD_REQUIRED", `${formatAmount(paid)} d'acomptes à rembourser : choisissez le mode de remboursement.`);
      const session = await findOpenSession(tx, auth);
      if (!session) throw new HttpError(409, "NO_CASH_SESSION", `${formatAmount(paid)} à rembourser : ouvrez une session de caisse.`);
      const method = await tx.paymentMethod.findFirst({ where: { id: input.refund.paymentMethodId, companyId: auth.companyId, isActive: true } });
      if (!method) throw new HttpError(400, "INVALID_PAYMENT_METHOD", "Mode de remboursement inconnu ou désactivé.");
      // Jamais plus que le solde du mode, ni plus d'espèces que la caisse n'en contient.
      await assertMethodBalance(tx, auth.companyId, method, paid);
      await assertCashAvailable(tx, auth.companyId, session, method, paid);
      refundMethod = method.name;
      const branchId = (await tx.cashRegister.findUniqueOrThrow({ where: { id: session.cashRegister.id }, select: { branchId: true } })).branchId;
      await tx.payment.create({
        data: {
          companyId: auth.companyId,
          branchId,
          paymentMethodId: method.id,
          amount: BigInt(-paid),
          reference: input.refund.reference ?? null,
          serviceOrderId: order.id,
          customerId: order.customerId,
          cashSessionId: session.id,
          receivedById: auth.userId,
        },
      });
    }

    await tx.serviceOrder.update({
      where: { id },
      data: { status: "CANCELLED", paidAmount: 0n, cancelledAt: new Date(), cancelledById: auth.userId, cancelReason: input.reason },
    });
    await tx.serviceOrderStatusHistory.create({ data: { serviceOrderId: id, fromStatus: order.status, toStatus: "CANCELLED", note: input.reason, changedById: auth.userId } });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "service_order.cancel",
        entityType: "ServiceOrder",
        entityId: id,
        before: { statut: order.status },
        after: { numero: order.number, motif: input.reason, rembourse: paid, ...(refundMethod && { modeRemboursement: refundMethod }) },
        meta,
      },
      tx,
    );
  }, TX);
  return getServiceOrder(auth, id);
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

const detailInclude = {
  service: { select: { id: true, name: true, category: { select: { name: true } } } },
  customer: { select: { id: true, name: true, phone: true, address: true, balance: true } },
  assignedTo: { select: { id: true, fullName: true } },
  statusHistory: { orderBy: { changedAt: "asc" } },
  payments: { orderBy: { createdAt: "asc" } },
  saleItem: { select: { sale: { select: { id: true, number: true } } } },
} satisfies Prisma.ServiceOrderInclude;

export async function getServiceOrder(auth: AuthContext, id: string) {
  const o = await prisma.serviceOrder.findFirst({ where: { id, companyId: auth.companyId, ...scopeWhere(auth) }, include: detailInclude });
  if (!o) throw notFound();
  const userIds = [o.createdById, o.cancelledById, ...o.statusHistory.map((h) => h.changedById), ...o.payments.map((p) => p.receivedById)].filter((v): v is string => !!v);
  const [users, methods, company] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: [...new Set(userIds)] } }, select: { id: true, fullName: true } }),
    prisma.paymentMethod.findMany({ where: { id: { in: [...new Set(o.payments.map((p) => p.paymentMethodId))] } }, select: { id: true, name: true } }),
    prisma.company.findUniqueOrThrow({ where: { id: auth.companyId }, select: { name: true, legalName: true, nif: true, rccm: true, address: true, phone: true, email: true, logoUrl: true, invoiceFooter: true, receiptFooter: true } }),
  ]);
  const name = new Map(users.map((u) => [u.id, u.fullName]));
  const method = new Map(methods.map((m) => [m.id, m.name]));
  const due = o.status === "CANCELLED" ? 0 : Number(o.total - o.paidAmount);
  const has = (p: Parameters<typeof auth.permissions.has>[0]) => auth.permissions.has(p);
  const open = isOpen(o.status);
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    statusLabel: SERVICE_ORDER_STATUS_LABELS[o.status],
    service: { id: o.service.id, name: o.service.name, category: o.service.category?.name ?? null },
    customer: o.customer && { ...o.customer, balance: Number(o.customer.balance) },
    assignedTo: o.assignedTo,
    description: o.description,
    price: Number(o.price),
    discount: Number(o.discount),
    total: Number(o.total),
    paidAmount: Number(o.paidAmount),
    due,
    creditAmount: Number(o.creditAmount),
    dueAt: o.dueAt,
    late: open && o.dueAt !== null && o.dueAt.toISOString().slice(0, 10) < today(),
    deliveredAt: o.deliveredAt,
    createdAt: o.createdAt,
    createdBy: name.get(o.createdById) ?? "—",
    cancellation: o.cancelledAt ? { at: o.cancelledAt, by: name.get(o.cancelledById ?? "") ?? "—", reason: o.cancelReason } : null,
    /** Prestation vendue en caisse : facture qui la règle (prix, client et annulation s'y gèrent). */
    sale: o.saleItem?.sale ?? null,
    history: o.statusHistory.map((h) => ({
      id: h.id,
      from: h.fromStatus,
      to: h.toStatus,
      toLabel: SERVICE_ORDER_STATUS_LABELS[h.toStatus],
      note: h.note,
      by: name.get(h.changedById) ?? "—",
      at: h.changedAt,
    })),
    payments: o.payments.map((p) => ({
      id: p.id,
      amount: Number(p.amount),
      method: method.get(p.paymentMethodId) ?? "—",
      reference: p.reference,
      receiptNumber: p.receiptNumber,
      type: p.amount < 0n ? ("refund" as const) : ("payment" as const),
      by: name.get(p.receivedById) ?? "—",
      createdAt: p.createdAt,
      cancelled: p.cancelledAt !== null,
    })),
    nextStatuses: has("services.update") ? SERVICE_STATUS_TRANSITIONS[o.status] : [],
    canEdit: open && has("services.update"),
    canAssign: open && has("services.assign"),
    /** Prix, remise et client modifiables (pas pour une prestation vendue en caisse : ils suivent la facture). */
    canEditPrice: open && has("services.update") && !o.saleItemId,
    canPay: o.status !== "CANCELLED" && due > 0 && has("cash.collect") && !o.saleItemId,
    canCancel: open && has("services.cancel") && !o.saleItemId,
    /** Livraison à crédit possible (sinon, le solde doit être encaissé avant). */
    canDeliverOnCredit: !!o.customerId && has("sales.credit"),
    company,
  };
}
export type ServiceOrderDto = Awaited<ReturnType<typeof getServiceOrder>>;

function listWhere(auth: AuthContext, query: ReturnType<typeof listServiceOrdersQuerySchema.parse>): Prisma.ServiceOrderWhereInput {
  const and: Prisma.ServiceOrderWhereInput[] = [{ companyId: auth.companyId }, scopeWhere(auth)];
  if (query.status) and.push({ status: query.status });
  if (query.state === "open") and.push({ status: { in: ["PENDING", "IN_PROGRESS", "DONE"] } });
  if (query.state === "late") and.push({ status: { in: ["PENDING", "IN_PROGRESS", "DONE"] }, dueAt: { lt: new Date(`${today()}T00:00:00.000Z`) } });
  if (query.state === "unpaid") and.push({ status: { not: "CANCELLED" }, total: { gt: prisma.serviceOrder.fields.paidAmount } });
  if (query.assignedToId === "none") and.push({ assignedToId: null });
  else if (query.assignedToId === "me") and.push({ assignedToId: auth.userId });
  else if (query.assignedToId) and.push({ assignedToId: query.assignedToId });
  if (query.customerId) and.push({ customerId: query.customerId });
  if (query.serviceId) and.push({ serviceId: query.serviceId });
  if (query.from || query.to) {
    and.push({
      createdAt: {
        ...(query.from && { gte: new Date(`${query.from}T00:00:00.000Z`) }),
        ...(query.to && { lt: new Date(new Date(`${query.to}T00:00:00.000Z`).getTime() + 86_400_000) }),
      },
    });
  }
  if (query.q) {
    and.push({
      OR: [
        { number: { contains: query.q, mode: "insensitive" } },
        { description: { contains: query.q, mode: "insensitive" } },
        { customer: { name: { contains: query.q, mode: "insensitive" } } },
        { service: { name: { contains: query.q, mode: "insensitive" } } },
      ],
    });
  }
  return { AND: and };
}

export async function listServiceOrders(auth: AuthContext, rawQuery: unknown) {
  const query = listServiceOrdersQuerySchema.parse(rawQuery);
  const where = listWhere(auth, query);
  const base = { AND: [{ companyId: auth.companyId }, scopeWhere(auth)] };
  const [rows, total, byStatus, late] = await Promise.all([
    prisma.serviceOrder.findMany({
      where,
      include: { service: { select: { id: true, name: true } }, customer: { select: { id: true, name: true } }, assignedTo: { select: { id: true, fullName: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...toSkipTake(query),
    }),
    prisma.serviceOrder.count({ where }),
    prisma.serviceOrder.groupBy({ by: ["status"], where: base, _count: true }),
    prisma.serviceOrder.count({ where: { ...base, status: { in: ["PENDING", "IN_PROGRESS", "DONE"] }, dueAt: { lt: new Date(`${today()}T00:00:00.000Z`) } } }),
  ]);
  const count = (s: ServiceOrderStatus) => byStatus.find((b) => b.status === s)?._count ?? 0;
  return {
    ...toPage(
      rows.map((o) => {
        const open = isOpen(o.status);
        return {
          id: o.id,
          number: o.number,
          status: o.status,
          statusLabel: SERVICE_ORDER_STATUS_LABELS[o.status],
          service: o.service,
          customer: o.customer,
          assignedTo: o.assignedTo,
          description: o.description,
          total: Number(o.total),
          paidAmount: Number(o.paidAmount),
          due: o.status === "CANCELLED" ? 0 : Number(o.total - o.paidAmount),
          dueAt: o.dueAt,
          late: open && o.dueAt !== null && o.dueAt.toISOString().slice(0, 10) < today(),
          createdAt: o.createdAt,
        };
      }),
      total,
      query,
    ),
    /** Compteurs (périmètre de l'utilisateur, sans les autres filtres). */
    summary: { pending: count("PENDING"), inProgress: count("IN_PROGRESS"), done: count("DONE"), late },
  };
}

/** Employés à qui une prestation peut être attribuée (comptes actifs). */
export async function listAssignees(auth: AuthContext) {
  return prisma.user.findMany({ where: { companyId: auth.companyId, status: "ACTIVE" }, select: { id: true, fullName: true }, orderBy: { fullName: "asc" } });
}
