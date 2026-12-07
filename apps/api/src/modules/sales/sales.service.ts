import { checkoutSchema, listAbandonedCartsQuerySchema, listSalesQuerySchema, PAYMENT_STATUS_LABELS, SALE_STATUS_LABELS, type PaymentStatus, type SaleStatus } from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { recordBalanceEntry } from "../../lib/balances.js";
import { toCsv } from "../../lib/csv.js";
import { HttpError } from "../../lib/http-error.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { recordStockMovement } from "../../lib/stock.js";
import type { AuthContext } from "../../types/express.js";
import { findOpenSession } from "../cash/cash-sessions.service.js";
import { formatAmount } from "../partners/partners.shared.js";
import { createOrderForSaleLine } from "../services/service-orders.service.js";
import { catalogPrice, lineName, lockCart, toCartDto, type CartRow } from "./cart.service.js";

type CheckoutParsed = ReturnType<typeof checkoutSchema.parse>;

/**
 * Validation d'une vente (section 4.2), en TOUT OU RIEN dans une seule transaction :
 *   facture numérotée sans trou → lignes au prix et coût figés → sorties de stock (CUMP) →
 *   fiches des prestations vendues (panier mixte) → paiements rattachés à la session de caisse →
 *   reste dû au registre des soldes du client.
 * Le stock et les plafonds sont revérifiés sous verrou au moment de la validation.
 * Double clic / réseau instable : un panier ne peut donner qu'une vente (la 2e demande renvoie la 1re).
 */

export const CHECKOUT_TX = { maxWait: 15_000, timeout: 60_000 } as const;

export async function checkout(auth: AuthContext, cartId: string, rawInput: unknown, meta: RequestMeta) {
  const input = checkoutSchema.parse(rawInput);
  const saleId = await prisma.$transaction(async (tx) => {
    const cart = await lockCart(tx, auth, cartId);
    if (cart.status === "CONVERTED" && cart.saleId) return cart.saleId; // déjà validé : même vente
    return checkoutCart(tx, auth, cart, input, meta);
  }, CHECKOUT_TX);

  return getSale(auth, saleId);
}

/** Vente enregistrée hors ligne (application mobile), validée à son arrivée sur le serveur. */
export interface OfflineCheckout {
  /** Session de caisse à laquelle rattacher la vente (celle du moment de la vente, ou la session actuelle). */
  sessionId: string;
  /** Moment réel de la vente. */
  occurredAt: Date;
  /** Anti-doublon : une opération hors ligne ne donne qu'une vente. */
  idempotencyKey: string;
  /** Lignes dont le prix affiché au vendeur était le prix en vigueur au moment de la vente. */
  pricesInForce: Set<string>;
}

/**
 * Validation d'un panier verrouillé, dans la transaction de l'appelant : renvoie l'identifiant de la vente.
 * Commun à la caisse et aux ventes faites hors ligne.
 */
