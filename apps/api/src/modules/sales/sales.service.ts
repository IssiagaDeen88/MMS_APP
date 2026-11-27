import { checkoutSchema, listSalesQuerySchema, PAYMENT_STATUS_LABELS, SALE_STATUS_LABELS, type PaymentStatus, type SaleStatus } from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { recordBalanceEntry } from "../../lib/balances.js";
import { HttpError } from "../../lib/http-error.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { recordStockMovement } from "../../lib/stock.js";
import type { AuthContext } from "../../types/express.js";
import { findOpenSession } from "../cash/cash-sessions.service.js";
import { formatAmount } from "../partners/partners.shared.js";
import { lockCart, toCartDto } from "./cart.service.js";

/**
 * Validation d'une vente (section 4.2), en TOUT OU RIEN dans une seule transaction :
 *   facture numérotée sans trou → lignes au prix et coût figés → sorties de stock (CUMP) →
 *   paiements rattachés à la session de caisse → reste dû au registre des soldes du client.
 * Le stock et les plafonds sont revérifiés sous verrou au moment de la validation.
 * Double clic / réseau instable : un panier ne peut donner qu'une vente (la 2e demande renvoie la 1re).
 */

const CHECKOUT_TX = { maxWait: 15_000, timeout: 60_000 } as const;

export async function checkout(auth: AuthContext, cartId: string, rawInput: unknown, meta: RequestMeta) {
  const input = checkoutSchema.parse(rawInput);
  const saleId = await prisma.$transaction(async (tx) => {
    const cart = await lockCart(tx, auth, cartId);
    if (cart.status === "CONVERTED" && cart.saleId) return cart.saleId; // déjà validé : même vente
    if (cart.status === "ABANDONED") throw new HttpError(409, "CART_ABANDONED", "Ce panier a été abandonné.");
    if (cart.items.length === 0) throw new HttpError(400, "CART_EMPTY", "Le panier est vide.");

    const session = await findOpenSession(tx, auth);
    if (!session) throw new HttpError(409, "NO_CASH_SESSION", "Ouvrez une session de caisse avant d'enregistrer une vente.");

    // Prix à jour (fiche produit), produits encore en vente, prix modifiés autorisés.
    for (const item of cart.items) {
      if (!item.product || item.product.archivedAt || !item.product.isActive) {
        throw new HttpError(409, "PRODUCT_ARCHIVED", `« ${item.product?.name ?? "Article"} » n'est plus en vente : retirez-le du panier.`);
      }
      if (item.priceOverridden && !auth.permissions.has("sales.price_override")) {
        throw new HttpError(403, "PRICE_OVERRIDE_FORBIDDEN", `Le prix de « ${item.product.name} » a été modifié : vous n'avez pas ce droit.`);
      }
      if (!item.priceOverridden && item.unitPrice !== item.product.salePrice) {
        await tx.cartItem.update({ where: { id: item.id }, data: { unitPrice: item.product.salePrice } });
        item.unitPrice = item.product.salePrice;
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
        idempotencyKey: `cart:${cart.id}`,
        discountApprovedById: dto.discount.pct > dto.discount.maxPct && !dto.discount.canOverride ? cart.discountApprovedById : null,
      },
      select: { id: true },
    });

    // Lignes et sorties de stock (coût figé au CUMP du moment, pour les marges).
    let costTotal = 0;
    for (const [index, item] of cart.items.entries()) {
      const product = item.product!;
      const line = priced.lines[index]!;
      const quantity = Number(item.quantity);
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
          ...(dto.discount.approvedBy && dto.discount.pct > dto.discount.maxPct && { remiseAutoriseePar: dto.discount.approvedBy }),
        },
        meta,
      },
      tx,
    );
    return sale.id;
  }, CHECKOUT_TX);

  return getSale(auth, saleId);
}

// ---------------------------------------------------------------------------
// Consultation
// ---------------------------------------------------------------------------

