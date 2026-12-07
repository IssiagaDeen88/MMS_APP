import { createQuoteSchema, listQuotesQuerySchema, QUOTE_STATE_LABELS, type QuoteState } from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";
import { cartInclude, lineName, lockCart, lockUserCarts, setAsideOpenCarts, toCartDto } from "./cart.service.js";

/**
 * Devis / facture proforma (section 4.2) : le panier est enregistré comme devis (DEV-…), imprimé,
 * puis transformé en vente plus tard, aux prix du devis (le stock est revérifié à la validation).
 * Aucun effet sur le stock ni sur la caisse.
 */

const notFound = () => new HttpError(404, "QUOTE_NOT_FOUND", "Devis introuvable.");

/** Fin de journée (Conakry = UTC), N jours après aujourd'hui. */
const endOfDayIn = (days: number) => {
  const d = new Date();
  d.setUTCHours(23, 59, 59, 999);
  return new Date(d.getTime() + days * 86_400_000);
};

function stateOf(q: { status: string; validUntil: Date | null }): QuoteState {
  if (q.status === "CONVERTED") return "converted";
  if (q.status === "REFUSED") return "refused";
  return q.validUntil && q.validUntil.getTime() < Date.now() ? "expired" : "valid";
}

const scopeWhere = (auth: AuthContext): Prisma.QuoteWhereInput => (auth.scopes.get("sales.view") === "own" ? { createdById: auth.userId } : {});

/** Le panier devient un devis ; le panier est ensuite vidé pour le client suivant. */
export async function createQuoteFromCart(auth: AuthContext, cartId: string, rawInput: unknown, meta: RequestMeta) {
  const input = createQuoteSchema.parse(rawInput);
  const id = await prisma.$transaction(async (tx) => {
    await lockUserCarts(tx, auth);
    const cart = await lockCart(tx, auth, cartId);
    if (cart.status !== "OPEN" && cart.status !== "ON_HOLD") throw new HttpError(409, "CART_CLOSED", "Ce panier n'est plus modifiable.");
    if (cart.items.length === 0) throw new HttpError(400, "CART_EMPTY", "Le panier est vide.");
    if (cart.items.some((i) => (i.serviceId ? !i.service?.isActive : !i.product || i.product.archivedAt))) {
      throw new HttpError(409, "PRODUCT_ARCHIVED", "Retirez du panier les articles ou prestations qui ne sont plus proposés.");
    }
    const dto = await toCartDto(tx, auth, cart);
    if (dto.discount.needsApproval) {
      throw new HttpError(403, "DISCOUNT_APPROVAL_REQUIRED", `Remise de ${dto.discount.pct} % au-delà du plafond de ${dto.discount.maxPct} % : un responsable doit l'autoriser.`);
    }

    const number = await nextDocumentNumber(tx, auth.companyId, "QUOTE");
    const quote = await tx.quote.create({
      data: {
        companyId: auth.companyId,
        branchId: cart.branchId,
        number,
        customerId: cart.customer?.id ?? null,
        validUntil: endOfDayIn(input.validityDays),
        subtotal: BigInt(dto.priced.subtotal),
        discountTotal: BigInt(dto.priced.discountTotal),
        vatTotal: BigInt(dto.priced.vatTotal),
        total: BigInt(dto.priced.total),
        note: input.note ?? null,
        createdById: auth.userId,
        items: {
          create: cart.items.map((item, i) => ({
            productId: item.productId,
            serviceId: item.serviceId,
            description: lineName(item),
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discountAmount: BigInt(dto.priced.lines[i]!.lineDiscount + dto.priced.lines[i]!.globalShare),
            lineTotal: BigInt(dto.priced.lines[i]!.net),
          })),
        },
      },
      select: { id: true },
    });

    // Panier vidé (le devis garde tout) : prêt pour le client suivant.
    await tx.cartItem.deleteMany({ where: { cartId } });
    await tx.cart.update({
      where: { id: cartId },
      data: { customerId: null, label: null, globalDiscount: 0n, globalDiscountPct: null, discountApprovedById: null, discountApprovedPct: null, discountApprovedAt: null, quoteId: null },
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "quote.create",
        entityType: "Quote",
        entityId: quote.id,
        after: { numero: number, total: dto.priced.total, client: cart.customer?.name ?? null, validiteJours: input.validityDays },
        meta,
      },
      tx,
    );
    return quote.id;
  }, TX_OPTIONS);
  return getQuote(auth, id);
}

