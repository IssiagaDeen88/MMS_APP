import {
  createGoodsReceiptSchema,
  listGoodsReceiptsQuerySchema,
  listSupplierReturnsQuerySchema,
  SUPPLIER_INVOICE_STATUS_LABELS,
  supplierReturnSchema,
} from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { recordBalanceEntry } from "../../lib/balances.js";
import { toCsv } from "../../lib/csv.js";
import { HttpError } from "../../lib/http-error.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { recordStockMovement, resolveBranchId } from "../../lib/stock.js";
import type { AuthContext } from "../../types/express.js";
import { lockPurchaseOrder } from "./purchase-orders.service.js";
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
import { invoiceStatusOf } from "./supplier-invoices.service.js";

/**
 * Réceptions de marchandises (section 4.4), numérotées BR-… : « une réception validée crée les entrées
 * de stock et met à jour le coût moyen ».
 * - Réception d'une commande, éventuellement partielle (jamais plus que le reste à recevoir),
 *   ou achat direct sans commande.
 * - Le coût réel peut différer de celui de la commande ; il devient le prix d'achat du produit.
 * - Une réception n'est jamais modifiée : une erreur se corrige par un retour au fournisseur.
 *
 * Retours au fournisseur : sortie de stock (au CUMP du moment) et baisse de la dette, au coût de la
 * réception. Le montant réduit d'abord le reste dû des factures de cette réception.
 */

const notFound = () => new HttpError(404, "GOODS_RECEIPT_NOT_FOUND", "Réception introuvable.");
const scopeWhere = (auth: AuthContext): Prisma.GoodsReceiptWhereInput => (ownOnly(auth) ? { createdById: auth.userId } : {});

// ---------------------------------------------------------------------------
// Réception
// ---------------------------------------------------------------------------

interface ReceiptLine {
  productId: string;
  purchaseOrderItemId: string | null;
  quantity: number;
  unitCost: number;
}