export async function checkoutCart(tx: Prisma.TransactionClient, auth: AuthContext, cart: CartRow, input: CheckoutParsed, meta: RequestMeta, offline?: OfflineCheckout): Promise<string> {
  if (cart.status === "ABANDONED") throw new HttpError(409, "CART_ABANDONED", "Ce panier a été abandonné.");
  if (cart.items.length === 0) throw new HttpError(400, "CART_EMPTY", "Le panier est vide.");

  const session = offline ? { id: offline.sessionId } : await findOpenSession(tx, auth);
  if (!session) throw new HttpError(409, "NO_CASH_SESSION", "Ouvrez une session de caisse avant d'enregistrer une vente.");

  // Prix à jour (fiche produit ou catalogue des services), articles encore proposés, prix modifiés autorisés.
  for (const item of cart.items) {
    if (item.serviceId) {
      if (!item.service || !item.service.isActive) throw new HttpError(409, "SERVICE_INACTIVE", `« ${lineName(item)} » n'est plus proposé : retirez-le du panier.`);
    } else if (!item.product || item.product.archivedAt || !item.product.isActive) {
      throw new HttpError(409, "PRODUCT_ARCHIVED", `« ${item.product?.name ?? "Article"} » n'est plus en vente : retirez-le du panier.`);
    }
    // Prix d'un devis : accordés au moment du devis, ils ne demandent pas le droit de modifier les prix.
    if (item.priceOverridden && !cart.quoteId && !offline?.pricesInForce.has(item.id) && !auth.permissions.has("sales.price_override")) {
      throw new HttpError(403, "PRICE_OVERRIDE_FORBIDDEN", `Le prix de « ${lineName(item)} » a été modifié : vous n'avez pas ce droit.`);
    }
    const price = catalogPrice(item)!;
    if (!item.priceOverridden && item.unitPrice !== price) {
      await tx.cartItem.update({ where: { id: item.id }, data: { unitPrice: price } });
      item.unitPrice = price;
    }
  }
  const dto = await toCartDto(tx, auth, cart);
  const { priced } = dto;
  if (priced.total !== input.expectedTotal) {
    throw new HttpError(409, "CART_CHANGED", `Le total a changé (${formatAmount(priced.total)} au lieu de ${formatAmount(input.expectedTotal)}) : vérifiez le panier.`, {
      total: priced.total,
    });
  }
  if (dto.discount.needsApproval) {
    throw new HttpError(403, "DISCOUNT_APPROVAL_REQUIRED", `Remise de ${dto.discount.pct} % au-delà du plafond de ${dto.discount.maxPct} % : un responsable doit l'autoriser.`);
  }

  // Paiements
  const methods = new Map(
    (await tx.paymentMethod.findMany({ where: { companyId: auth.companyId, id: { in: input.payments.map((p) => p.paymentMethodId) } } })).map((m) => [m.id, m]),
  );
  let paid = 0;
  for (const p of input.payments) {
    const method = methods.get(p.paymentMethodId);
    if (!method || !method.isActive) throw new HttpError(400, "INVALID_PAYMENT_METHOD", "Mode de paiement inconnu ou désactivé.");
    if (method.requiresReference && !p.reference) throw new HttpError(400, "REFERENCE_REQUIRED", `Indiquez la référence de la transaction ${method.name}.`);
    if (p.tendered !== undefined && p.tendered < p.amount) throw new HttpError(400, "INVALID_TENDERED", "Le montant remis est inférieur au montant payé.");
    paid += p.amount;
  }
  if (paid > priced.total) {
    throw new HttpError(400, "OVERPAYMENT", `Les paiements (${formatAmount(paid)}) dépassent le total (${formatAmount(priced.total)}) : la monnaie se rend, elle ne s'enregistre pas.`);
  }

  // Reste dû : vente à crédit, client identifié, dans la limite de son plafond.
  const due = priced.total - paid;
  if (due > 0) {
    if (!cart.customer) throw new HttpError(409, "CUSTOMER_REQUIRED", `Reste à payer ${formatAmount(due)} : une vente à crédit exige un client identifié.`);
    if (!auth.permissions.has("sales.credit")) throw new HttpError(403, "CREDIT_FORBIDDEN", `Reste à payer ${formatAmount(due)} : vous n'avez pas le droit de vendre à crédit.`);
    const [customer] = await tx.$queryRaw<{ balance: bigint; creditLimit: bigint; name: string; archivedAt: Date | null }[]>`
      SELECT "balance", "creditLimit", "name", "archivedAt" FROM "customers" WHERE "id" = ${cart.customer.id}::uuid FOR UPDATE`;
    if (!customer || customer.archivedAt) throw new HttpError(409, "CUSTOMER_ARCHIVED", "Ce client est archivé.");
    const available = Math.max(0, Number(customer.creditLimit) - Number(customer.balance));
    if (due > available) {
      throw new HttpError(
        409,
        "CREDIT_LIMIT",
        Number(customer.creditLimit) === 0
          ? `« ${customer.name} » n'a pas de crédit autorisé (plafond à 0) : la vente doit être payée en totalité.`
          : `Crédit insuffisant pour « ${customer.name} » : ${formatAmount(available)} disponible(s), ${formatAmount(due)} demandé(s).`,
        { available, due },
      );
    }
  }

  // Devis transformé : il doit être encore valable, et ne sert qu'une fois.
  if (cart.quoteId) {
    const [quote] = await tx.$queryRaw<{ status: string; number: string; validUntil: Date | null }[]>`
      SELECT "status", "number", "validUntil" FROM "quotes" WHERE "id" = ${cart.quoteId}::uuid FOR UPDATE`;
    if (!quote || quote.status === "CONVERTED" || quote.status === "REFUSED") {
      throw new HttpError(409, "QUOTE_NOT_VALID", `Le devis ${quote?.number ?? ""} a déjà été transformé ou refusé.`);
    }
  }

  // Vente
  const number = await nextDocumentNumber(tx, auth.companyId, "INVOICE");
  const sale = await tx.sale.create({
    data: {
      companyId: auth.companyId,
      branchId: cart.branchId,
      number,
      customerId: cart.customer?.id ?? null,
      sellerId: auth.userId,
      cashSessionId: session.id,
      paymentStatus: paid === 0 ? "UNPAID" : due > 0 ? "PARTIAL" : "PAID",
      subtotal: BigInt(priced.subtotal),
      discountTotal: BigInt(priced.discountTotal),
      vatTotal: BigInt(priced.vatTotal),
      total: BigInt(priced.total),
      paidAmount: BigInt(paid),
      note: input.note ?? null,
      idempotencyKey: offline?.idempotencyKey ?? `cart:${cart.id}`,
      ...(offline && { createdAt: offline.occurredAt }),
      discountApprovedById: dto.discount.pct > dto.discount.maxPct && !dto.discount.canOverride ? cart.discountApprovedById : null,
    },
    select: { id: true },
  });

  // Lignes et sorties de stock (coût figé au CUMP du moment, pour les marges).
  let costTotal = 0;
  for (const [index, item] of cart.items.entries()) {
    const line = priced.lines[index]!;
    const quantity = Number(item.quantity);
    // Prestation : pas de stock ni de coût d'achat ; sa fiche de prestation est créée, réglée par cette facture.
    if (item.service) {
      const saleItem = await tx.saleItem.create({
        data: {
          saleId: sale.id,
          serviceId: item.service.id,
          description: item.service.name,
          quantity,
          unitPrice: item.unitPrice,
          discountAmount: BigInt(line.lineDiscount + line.globalShare),
          vatRate: priced.vatRate,
          lineTotal: BigInt(line.net),
          unitCost: 0n,
        },
        select: { id: true },
      });
      await createOrderForSaleLine(tx, auth, {
        saleId: sale.id,
        saleNumber: number,
        saleItemId: saleItem.id,
        branchId: cart.branchId,
        serviceId: item.service.id,
        serviceName: item.service.name,
        quantity,
        customer: cart.customer && { id: cart.customer.id, name: cart.customer.name },
        gross: line.gross,
        discount: line.lineDiscount + line.globalShare,
        net: line.net,
      });
      continue;
    }
    const product = item.product!;
    let unitCost = Number(product.purchasePrice);
    if (product.trackStock) {
      const movement = await recordStockMovement(tx, {
        companyId: auth.companyId,
        branchId: cart.branchId,
        productId: product.id,
        type: "SALE",
        quantity: -quantity,
        reason: `Vente ${number}`,
        sourceType: "sale",
        sourceId: sale.id,
        userId: auth.userId,
      });
      unitCost = movement.unitCost;
    }
    costTotal += Math.round(unitCost * quantity);
    await tx.saleItem.create({
      data: {
        saleId: sale.id,
        productId: product.id,
        description: product.name,
        quantity,
        unitPrice: item.unitPrice,
        discountAmount: BigInt(line.lineDiscount + line.globalShare),
        vatRate: priced.vatRate,
        lineTotal: BigInt(line.net),
        unitCost: BigInt(unitCost),
      },
    });
  }

  for (const p of input.payments) {
    const method = methods.get(p.paymentMethodId)!;
    await tx.payment.create({
      data: {
        companyId: auth.companyId,
        branchId: cart.branchId,
        paymentMethodId: p.paymentMethodId,
        amount: BigInt(p.amount),
        amountTendered: method.kind === "CASH" && p.tendered !== undefined ? BigInt(p.tendered) : null,
        reference: p.reference ?? null,
        saleId: sale.id,
        customerId: cart.customer?.id ?? null,
        cashSessionId: session.id,
        receivedById: auth.userId,
        ...(offline && { createdAt: offline.occurredAt }),
      },
    });
  }

  if (due > 0) {
    await recordBalanceEntry(tx, {
      companyId: auth.companyId,
      party: { kind: "customer", id: cart.customer!.id },
      type: "SALE_CREDIT",
      amount: due,
      reason: `Vente ${number}`,
      sourceType: "sale",
      sourceId: sale.id,
      userId: auth.userId,
    });
  }

  await tx.sale.update({ where: { id: sale.id }, data: { costTotal: BigInt(costTotal) } });
  await tx.cart.update({ where: { id: cart.id }, data: { status: "CONVERTED", saleId: sale.id } });
  if (cart.quoteId) await tx.quote.update({ where: { id: cart.quoteId }, data: { status: "CONVERTED", saleId: sale.id } });
  await writeAudit(
    {
      companyId: auth.companyId,
      userId: auth.userId,
      action: "sale.create",
      entityType: "Sale",
      entityId: sale.id,
      after: {
        numero: number,
        total: priced.total,
        paye: paid,
        credit: due,
        remise: priced.discountTotal,
        client: cart.customer?.name ?? "Client comptoir",
        ...(offline && { horsLigne: true, venduLe: offline.occurredAt.toISOString() }),
        ...(dto.discount.approvedBy && dto.discount.pct > dto.discount.maxPct && { remiseAutoriseePar: dto.discount.approvedBy }),
      },
      meta,
    },
    tx,
  );
  return sale.id;
}