export async function listQuotes(auth: AuthContext, rawQuery: unknown) {
  const query = listQuotesQuerySchema.parse(rawQuery);
  const now = new Date();
  const stateWhere: Record<QuoteState, Prisma.QuoteWhereInput> = {
    valid: { status: { in: ["DRAFT", "SENT", "ACCEPTED"] }, OR: [{ validUntil: null }, { validUntil: { gte: now } }] },
    expired: { status: { in: ["DRAFT", "SENT", "ACCEPTED", "EXPIRED"] }, validUntil: { lt: now } },
    converted: { status: "CONVERTED" },
    refused: { status: "REFUSED" },
  };
  const where: Prisma.QuoteWhereInput = {
    companyId: auth.companyId,
    ...scopeWhere(auth),
    ...(query.state && stateWhere[query.state]),
    ...(query.q && { AND: [{ OR: [{ number: { contains: query.q, mode: "insensitive" } }, { customer: { name: { contains: query.q, mode: "insensitive" } } }] }] }),
  };
  const [rows, total] = await Promise.all([
    prisma.quote.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: { customer: { select: { id: true, name: true } }, _count: { select: { items: true } } },
      ...toSkipTake(query),
    }),
    prisma.quote.count({ where }),
  ]);
  return toPage(
    rows.map((q) => {
      const state = stateOf(q);
      return { id: q.id, number: q.number, createdAt: q.createdAt, validUntil: q.validUntil, customer: q.customer, itemsCount: q._count.items, total: Number(q.total), state, stateLabel: QUOTE_STATE_LABELS[state] };
    }),
    total,
    query,
  );
}

export async function getQuote(auth: AuthContext, id: string) {
  const q = await prisma.quote.findFirst({
    where: { id, companyId: auth.companyId, ...scopeWhere(auth) },
    include: {
      customer: { select: { id: true, name: true, phone: true, address: true } },
      items: { orderBy: { id: "asc" }, include: { product: { select: { reference: true, unit: { select: { symbol: true } } } } } },
    },
  });
  if (!q) throw notFound();
  const [author, sale, company] = await Promise.all([
    prisma.user.findUnique({ where: { id: q.createdById }, select: { fullName: true } }),
    q.saleId ? prisma.sale.findUnique({ where: { id: q.saleId }, select: { id: true, number: true } }) : null,
    prisma.company.findUniqueOrThrow({
      where: { id: auth.companyId },
      select: { name: true, legalName: true, nif: true, rccm: true, address: true, phone: true, email: true, logoUrl: true, invoiceFooter: true, receiptFooter: true, vatEnabled: true },
    }),
  ]);
  const state = stateOf(q);
  return {
    id: q.id,
    number: q.number,
    createdAt: q.createdAt,
    validUntil: q.validUntil,
    state,
    stateLabel: QUOTE_STATE_LABELS[state],
    customer: q.customer,
    createdBy: author?.fullName ?? "—",
    sale,
    note: q.note,
    items: q.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      reference: i.product?.reference ?? null,
      description: i.description,
      unit: i.product?.unit?.symbol ?? null,
      quantity: Number(i.quantity),
      unitPrice: Number(i.unitPrice),
      discountAmount: Number(i.discountAmount),
      lineTotal: Number(i.lineTotal),
    })),
    subtotal: Number(q.subtotal),
    discountTotal: Number(q.discountTotal),
    vatTotal: Number(q.vatTotal),
    total: Number(q.total),
    company,
  };
}
export type QuoteDto = Awaited<ReturnType<typeof getQuote>>;