export async function createGoodsReceipt(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = createGoodsReceiptSchema.parse(rawInput);
  const today = new Date().toISOString().slice(0, 10);
  if (input.receivedAt && input.receivedAt > today) throw new HttpError(400, "INVALID_DATE", "La date de réception ne peut pas être dans le futur.");

  const id = await prisma.$transaction(async (tx) => {
    let order: Awaited<ReturnType<typeof lockPurchaseOrder>> | null = null;
    let lines: ReceiptLine[];

    if (input.purchaseOrderId) {
      order = await lockPurchaseOrder(tx, auth, input.purchaseOrderId);
      if (order.status === "DRAFT") throw new HttpError(409, "ORDER_NOT_PLACED", "Cette commande est encore un brouillon : passez-la avant de la réceptionner.");
      if (order.status === "CANCELLED") throw new HttpError(409, "ORDER_CANCELLED", "Cette commande est annulée.");
      if (order.status === "RECEIVED") throw new HttpError(409, "ORDER_RECEIVED", "Cette commande est déjà entièrement reçue (ou clôturée).");
      if (input.supplierId && input.supplierId !== order.supplierId) throw new HttpError(400, "SUPPLIER_MISMATCH", "Le fournisseur ne correspond pas à la commande.");
      const seen = new Set<string>();
      lines = input.items.map((entry) => {
        if (!entry.purchaseOrderItemId) throw new HttpError(400, "INVALID_LINE", "Chaque produit reçu doit correspondre à une ligne de la commande.");
        if (seen.has(entry.purchaseOrderItemId)) throw new HttpError(400, "DUPLICATE_LINE", "Une même ligne de commande apparaît deux fois.");
        seen.add(entry.purchaseOrderItemId);
        const item = order!.items.find((i) => i.id === entry.purchaseOrderItemId);
        if (!item) throw new HttpError(400, "INVALID_LINE", "Ligne introuvable dans cette commande.");
        if (entry.productId && entry.productId !== item.productId) throw new HttpError(400, "INVALID_LINE", "Le produit ne correspond pas à la ligne de commande.");
        const remaining = toMilli(item.quantity) - toMilli(item.receivedQuantity);
        if (toMilli(entry.quantity) > remaining) {
          throw new HttpError(409, "QUANTITY_TOO_HIGH", `« ${item.product.name} » : ${fromMilli(Math.max(0, remaining))} au plus reste à recevoir.`, {
            purchaseOrderItemId: item.id,
            restant: fromMilli(Math.max(0, remaining)),
          });
        }
        return { productId: item.productId, purchaseOrderItemId: item.id, quantity: entry.quantity, unitCost: entry.unitCost ?? Number(item.unitCost) };
      });
    } else {
      const seen = new Set<string>();
      lines = input.items.map((entry) => {
        if (entry.purchaseOrderItemId) throw new HttpError(400, "INVALID_LINE", "Achat direct : aucune ligne de commande n'est attendue.");
        if (!entry.productId) throw new HttpError(400, "INVALID_LINE", "Choisissez le produit reçu.");
        if (seen.has(entry.productId)) throw new HttpError(400, "DUPLICATE_LINE", "Un même produit apparaît deux fois : regroupez les quantités.");
        seen.add(entry.productId);
        return { productId: entry.productId, purchaseOrderItemId: null, quantity: entry.quantity, unitCost: entry.unitCost ?? -1 };
      });
    }

    const supplier = await activeSupplier(tx, auth, order?.supplierId ?? input.supplierId!);
    const products = await purchasableProducts(tx, auth, lines);
    for (const line of lines) if (line.unitCost < 0) line.unitCost = Number(products.get(line.productId)!.purchasePrice);

    const total = lines.reduce((s, l) => s + lineAmount(l.quantity, l.unitCost), 0);
    if (!Number.isSafeInteger(total)) throw new HttpError(400, "INVALID_AMOUNT", "Montant trop élevé.");
    const branchId = order?.branchId ?? (await resolveBranchId(tx, auth.companyId, auth.branchId));
    const number = await nextDocumentNumber(tx, auth.companyId, "GOODS_RECEIPT");
    const receipt = await tx.goodsReceipt.create({
      data: {
        companyId: auth.companyId,
        branchId,
        number,
        supplierId: supplier.id,
        purchaseOrderId: order?.id ?? null,
        receivedAt: input.receivedAt && input.receivedAt !== today ? parseDay(input.receivedAt) : new Date(),
        total: BigInt(total),
        note: input.note ?? null,
        createdById: auth.userId,
      },
      select: { id: true },
    });

    for (const line of lines) {
      await tx.goodsReceiptItem.create({
        data: { goodsReceiptId: receipt.id, productId: line.productId, purchaseOrderItemId: line.purchaseOrderItemId, quantity: line.quantity, unitCost: BigInt(line.unitCost) },
      });
      await recordStockMovement(tx, {
        companyId: auth.companyId,
        branchId,
        productId: line.productId,
        type: "PURCHASE_RECEIPT",
        quantity: line.quantity,
        unitCost: line.unitCost,
        reason: `Réception ${number} (${supplier.name})`,
        sourceType: "goods_receipt",
        sourceId: receipt.id,
        userId: auth.userId,
      });
      // Dernier prix d'achat connu : proposé par défaut pour les prochaines commandes.
      await tx.product.update({ where: { id: line.productId }, data: { purchasePrice: BigInt(line.unitCost) } });
      if (line.purchaseOrderItemId) {
        await tx.purchaseOrderItem.update({ where: { id: line.purchaseOrderItemId }, data: { receivedQuantity: { increment: line.quantity } } });
      }
    }

    if (order) {
      const complete = order.items.every((i) => {
        const line = lines.find((l) => l.purchaseOrderItemId === i.id);
        return toMilli(i.receivedQuantity) + (line ? toMilli(line.quantity) : 0) >= toMilli(i.quantity);
      });
      await tx.purchaseOrder.update({ where: { id: order.id }, data: { status: complete ? "RECEIVED" : "PARTIALLY_RECEIVED" } });
    }

    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "goods_receipt.create",
        entityType: "GoodsReceipt",
        entityId: receipt.id,
        after: {
          numero: number,
          fournisseur: supplier.name,
          ...(order && { commande: order.number }),
          total,
          articles: lines.map((l) => ({ produit: products.get(l.productId)!.name, quantite: l.quantity, coutUnitaire: l.unitCost })),
        },
        meta,
      },
      tx,
    );
    return receipt.id;
  }, TX);
  return getGoodsReceipt(auth, id);
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