// ---------------------------------------------------------------------------
// Consultation
// ---------------------------------------------------------------------------

const saleInclude = {
  customer: { select: { id: true, name: true, phone: true, address: true, balance: true } },
  seller: { select: { id: true, fullName: true } },
  cashSession: { select: { id: true, status: true, cashRegister: { select: { name: true } } } },
  items: {
    orderBy: { id: "asc" },
    include: { product: { select: { reference: true, unit: { select: { symbol: true, allowsDecimal: true } } } }, serviceOrder: { select: { id: true, number: true, status: true } } },
  },
  payments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  returns: { orderBy: { createdAt: "asc" } },
} satisfies Prisma.SaleInclude;

/** Périmètre « ses propres ventes » : un vendeur ne voit que les siennes. */
const scopeWhere = (auth: AuthContext): Prisma.SaleWhereInput => (auth.scopes.get("sales.view") === "own" ? { sellerId: auth.userId } : {});

const companyPrintSelect = {
  name: true,
  legalName: true,
  nif: true,
  rccm: true,
  address: true,
  phone: true,
  email: true,
  logoUrl: true,
  invoiceFooter: true,
  receiptFooter: true,
  vatEnabled: true,
} satisfies Prisma.CompanySelect;

export async function getSale(auth: AuthContext, id: string) {
  const sale = await prisma.sale.findFirst({ where: { id, companyId: auth.companyId, ...scopeWhere(auth) }, include: saleInclude });
  if (!sale) throw new HttpError(404, "SALE_NOT_FOUND", "Vente introuvable.");
  const userIds = [...new Set([sale.discountApprovedById, sale.cancelledById, ...sale.returns.map((r) => r.createdById)].filter((v): v is string => !!v))];
  const [methods, company, users] = await Promise.all([
    prisma.paymentMethod.findMany({ where: { id: { in: sale.payments.map((p) => p.paymentMethodId) } }, select: { id: true, name: true, kind: true } }),
    prisma.company.findUniqueOrThrow({ where: { id: auth.companyId }, select: companyPrintSelect }),
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }),
  ]);
  const methodBy = new Map(methods.map((m) => [m.id, m]));
  const userBy = new Map(users.map((u) => [u.id, u.fullName]));
  const returnBy = new Map(sale.returns.map((r) => [r.id, r.number]));

  const payments = sale.payments.map((p) => ({
    id: p.id,
    method: methodBy.get(p.paymentMethodId)?.name ?? "—",
    kind: methodBy.get(p.paymentMethodId)?.kind ?? "OTHER",
    /** sale : encaissé à la vente ; receipt : règlement ultérieur (reçu) ; refund : remboursement d'un avoir. */
    type: p.saleReturnId ? ("refund" as const) : p.receiptNumber ? ("receipt" as const) : ("sale" as const),
    receiptNumber: p.receiptNumber,
    returnNumber: p.saleReturnId ? (returnBy.get(p.saleReturnId) ?? null) : null,
    amount: Number(p.amount),
    tendered: p.amountTendered === null ? null : Number(p.amountTendered),
    change: p.amountTendered === null ? 0 : Number(p.amountTendered) - Number(p.amount),
    reference: p.reference,
    cancelled: p.cancelledAt !== null,
    createdAt: p.createdAt,
  }));
  const total = Number(sale.total);
  const returned = Number(sale.returnedAmount);
  const paid = Number(sale.paidAmount);
  const cancelled = sale.status === "CANCELLED";
  const activePayments = payments.filter((p) => !p.cancelled);
  return {
    id: sale.id,
    number: sale.number,
    createdAt: sale.createdAt,
    status: sale.status as SaleStatus,
    statusLabel: SALE_STATUS_LABELS[sale.status as SaleStatus],
    paymentStatus: sale.paymentStatus as PaymentStatus,
    paymentStatusLabel: PAYMENT_STATUS_LABELS[sale.paymentStatus as PaymentStatus],
    customer: sale.customer && { id: sale.customer.id, name: sale.customer.name, phone: sale.customer.phone, address: sale.customer.address, balance: Number(sale.customer.balance) },
    seller: sale.seller,
    cashRegister: sale.cashSession?.cashRegister.name ?? null,
    cashSessionId: sale.cashSession?.id ?? null,
    items: sale.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      serviceId: i.serviceId,
      /** Prestation vendue : sa fiche de suivi (n°, statut). */
      serviceOrder: i.serviceOrder && { id: i.serviceOrder.id, number: i.serviceOrder.number, status: i.serviceOrder.status },
      reference: i.product?.reference ?? null,
      description: i.description,
      unit: i.product?.unit?.symbol ?? null,
      // Une prestation se compte en unités entières.
      allowsDecimal: i.serviceId ? false : i.product?.unit ? i.product.unit.allowsDecimal : true,
      quantity: Number(i.quantity),
      returnedQuantity: Number(i.returnedQuantity),
      unitPrice: Number(i.unitPrice),
      discountAmount: Number(i.discountAmount),
      lineTotal: Number(i.lineTotal),
      // Coût et marge : réservés à ceux qui consultent les rapports.
      ...(auth.permissions.has("reports.view") && { unitCost: Number(i.unitCost) }),
    })),
    subtotal: Number(sale.subtotal),
    discountTotal: Number(sale.discountTotal),
    vatTotal: Number(sale.vatTotal),
    total,
    returnedAmount: returned,
    paidAmount: paid,
    due: cancelled ? 0 : Math.max(0, total - returned - paid),
    change: activePayments.filter((p) => p.type === "sale").reduce((s, p) => s + p.change, 0),
    ...(auth.permissions.has("reports.view") && { costTotal: Number(sale.costTotal), margin: total - Number(sale.costTotal) }),
    discountApprovedBy: sale.discountApprovedById ? (userBy.get(sale.discountApprovedById) ?? null) : null,
    note: sale.note,
    payments,
    returns: sale.returns.map((r) => ({
      id: r.id,
      number: r.number,
      createdAt: r.createdAt,
      reason: r.reason,
      total: Number(r.creditAmount + r.refundAmount),
      creditAmount: Number(r.creditAmount),
      refundAmount: Number(r.refundAmount),
      createdBy: userBy.get(r.createdById) ?? "—",
    })),
    cancellation: cancelled ? { at: sale.cancelledAt, by: sale.cancelledById ? (userBy.get(sale.cancelledById) ?? "—") : "—", reason: sale.cancelReason } : null,
    /** Annulation complète possible : vente sans retour, caisse de la vente encore ouverte. */
    canCancel: sale.status === "COMPLETED" && sale.cashSession?.status === "OPEN" && activePayments.every((p) => p.type === "sale"),
    /** Retour possible : il reste des articles non retournés. */
    canReturn: !cancelled && sale.items.some((i) => Number(i.quantity) > Number(i.returnedQuantity)),
    company,
  };
}
export type SaleDto = Awaited<ReturnType<typeof getSale>>;

