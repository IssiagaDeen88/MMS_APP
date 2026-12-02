import {
  createPurchaseOrderSchema,
  listPurchaseOrdersQuerySchema,
  PURCHASE_ORDER_STATUS_LABELS,
  purchaseReasonSchema,
  updatePurchaseOrderSchema,
} from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { notify } from "../../lib/notifications.js";
import { toCsv } from "../../lib/csv.js";
import { HttpError } from "../../lib/http-error.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { resolveBranchId } from "../../lib/stock.js";
import type { AuthContext } from "../../types/express.js";
import {
  activeSupplier,
  companyPrintSelect,
  dayRange,
  fromMilli,
  lineAmount,
  ownOnly,
  parseDay,
  purchasableProducts,
  toMilli,
  TX,
  userNames,
  type Tx,
} from "./purchases.shared.js";

/**
 * Bons de commande fournisseurs (section 4.4), numérotés BC-… dès le brouillon.
 *
 *   Brouillon ──commander──▶ Commandée ──réceptions──▶ Reçue en partie ──▶ Reçue
 *       │                        │                           │
 *       └──────annuler───────────┘                           └──clôturer le reliquat──▶ Reçue
 *
 * - Un brouillon se modifie librement ; il n'est jamais supprimé (le numéro est déjà attribué) : on l'annule.
 * - Une commande n'est annulable que tant que rien n'a été reçu.
 * - Le total de la commande est recalculé par l'API à chaque modification.
 */

const notFound = () => new HttpError(404, "PURCHASE_ORDER_NOT_FOUND", "Commande fournisseur introuvable.");

const orderInclude = {
  supplier: { select: { id: true, name: true, phone: true, address: true, contactName: true } },
  items: {
    orderBy: { id: "asc" },
    include: { product: { select: { id: true, name: true, reference: true, purchasePrice: true, unit: { select: { symbol: true, allowsDecimal: true } } } } },
  },
  receipts: { orderBy: { receivedAt: "asc" }, select: { id: true, number: true, receivedAt: true, total: true } },
} satisfies Prisma.PurchaseOrderInclude;

const scopeWhere = (auth: AuthContext): Prisma.PurchaseOrderWhereInput => (ownOnly(auth) ? { createdById: auth.userId } : {});