const receiptInclude = {
  supplier: { select: { id: true, name: true, phone: true, address: true, contactName: true } },
  purchaseOrder: { select: { id: true, number: true } },
  items: {
    orderBy: { id: "asc" },
    include: { product: { select: { id: true, name: true, reference: true, unit: { select: { symbol: true, allowsDecimal: true } } } }, returnItems: { select: { amount: true } } },
  },
  invoices: { where: { cancelledAt: null }, select: { id: true, number: true, reference: true, invoiceDate: true, amount: true, paidAmount: true, returnedAmount: true, status: true } },
  returns: { orderBy: { createdAt: "asc" }, include: { items: { select: { goodsReceiptItemId: true, quantity: true, amount: true } } } },
} satisfies Prisma.GoodsReceiptInclude;

export async function getGoodsReceipt(auth: AuthContext, id: string) {
  const r = await prisma.goodsReceipt.findFirst({ where: { id, companyId: auth.companyId, ...scopeWhere(auth) }, include: receiptInclude });
  if (!r) throw notFound();
  const [names, company] = await Promise.all([
    userNames([r.createdById, ...r.returns.map((x) => x.createdById)]),
    prisma.company.findUniqueOrThrow({ where: { id: auth.companyId }, select: companyPrintSelect }),
  ]);
  const productName = new Map(r.items.map((i) => [i.id, i.product.name]));
  const items = r.items.map((i) => {
    const returnable = toMilli(i.quantity) - toMilli(i.returnedQuantity);
    return {
      id: i.id,
      purchaseOrderItemId: i.purchaseOrderItemId,
      product: { id: i.product.id, name: i.product.name, reference: i.product.reference, unit: i.product.unit?.symbol ?? null, allowsDecimal: i.product.unit?.allowsDecimal ?? true },
      quantity: Number(i.quantity),
      unitCost: Number(i.unitCost),
      lineTotal: lineAmount(i.quantity, i.unitCost),
      returnedQuantity: Number(i.returnedQuantity),
      returnableQuantity: fromMilli(Math.max(0, returnable)),
    };
  });
  const total = Number(r.total);
  const returnedAmount = Number(r.returnedAmount);
  return {
    id: r.id,
    number: r.number,
    receivedAt: r.receivedAt,
    createdAt: r.createdAt,
    createdBy: names.get(r.createdById) ?? "—",
    note: r.note,
    supplier: r.supplier,
    purchaseOrder: r.purchaseOrder,
    items,
    total,
    returnedAmount,
    /** Valeur nette de la réception (après retours) : montant attendu de la facture. */
    netTotal: total - returnedAmount,
    invoices: r.invoices.map((inv) => ({
      id: inv.id,
      number: inv.number,
      reference: inv.reference,
      invoiceDate: inv.invoiceDate,
      amount: Number(inv.amount),
      due: Number(inv.amount - inv.returnedAmount - inv.paidAmount),
      status: inv.status,
      statusLabel: SUPPLIER_INVOICE_STATUS_LABELS[inv.status],
    })),
    returns: r.returns.map((ret) => ({
      id: ret.id,
      createdAt: ret.createdAt,
      createdBy: names.get(ret.createdById) ?? "—",
      reason: ret.reason,
      amount: Number(ret.amount),
      items: ret.items.map((it) => ({ product: productName.get(it.goodsReceiptItemId) ?? "—", quantity: Number(it.quantity), amount: Number(it.amount) })),
    })),
    canReturn: auth.permissions.has("purchases.validate") && items.some((i) => i.returnableQuantity > 0),
    canInvoice: auth.permissions.has("purchases.validate") && r.invoices.length === 0,
    company,
  };
}
export type GoodsReceiptDto = Awaited<ReturnType<typeof getGoodsReceipt>>;