function listWhere(auth: AuthContext, query: ReturnType<typeof listSalesQuerySchema.parse>): Prisma.SaleWhereInput {
  return {
    companyId: auth.companyId,
    ...scopeWhere(auth),
    ...(query.sellerId && { sellerId: query.sellerId }),
    ...(query.customerId && { customerId: query.customerId }),
    ...(query.cashSessionId && { cashSessionId: query.cashSessionId }),
    ...(query.paymentStatus && { paymentStatus: query.paymentStatus, status: { not: "CANCELLED" } }),
    ...((query.from || query.to) && {
      createdAt: {
        ...(query.from && { gte: new Date(`${query.from}T00:00:00.000Z`) }),
        ...(query.to && { lt: new Date(new Date(`${query.to}T00:00:00.000Z`).getTime() + 86_400_000) }),
      },
    }),
    ...(query.q && {
      OR: [{ number: { contains: query.q, mode: "insensitive" } }, { customer: { name: { contains: query.q, mode: "insensitive" } } }],
    }),
  };
}

const toListItem = (s: Prisma.SaleGetPayload<{ include: { customer: { select: { id: true; name: true } }; seller: { select: { id: true; fullName: true } }; _count: { select: { items: true } } } }>) => {
  const total = Number(s.total);
  const returned = Number(s.returnedAmount);
  const paid = Number(s.paidAmount);
  return {
    id: s.id,
    number: s.number,
    createdAt: s.createdAt,
    status: s.status as SaleStatus,
    statusLabel: SALE_STATUS_LABELS[s.status as SaleStatus],
    paymentStatus: s.paymentStatus as PaymentStatus,
    customer: s.customer,
    seller: s.seller,
    itemsCount: s._count.items,
    total,
    returnedAmount: returned,
    paidAmount: paid,
    due: s.status === "CANCELLED" ? 0 : Math.max(0, total - returned - paid),
  };
};