const saleInclude = {
  customer: { select: { id: true, name: true, phone: true, address: true, balance: true } },
  seller: { select: { id: true, fullName: true } },
  cashSession: { select: { id: true, cashRegister: { select: { name: true } } } },
  items: { orderBy: { id: "asc" }, include: { product: { select: { reference: true, unit: { select: { symbol: true } } } } } },
  payments: { where: { cancelledAt: null }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.SaleInclude;

/** Périmètre « ses propres ventes » : un vendeur ne voit que les siennes. */
const scopeWhere = (auth: AuthContext): Prisma.SaleWhereInput => (auth.scopes.get("sales.view") === "own" ? { sellerId: auth.userId } : {});

export async function getSale(auth: AuthContext, id: string) {
  const sale = await prisma.sale.findFirst({ where: { id, companyId: auth.companyId, ...scopeWhere(auth) }, include: saleInclude });
  if (!sale) throw new HttpError(404, "SALE_NOT_FOUND", "Vente introuvable.");
  const [methods, company, approver] = await Promise.all([
    prisma.paymentMethod.findMany({ where: { id: { in: sale.payments.map((p) => p.paymentMethodId) } }, select: { id: true, name: true, kind: true } }),
    prisma.company.findUniqueOrThrow({
      where: { id: auth.companyId },
      select: { name: true, legalName: true, nif: true, rccm: true, address: true, phone: true, email: true, logoUrl: true, invoiceFooter: true, receiptFooter: true, vatEnabled: true },
    }),
    sale.discountApprovedById ? prisma.user.findUnique({ where: { id: sale.discountApprovedById }, select: { fullName: true } }) : null,
  ]);
  const methodBy = new Map(methods.map((m) => [m.id, m]));
  const payments = sale.payments.map((p) => ({
    id: p.id,
    method: methodBy.get(p.paymentMethodId)?.name ?? "—",
    kind: methodBy.get(p.paymentMethodId)?.kind ?? "OTHER",
    amount: Number(p.amount),
    tendered: p.amountTendered === null ? null : Number(p.amountTendered),
    change: p.amountTendered === null ? 0 : Number(p.amountTendered) - Number(p.amount),
    reference: p.reference,
    createdAt: p.createdAt,
  }));
  const total = Number(sale.total);
  const paid = Number(sale.paidAmount);
  return {
    id: sale.id,
    number: sale.number,
    createdAt: sale.createdAt,
    status: sale.status as SaleStatus,
    statusLabel: SALE_STATUS_LABELS[sale.status as SaleStatus],
    paymentStatus: sale.paymentStatus as PaymentStatus,
    paymentStatusLabel: PAYMENT_STATUS_LABELS[sale.paymentStatus as PaymentStatus],
    customer: sale.customer && { id: sale.customer.id, name: sale.customer.name, phone: sale.customer.phone, address: sale.customer.address },
    seller: sale.seller,
    cashRegister: sale.cashSession?.cashRegister.name ?? null,
    cashSessionId: sale.cashSession?.id ?? null,
    items: sale.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      reference: i.product?.reference ?? null,
      description: i.description,
      unit: i.product?.unit?.symbol ?? null,
      quantity: Number(i.quantity),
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
    paidAmount: paid,
    due: total - paid,
    change: payments.reduce((s, p) => s + p.change, 0),
    ...(auth.permissions.has("reports.view") && { costTotal: Number(sale.costTotal), margin: total - Number(sale.costTotal) }),
    discountApprovedBy: approver?.fullName ?? null,
    note: sale.note,
    payments,
    company,
  };
}
export type SaleDto = Awaited<ReturnType<typeof getSale>>;

export async function listSales(auth: AuthContext, rawQuery: unknown) {
  const query = listSalesQuerySchema.parse(rawQuery);
  const where: Prisma.SaleWhereInput = {
    companyId: auth.companyId,
    ...scopeWhere(auth),
    ...(query.sellerId && { sellerId: query.sellerId }),
    ...(query.customerId && { customerId: query.customerId }),
    ...(query.cashSessionId && { cashSessionId: query.cashSessionId }),
    ...(query.paymentStatus && { paymentStatus: query.paymentStatus }),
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
  const [rows, total, sums] = await Promise.all([
    prisma.sale.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: { customer: { select: { id: true, name: true } }, seller: { select: { id: true, fullName: true } }, _count: { select: { items: true } } },
      ...toSkipTake(query),
    }),
    prisma.sale.count({ where }),
    prisma.sale.aggregate({ where: { ...where, status: { not: "CANCELLED" } }, _sum: { total: true, paidAmount: true } }),
  ]);
  return {
    ...toPage(
      rows.map((s) => ({
        id: s.id,
        number: s.number,
        createdAt: s.createdAt,
        status: s.status,
        paymentStatus: s.paymentStatus,
        customer: s.customer,
        seller: s.seller,
        itemsCount: s._count.items,
        total: Number(s.total),
        paidAmount: Number(s.paidAmount),
        due: Number(s.total) - Number(s.paidAmount),
      })),
      total,
      query,
    ),
    summary: { total: Number(sums._sum.total ?? 0), paid: Number(sums._sum.paidAmount ?? 0), due: Number(sums._sum.total ?? 0) - Number(sums._sum.paidAmount ?? 0) },
  };
}