function listWhere(auth: AuthContext, query: ReturnType<typeof listGoodsReceiptsQuerySchema.parse>): Prisma.GoodsReceiptWhereInput {
  const receivedAt = dayRange(query.from, query.to);
  return {
    companyId: auth.companyId,
    ...scopeWhere(auth),
    ...(query.supplierId && { supplierId: query.supplierId }),
    ...(query.purchaseOrderId && { purchaseOrderId: query.purchaseOrderId }),
    ...(query.uninvoiced === true && { invoices: { none: { cancelledAt: null } } }),
    ...(receivedAt && { receivedAt }),
    ...(query.q && {
      OR: [
        { number: { contains: query.q, mode: "insensitive" } },
        { purchaseOrder: { number: { contains: query.q, mode: "insensitive" } } },
        { supplier: { name: { contains: query.q, mode: "insensitive" } } },
      ],
    }),
  };
}

const listInclude = {
  supplier: { select: { id: true, name: true } },
  purchaseOrder: { select: { id: true, number: true } },
  _count: { select: { items: true, invoices: { where: { cancelledAt: null } } } },
} satisfies Prisma.GoodsReceiptInclude;

const toListItem = (r: Prisma.GoodsReceiptGetPayload<{ include: typeof listInclude }>) => ({
  id: r.id,
  number: r.number,
  receivedAt: r.receivedAt,
  supplier: r.supplier,
  purchaseOrder: r.purchaseOrder,
  itemsCount: r._count.items,
  total: Number(r.total),
  returnedAmount: Number(r.returnedAmount),
  netTotal: Number(r.total - r.returnedAmount),
  invoiced: r._count.invoices > 0,
});

export async function listGoodsReceipts(auth: AuthContext, rawQuery: unknown) {
  const query = listGoodsReceiptsQuerySchema.parse(rawQuery);
  const where = listWhere(auth, query);
  const [rows, total, sums] = await Promise.all([
    prisma.goodsReceipt.findMany({ where, include: listInclude, orderBy: [{ receivedAt: "desc" }, { id: "desc" }], ...toSkipTake(query) }),
    prisma.goodsReceipt.count({ where }),
    prisma.goodsReceipt.aggregate({ where, _sum: { total: true, returnedAmount: true } }),
  ]);
  return {
    ...toPage(rows.map(toListItem), total, query),
    summary: { total: Number(sums._sum.total ?? 0), returned: Number(sums._sum.returnedAmount ?? 0) },
  };
}

export async function exportGoodsReceiptsCsv(auth: AuthContext, rawQuery: unknown): Promise<string> {
  const query = listGoodsReceiptsQuerySchema.parse({ ...(rawQuery as object), page: 1, pageSize: 100 });
  const rows = await prisma.goodsReceipt.findMany({ where: listWhere(auth, query), include: listInclude, orderBy: [{ receivedAt: "asc" }, { id: "asc" }], take: 100_000 });
  return toCsv([
    ["Réception", "Date", "Fournisseur", "Commande", "Lignes", "Valeur (GNF)", "Retourné (GNF)", "Net (GNF)", "Facturée"],
    ...rows
      .map(toListItem)
      .map((r) => [r.number, r.receivedAt.toISOString().slice(0, 10), r.supplier.name, r.purchaseOrder?.number ?? "Achat direct", r.itemsCount, r.total, r.returnedAmount, r.netTotal, r.invoiced ? "Oui" : "Non"]),
  ]);
}