const listInclude = { customer: { select: { id: true, name: true } }, seller: { select: { id: true, fullName: true } }, _count: { select: { items: true } } } as const;

export async function listSales(auth: AuthContext, rawQuery: unknown) {
  const query = listSalesQuerySchema.parse(rawQuery);
  const where = listWhere(auth, query);
  const [rows, total, sums] = await Promise.all([
    prisma.sale.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: listInclude, ...toSkipTake(query) }),
    prisma.sale.count({ where }),
    prisma.sale.aggregate({ where: { AND: [where, { status: { not: "CANCELLED" } }] }, _sum: { total: true, paidAmount: true, returnedAmount: true } }),
  ]);
  const sumTotal = Number(sums._sum.total ?? 0);
  const sumReturned = Number(sums._sum.returnedAmount ?? 0);
  const sumPaid = Number(sums._sum.paidAmount ?? 0);
  return {
    ...toPage(rows.map(toListItem), total, query),
    /** Ventes non annulées : chiffre d'affaires net des retours, encaissé net, reste dû. */
    summary: { total: sumTotal - sumReturned, paid: sumPaid, due: sumTotal - sumReturned - sumPaid },
  };
}

/** Export CSV pour Excel (mêmes filtres que l'historique). */
export async function exportSalesCsv(auth: AuthContext, rawQuery: unknown): Promise<string> {
  const query = listSalesQuerySchema.parse({ ...(rawQuery as object), page: 1, pageSize: 100 });
  const rows = await prisma.sale.findMany({ where: listWhere(auth, query), orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: listInclude, take: 100_000 });
  return toCsv([
    ["Facture", "Date", "Client", "Vendeur", "État", "Paiement", "Articles", "Total (GNF)", "Retourné (GNF)", "Encaissé (GNF)", "Reste dû (GNF)"],
    ...rows.map(toListItem).map((s) => [
      s.number,
      s.createdAt.toISOString().replace("T", " ").slice(0, 16),
      s.customer?.name ?? "Client comptoir",
      s.seller.fullName,
      s.statusLabel,
      s.status === "CANCELLED" ? "—" : PAYMENT_STATUS_LABELS[s.paymentStatus],
      s.itemsCount,
      s.total,
      s.returnedAmount,
      s.paidAmount,
      s.due,
    ]),
  ]);
}