/** Verrouille la commande : une seule réception / modification à la fois. */
export async function lockPurchaseOrder(tx: Tx, auth: AuthContext, id: string) {
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "purchase_orders" WHERE "id" = ${id}::uuid AND "companyId" = ${auth.companyId}::uuid FOR UPDATE`;
  if (!row) throw notFound();
  return tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: orderInclude });
}

/** Lignes validées (produits achetables) et total de la commande. */
async function buildItems(tx: Tx, auth: AuthContext, items: { productId: string; quantity: number; unitCost: number }[]) {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.productId)) throw new HttpError(400, "DUPLICATE_LINE", "Un même produit apparaît deux fois : regroupez les quantités.");
    seen.add(item.productId);
  }
  await purchasableProducts(tx, auth, items);
  const total = items.reduce((s, i) => s + lineAmount(i.quantity, i.unitCost), 0);
  if (!Number.isSafeInteger(total)) throw new HttpError(400, "INVALID_AMOUNT", "Montant trop élevé.");
  return { total, data: items.map((i) => ({ productId: i.productId, quantity: i.quantity, unitCost: BigInt(i.unitCost) })) };
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

type OrderRow = Prisma.PurchaseOrderGetPayload<{ include: typeof orderInclude }>;

async function toOrderDto(auth: AuthContext, order: OrderRow) {
  const [names, company] = await Promise.all([
    userNames([order.createdById, order.orderedById, order.closedById, order.cancelledById]),
    prisma.company.findUniqueOrThrow({ where: { id: auth.companyId }, select: companyPrintSelect }),
  ]);
  const has = (p: Parameters<typeof auth.permissions.has>[0]) => auth.permissions.has(p);
  const anyReceived = order.items.some((i) => toMilli(i.receivedQuantity) > 0);
  return {
    id: order.id,
    number: order.number,
    status: order.status,
    statusLabel: PURCHASE_ORDER_STATUS_LABELS[order.status],
    supplier: order.supplier,
    expectedAt: order.expectedAt,
    orderedAt: order.orderedAt,
    note: order.note,
    total: Number(order.total),
    createdAt: order.createdAt,
    createdBy: names.get(order.createdById) ?? "—",
    orderedBy: order.orderedById ? (names.get(order.orderedById) ?? "—") : null,
    closure: order.closedAt ? { at: order.closedAt, by: names.get(order.closedById ?? "") ?? "—", reason: order.closeReason } : null,
    cancellation: order.cancelledAt ? { at: order.cancelledAt, by: names.get(order.cancelledById ?? "") ?? "—", reason: order.cancelReason } : null,
    items: order.items.map((i) => {
      const remaining = Math.max(0, toMilli(i.quantity) - toMilli(i.receivedQuantity));
      return {
        id: i.id,
        product: { id: i.product.id, name: i.product.name, reference: i.product.reference, unit: i.product.unit?.symbol ?? null, allowsDecimal: i.product.unit?.allowsDecimal ?? true },
        quantity: Number(i.quantity),
        unitCost: Number(i.unitCost),
        lineTotal: lineAmount(i.quantity, i.unitCost),
        receivedQuantity: Number(i.receivedQuantity),
        remainingQuantity: fromMilli(remaining),
      };
    }),
    receipts: order.receipts.map((r) => ({ ...r, total: Number(r.total) })),
    canEdit: order.status === "DRAFT" && has("purchases.create"),
    canOrder: order.status === "DRAFT" && has("purchases.validate"),
    canReceive: (order.status === "ORDERED" || order.status === "PARTIALLY_RECEIVED") && has("purchases.receive"),
    canCancel: !anyReceived && (order.status === "DRAFT" ? has("purchases.create") : order.status === "ORDERED" && has("purchases.validate")),
    canClose: order.status === "PARTIALLY_RECEIVED" && has("purchases.validate"),
    company,
  };
}
export type PurchaseOrderDto = Awaited<ReturnType<typeof toOrderDto>>;

export async function getPurchaseOrder(auth: AuthContext, id: string) {
  const order = await prisma.purchaseOrder.findFirst({ where: { id, companyId: auth.companyId, ...scopeWhere(auth) }, include: orderInclude });
  if (!order) throw notFound();
  return toOrderDto(auth, order);
}

function listWhere(auth: AuthContext, query: ReturnType<typeof listPurchaseOrdersQuerySchema.parse>): Prisma.PurchaseOrderWhereInput {
  const createdAt = dayRange(query.from, query.to);
  return {
    companyId: auth.companyId,
    ...scopeWhere(auth),
    ...(query.supplierId && { supplierId: query.supplierId }),
    ...(query.status && { status: query.status }),
    ...(createdAt && { createdAt }),
    ...(query.q && {
      OR: [{ number: { contains: query.q, mode: "insensitive" } }, { supplier: { name: { contains: query.q, mode: "insensitive" } } }],
    }),
  };
}

const listInclude = {
  supplier: { select: { id: true, name: true } },
  _count: { select: { items: true, receipts: true } },
} satisfies Prisma.PurchaseOrderInclude;

const toListItem = (o: Prisma.PurchaseOrderGetPayload<{ include: typeof listInclude }>) => ({
  id: o.id,
  number: o.number,
  status: o.status,
  statusLabel: PURCHASE_ORDER_STATUS_LABELS[o.status],
  supplier: o.supplier,
  total: Number(o.total),
  itemsCount: o._count.items,
  receiptsCount: o._count.receipts,
  expectedAt: o.expectedAt,
  orderedAt: o.orderedAt,
  createdAt: o.createdAt,
});

export async function listPurchaseOrders(auth: AuthContext, rawQuery: unknown) {
  const query = listPurchaseOrdersQuerySchema.parse(rawQuery);
  const where = listWhere(auth, query);
  const [rows, total, pending] = await Promise.all([
    prisma.purchaseOrder.findMany({ where, include: listInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], ...toSkipTake(query) }),
    prisma.purchaseOrder.count({ where }),
    prisma.purchaseOrder.aggregate({ where: { ...listWhere(auth, { ...query, status: undefined }), status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] } }, _count: true, _sum: { total: true } }),
  ]);
  return {
    ...toPage(rows.map(toListItem), total, query),
    /** Commandes passées en attente de livraison (complète). */
    summary: { pendingCount: pending._count, pendingTotal: Number(pending._sum.total ?? 0) },
  };
}

export async function exportPurchaseOrdersCsv(auth: AuthContext, rawQuery: unknown): Promise<string> {
  const query = listPurchaseOrdersQuerySchema.parse({ ...(rawQuery as object), page: 1, pageSize: 100 });
  const rows = await prisma.purchaseOrder.findMany({ where: listWhere(auth, query), include: listInclude, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 100_000 });
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  return toCsv([
    ["Commande", "Créée le", "Fournisseur", "État", "Commandée le", "Livraison prévue", "Lignes", "Réceptions", "Total (GNF)"],
    ...rows.map(toListItem).map((o) => [o.number, day(o.createdAt), o.supplier.name, o.statusLabel, day(o.orderedAt), day(o.expectedAt), o.itemsCount, o.receiptsCount, o.total]),
  ]);
}

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------

export async function createPurchaseOrder(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = createPurchaseOrderSchema.parse(rawInput);
  const id = await prisma.$transaction(async (tx) => {
    const supplier = await activeSupplier(tx, auth, input.supplierId);
    const { total, data } = await buildItems(tx, auth, input.items);
    const branchId = await resolveBranchId(tx, auth.companyId, auth.branchId);
    const number = await nextDocumentNumber(tx, auth.companyId, "PURCHASE_ORDER");
    const order = await tx.purchaseOrder.create({
      data: {
        companyId: auth.companyId,
        branchId,
        number,
        supplierId: supplier.id,
        expectedAt: input.expectedAt ? parseDay(input.expectedAt) : null,
        note: input.note ?? null,
        total: BigInt(total),
        createdById: auth.userId,
        items: { create: data },
      },
      select: { id: true },
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "purchase_order.create",
        entityType: "PurchaseOrder",
        entityId: order.id,
        after: { numero: number, fournisseur: supplier.name, total, lignes: data.length },
        meta,
      },
      tx,
    );
    return order.id;
  }, TX);
  return getPurchaseOrder(auth, id);
}

export async function updatePurchaseOrder(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = updatePurchaseOrderSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const order = await lockPurchaseOrder(tx, auth, id);
    if (ownOnly(auth) && order.createdById !== auth.userId) throw notFound();
    if (order.status !== "DRAFT") throw new HttpError(409, "ORDER_NOT_DRAFT", "Seul un brouillon peut être modifié.");

    const data: Prisma.PurchaseOrderUpdateInput = {};
    const after: Record<string, unknown> = { numero: order.number };
    if (input.supplierId && input.supplierId !== order.supplierId) {
      const supplier = await activeSupplier(tx, auth, input.supplierId);
      data.supplier = { connect: { id: supplier.id } };
      after.fournisseur = supplier.name;
    }
    if (input.expectedAt !== undefined) data.expectedAt = input.expectedAt ? parseDay(input.expectedAt) : null;
    if (input.note !== undefined) data.note = input.note;
    if (input.items) {
      const { total, data: items } = await buildItems(tx, auth, input.items);
      await tx.purchaseOrderItem.deleteMany({ where: { purchaseOrderId: id } });
      data.items = { create: items };
      data.total = BigInt(total);
      after.total = total;
      after.lignes = items.length;
    }
    await tx.purchaseOrder.update({ where: { id }, data });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "purchase_order.update", entityType: "PurchaseOrder", entityId: id, before: { total: Number(order.total) }, after: after as Prisma.InputJsonValue, meta },
      tx,
    );
  }, TX);
  return getPurchaseOrder(auth, id);
}

/** Brouillon → Commandée (envoyée au fournisseur). */
export async function placePurchaseOrder(auth: AuthContext, id: string, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const order = await lockPurchaseOrder(tx, auth, id);
    if (order.status !== "DRAFT") throw new HttpError(409, "ORDER_NOT_DRAFT", "Cette commande a déjà été passée.");
    await activeSupplier(tx, auth, order.supplierId);
    await tx.purchaseOrder.update({ where: { id }, data: { status: "ORDERED", orderedAt: new Date(), orderedById: auth.userId } });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "purchase_order.order", entityType: "PurchaseOrder", entityId: id, after: { numero: order.number, fournisseur: order.supplier.name, total: Number(order.total) }, meta },
      tx,
    );
    await notify(tx, {
      companyId: auth.companyId,
      type: "purchase_order",
      title: `Commande ${order.number} passée à ${order.supplier.name}`,
      body: "Marchandise attendue : préparez la réception.",
      link: `/achats/commandes/${id}`,
      to: { permission: "purchases.receive" },
      excludeUserId: auth.userId,
    });
  }, TX);
  return getPurchaseOrder(auth, id);
}

/** Annulation : brouillon (droit de création) ou commande passée sans aucune réception (droit de validation). */
export async function cancelPurchaseOrder(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = purchaseReasonSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const order = await lockPurchaseOrder(tx, auth, id);
    if (order.status === "CANCELLED") throw new HttpError(409, "ORDER_CANCELLED", "Cette commande est déjà annulée.");
    if (order.status !== "DRAFT" && order.status !== "ORDERED") {
      throw new HttpError(409, "ORDER_RECEIVED", "Des marchandises ont déjà été reçues : clôturez le reliquat au lieu d'annuler.");
    }
    const needed = order.status === "DRAFT" ? "purchases.create" : "purchases.validate";
    if (!auth.permissions.has(needed)) throw new HttpError(403, "FORBIDDEN", "Vous n'avez pas le droit d'annuler cette commande.");
    if (order.status === "DRAFT" && ownOnly(auth) && order.createdById !== auth.userId) throw notFound();
    await tx.purchaseOrder.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: auth.userId, cancelReason: input.reason } });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "purchase_order.cancel", entityType: "PurchaseOrder", entityId: id, before: { statut: order.status }, after: { numero: order.number, motif: input.reason }, meta },
      tx,
    );
  }, TX);
  return getPurchaseOrder(auth, id);
}

/** Reçue en partie → Reçue : le fournisseur ne livrera pas le reliquat. */
export async function closePurchaseOrder(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = purchaseReasonSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const order = await lockPurchaseOrder(tx, auth, id);
    if (order.status !== "PARTIALLY_RECEIVED") throw new HttpError(409, "ORDER_NOT_PARTIAL", "Seule une commande reçue en partie peut être clôturée.");
    const remaining = order.items
      .filter((i) => toMilli(i.quantity) > toMilli(i.receivedQuantity))
      .map((i) => ({ produit: i.product.name, nonLivre: fromMilli(toMilli(i.quantity) - toMilli(i.receivedQuantity)) }));
    await tx.purchaseOrder.update({ where: { id }, data: { status: "RECEIVED", closedAt: new Date(), closedById: auth.userId, closeReason: input.reason } });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "purchase_order.close", entityType: "PurchaseOrder", entityId: id, after: { numero: order.number, motif: input.reason, reliquat: remaining }, meta },
      tx,
    );
  }, TX);
  return getPurchaseOrder(auth, id);
}