// ---------------------------------------------------------------------------
// Retour au fournisseur
// ---------------------------------------------------------------------------

export async function createSupplierReturn(auth: AuthContext, receiptId: string, rawInput: unknown, meta: RequestMeta) {
  const input = supplierReturnSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const receipt = await lockReceipt(tx, auth, receiptId);

    const seen = new Set<string>();
    const lines = input.items.map((entry) => {
      if (seen.has(entry.goodsReceiptItemId)) throw new HttpError(400, "DUPLICATE_LINE", "Un même produit apparaît deux fois dans le retour.");
      seen.add(entry.goodsReceiptItemId);
      const item = receipt.items.find((i) => i.id === entry.goodsReceiptItemId);
      if (!item) throw new HttpError(400, "INVALID_LINE", "Produit introuvable dans cette réception.");
      const receivedMilli = toMilli(item.quantity);
      const remainingMilli = receivedMilli - toMilli(item.returnedQuantity);
      const qtyMilli = toMilli(entry.quantity);
      if (item.product.unit && !item.product.unit.allowsDecimal && qtyMilli % 1000 !== 0) {
        throw new HttpError(400, "INVALID_QUANTITY", `« ${item.product.name} » se compte en ${item.product.unit.symbol} entiers.`);
      }
      if (qtyMilli > remainingMilli) {
        throw new HttpError(409, "QUANTITY_TOO_HIGH", `« ${item.product.name} » : ${fromMilli(Math.max(0, remainingMilli))} au plus peut encore être retourné.`);
      }
      // Au coût de la réception ; le dernier retour d'une ligne reprend le solde exact (pas d'écart d'arrondi).
      const already = item.returnItems.reduce((s, x) => s + Number(x.amount), 0);
      const amount = qtyMilli === remainingMilli ? lineAmount(item.quantity, item.unitCost) - already : lineAmount(entry.quantity, item.unitCost);
      return { item, quantity: entry.quantity, amount };
    });
    const amount = lines.reduce((s, l) => s + l.amount, 0);

    const supplierReturn = await tx.supplierReturn.create({
      data: {
        companyId: auth.companyId,
        branchId: receipt.branchId,
        supplierId: receipt.supplierId,
        goodsReceiptId: receipt.id,
        reason: input.reason,
        amount: BigInt(amount),
        createdById: auth.userId,
      },
      select: { id: true },
    });

    for (const line of lines) {
      await tx.supplierReturnItem.create({ data: { supplierReturnId: supplierReturn.id, goodsReceiptItemId: line.item.id, quantity: line.quantity, amount: BigInt(line.amount) } });
      await tx.goodsReceiptItem.update({ where: { id: line.item.id }, data: { returnedQuantity: { increment: line.quantity } } });
      // Sortie au CUMP du moment ; refusée si le stock ne suffit plus (marchandise déjà vendue).
      await recordStockMovement(tx, {
        companyId: auth.companyId,
        branchId: receipt.branchId,
        productId: line.item.productId,
        type: "PURCHASE_RETURN",
        quantity: -line.quantity,
        reason: `Retour fournisseur (${receipt.number}) : ${input.reason}`,
        sourceType: "supplier_return",
        sourceId: supplierReturn.id,
        userId: auth.userId,
      });
    }
    await tx.goodsReceipt.update({ where: { id: receipt.id }, data: { returnedAmount: { increment: BigInt(amount) } } });

    // Le retour réduit d'abord le reste dû des factures de cette réception.
    let left = amount;
    const invoices = await tx.$queryRaw<{ id: string; amount: bigint; paidAmount: bigint; returnedAmount: bigint }[]>`
      SELECT "id", "amount", "paidAmount", "returnedAmount" FROM "supplier_invoices"
      WHERE "goodsReceiptId" = ${receipt.id}::uuid AND "cancelledAt" IS NULL
      ORDER BY "invoiceDate" ASC, "id" ASC
      FOR UPDATE`;
    for (const inv of invoices) {
      if (left <= 0) break;
      const due = Number(inv.amount - inv.returnedAmount - inv.paidAmount);
      if (due <= 0) continue;
      const part = Math.min(due, left);
      const returned = inv.returnedAmount + BigInt(part);
      await tx.supplierInvoice.update({ where: { id: inv.id }, data: { returnedAmount: returned, status: invoiceStatusOf(inv.amount, returned, inv.paidAmount) } });
      left -= part;
    }

    if (amount > 0) {
      await recordBalanceEntry(tx, {
        companyId: auth.companyId,
        party: { kind: "supplier", id: receipt.supplierId },
        type: "SUPPLIER_RETURN",
        amount: -amount,
        reason: `Retour sur ${receipt.number} : ${input.reason}`,
        sourceType: "supplier_return",
        sourceId: supplierReturn.id,
        userId: auth.userId,
      });
    }

    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "supplier_return.create",
        entityType: "GoodsReceipt",
        entityId: receipt.id,
        after: {
          reception: receipt.number,
          fournisseur: receipt.supplier.name,
          motif: input.reason,
          montant: amount,
          articles: lines.map((l) => ({ produit: l.item.product.name, quantite: l.quantity, montant: l.amount })),
        },
        meta,
      },
      tx,
    );
  }, TX);
  return getGoodsReceipt(auth, receiptId);
}