/** Paniers abandonnés, pour contrôle (un vendeur limité à « ses ventes » ne voit que les siens). */
export async function listAbandonedCarts(auth: AuthContext, rawQuery: unknown) {
  const query = listAbandonedCartsQuerySchema.parse(rawQuery);
  const where: Prisma.CartWhereInput = {
    companyId: auth.companyId,
    status: "ABANDONED",
    items: { some: {} },
    ...(auth.scopes.get("sales.view") === "own" && { userId: auth.userId }),
    ...((query.from || query.to) && {
      updatedAt: {
        ...(query.from && { gte: new Date(`${query.from}T00:00:00.000Z`) }),
        ...(query.to && { lt: new Date(new Date(`${query.to}T00:00:00.000Z`).getTime() + 86_400_000) }),
      },
    }),
  };
  const [rows, total] = await Promise.all([
    prisma.cart.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      include: {
        user: { select: { id: true, fullName: true } },
        customer: { select: { name: true } },
        items: { orderBy: { sortOrder: "asc" }, include: { product: { select: { name: true } }, service: { select: { name: true } } } },
      },
      ...toSkipTake(query),
    }),
    prisma.cart.count({ where }),
  ]);
  return toPage(
    rows.map((c) => ({
      id: c.id,
      abandonedAt: c.updatedAt,
      createdAt: c.createdAt,
      user: c.user,
      customer: c.customer?.name ?? null,
      lines: c.items.map((i) => ({ name: i.product?.name ?? i.service?.name ?? "—", quantity: Number(i.quantity), unitPrice: Number(i.unitPrice) })),
      total: c.items.reduce((s, i) => s + Math.round(Number(i.quantity) * Number(i.unitPrice)), 0),
    })),
    total,
    query,
  );
}