/** Transformer en vente : le devis est rechargé dans un nouveau panier en cours, aux prix du devis. */
export async function convertQuote(auth: AuthContext, id: string, meta: RequestMeta) {
  return prisma.$transaction(async (tx) => {
    const q = await tx.quote.findFirst({ where: { id, companyId: auth.companyId }, include: { items: { orderBy: { id: "asc" } } } });
    if (!q) throw notFound();
    const state = stateOf(q);
    if (state !== "valid") {
      throw new HttpError(409, "QUOTE_NOT_VALID", state === "expired" ? "Ce devis a expiré : enregistrez un nouveau devis aux prix actuels." : `Ce devis est « ${QUOTE_STATE_LABELS[state]} ».`);
    }
    const products = new Map(
      (await tx.product.findMany({ where: { id: { in: q.items.map((i) => i.productId).filter((v): v is string => !!v) } }, select: { id: true, name: true, salePrice: true, archivedAt: true, isActive: true } })).map((p) => [p.id, p]),
    );
    const services = new Map(
      (await tx.service.findMany({ where: { id: { in: q.items.map((i) => i.serviceId).filter((v): v is string => !!v) } }, select: { id: true, isActive: true } })).map((s) => [s.id, s]),
    );
    for (const item of q.items) {
      if (item.serviceId) {
        if (!services.get(item.serviceId)?.isActive) throw new HttpError(409, "SERVICE_INACTIVE", `« ${item.description} » n'est plus proposé : le devis ne peut pas être transformé.`);
        continue;
      }
      const p = item.productId ? products.get(item.productId) : undefined;
      if (!p || p.archivedAt || !p.isActive) throw new HttpError(409, "PRODUCT_ARCHIVED", `« ${item.description} » n'est plus en vente : le devis ne peut pas être transformé.`);
    }
    if (q.customerId) {
      const c = await tx.customer.findUnique({ where: { id: q.customerId }, select: { archivedAt: true, name: true } });
      if (c?.archivedAt) throw new HttpError(409, "CUSTOMER_ARCHIVED", `Le client « ${c.name} » est archivé.`);
    }

    await lockUserCarts(tx, auth);
    await setAsideOpenCarts(tx, auth);
    const branch = auth.branchId ?? q.branchId;
    const cart = await tx.cart.create({
      data: {
        companyId: auth.companyId,
        branchId: branch,
        userId: auth.userId,
        customerId: q.customerId,
        quoteId: q.id,
        label: q.number,
        items: {
          create: q.items.map((item, i) => ({
            productId: item.productId,
            serviceId: item.serviceId,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            // Le prix du devis s'applique et reste figé, même si la fiche produit change ensuite.
            priceOverridden: true,
            discountAmount: item.discountAmount,
            sortOrder: i + 1,
          })),
        },
      },
      include: cartInclude,
    });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "quote.convert", entityType: "Quote", entityId: q.id, after: { numero: q.number, panier: cart.id }, meta },
      tx,
    );
    return toCartDto(tx, auth, cart);
  }, TX_OPTIONS);
}

export async function refuseQuote(auth: AuthContext, id: string, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const q = await tx.quote.findFirst({ where: { id, companyId: auth.companyId }, select: { status: true, number: true } });
    if (!q) throw notFound();
    if (q.status === "CONVERTED") throw new HttpError(409, "QUOTE_CONVERTED", "Ce devis a déjà été transformé en vente.");
    await tx.quote.update({ where: { id }, data: { status: "REFUSED" } });
    await writeAudit({ companyId: auth.companyId, userId: auth.userId, action: "quote.refuse", entityType: "Quote", entityId: id, after: { numero: q.number }, meta }, tx);
  }, TX_OPTIONS);
  return getQuote(auth, id);
}