async function lockReceipt(tx: Tx, auth: AuthContext, id: string) {
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "goods_receipts" WHERE "id" = ${id}::uuid AND "companyId" = ${auth.companyId}::uuid FOR UPDATE`;
  if (!row) throw notFound();
  return tx.goodsReceipt.findUniqueOrThrow({
    where: { id },
    include: {
      supplier: { select: { name: true } },
      items: { include: { product: { select: { name: true, unit: { select: { allowsDecimal: true, symbol: true } } } }, returnItems: { select: { amount: true } } } },
    },
  });
}

/** Historique des retours au fournisseur. */
export async function listSupplierReturns(auth: AuthContext, rawQuery: unknown) {
  const query = listSupplierReturnsQuerySchema.parse(rawQuery);
  const createdAt = dayRange(query.from, query.to);
  const where: Prisma.SupplierReturnWhereInput = {
    companyId: auth.companyId,
    ...(ownOnly(auth) && { createdById: auth.userId }),
    ...(query.supplierId && { supplierId: query.supplierId }),
    ...(createdAt && { createdAt }),
    ...(query.q && {
      OR: [{ goodsReceipt: { number: { contains: query.q, mode: "insensitive" } } }, { supplier: { name: { contains: query.q, mode: "insensitive" } } }],
    }),
  };
  const [rows, total, sum] = await Promise.all([
    prisma.supplierReturn.findMany({
      where,
      include: { supplier: { select: { id: true, name: true } }, goodsReceipt: { select: { id: true, number: true } }, _count: { select: { items: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...toSkipTake(query),
    }),
    prisma.supplierReturn.count({ where }),
    prisma.supplierReturn.aggregate({ where, _sum: { amount: true } }),
  ]);
  const names = await userNames(rows.map((r) => r.createdById));
  return {
    ...toPage(
      rows.map((r) => ({
        id: r.id,
        createdAt: r.createdAt,
        supplier: r.supplier,
        goodsReceipt: r.goodsReceipt,
        reason: r.reason,
        amount: Number(r.amount),
        itemsCount: r._count.items,
        createdBy: names.get(r.createdById) ?? "—",
      })),
      total,
      query,
    ),
    summary: { total: Number(sum._sum.amount ?? 0) },
  };
}
