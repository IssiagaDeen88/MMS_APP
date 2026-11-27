import {
  listMovementsQuerySchema,
  STOCK_MOVEMENT_LABELS,
  stockAdjustSchema,
  stockEntrySchema,
  stockExitSchema,
  type StockMovementType,
} from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { adjustStockTo, recordStockMovement, resolveBranchId } from "../../lib/stock.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";
import { getProduct } from "../products/products.service.js";

async function assertProduct(tx: Prisma.TransactionClient, companyId: string, productId: string) {
  const product = await tx.product.findFirst({ where: { id: productId, companyId }, select: { name: true, archivedAt: true } });
  if (!product) throw new HttpError(404, "PRODUCT_NOT_FOUND", "Produit introuvable.");
  if (product.archivedAt) throw new HttpError(409, "PRODUCT_ARCHIVED", `« ${product.name} » est archivé : restaurez-le avant de modifier son stock.`);
  return product;
}

// ---------------------------------------------------------------------------
// Entrées, sorties, corrections
// ---------------------------------------------------------------------------

export async function addEntry(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = stockEntrySchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const product = await assertProduct(tx, auth.companyId, input.productId);
    const result = await recordStockMovement(tx, {
      companyId: auth.companyId,
      branchId: await resolveBranchId(tx, auth.companyId, auth.branchId),
      productId: input.productId,
      type: "MANUAL_IN",
      quantity: input.quantity,
      unitCost: input.unitCost,
      reason: input.reason,
      sourceType: "stock.entry",
      userId: auth.userId,
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "stock.entry",
        entityType: "Product",
        entityId: input.productId,
        after: { produit: product.name, quantite: input.quantity, coutUnitaire: input.unitCost, motif: input.reason, stockApres: result.balanceAfter },
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);
  return getProduct(auth, input.productId);
}

export async function addExit(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = stockExitSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const product = await assertProduct(tx, auth.companyId, input.productId);
    const result = await recordStockMovement(tx, {
      companyId: auth.companyId,
      branchId: await resolveBranchId(tx, auth.companyId, auth.branchId),
      productId: input.productId,
      type: "MANUAL_OUT",
      quantity: -input.quantity,
      reason: input.reason,
      sourceType: "stock.exit",
      userId: auth.userId,
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "stock.exit",
        entityType: "Product",
        entityId: input.productId,
        after: { produit: product.name, quantite: input.quantity, coutUnitaire: result.unitCost, motif: input.reason, stockApres: result.balanceAfter },
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);
  return getProduct(auth, input.productId);
}

/** Correction (opération sensible) : la quantité constatée remplace la quantité théorique. */
export async function adjust(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = stockAdjustSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const product = await assertProduct(tx, auth.companyId, input.productId);
    const result = await adjustStockTo(tx, {
      companyId: auth.companyId,
      branchId: await resolveBranchId(tx, auth.companyId, auth.branchId),
      productId: input.productId,
      targetQuantity: input.countedQuantity,
      reason: input.reason,
      sourceType: "stock.adjust",
      userId: auth.userId,
    });
    if (!result) throw new HttpError(400, "NO_DIFFERENCE", "Aucun écart : la quantité constatée est égale au stock actuel.");
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "stock.adjust",
        entityType: "Product",
        entityId: input.productId,
        before: { quantite: result.before },
        after: { produit: product.name, quantite: input.countedQuantity, ecart: result.difference, motif: input.reason },
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);
  return getProduct(auth, input.productId);
}

// ---------------------------------------------------------------------------
// Historique des mouvements
// ---------------------------------------------------------------------------

/** Fuseau Africa/Conakry = UTC : un jour « AAAA-MM-JJ » couvre [00:00, 24:00[ UTC. */
function dateRange(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  if (!from && !to) return undefined;
  return {
    ...(from && { gte: new Date(`${from}T00:00:00.000Z`) }),
    ...(to && { lt: new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86_400_000) }),
  };
}

export async function listMovements(auth: AuthContext, rawQuery: unknown) {
  const query = listMovementsQuerySchema.parse(rawQuery);
  const where: Prisma.StockMovementWhereInput = {
    companyId: auth.companyId,
    ...(query.productId && { productId: query.productId }),
    ...(query.type && { type: query.type }),
    ...(query.userId && { createdById: query.userId }),
    ...(dateRange(query.from, query.to) && { createdAt: dateRange(query.from, query.to) }),
  };
  const [rows, total] = await Promise.all([
    prisma.stockMovement.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: { product: { select: { id: true, name: true, reference: true, unit: { select: { symbol: true } } } } },
      ...toSkipTake(query),
    }),
    prisma.stockMovement.count({ where }),
  ]);

  const userIds = [...new Set(rows.map((r) => r.createdById))];
  const users = new Map(
    (await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]),
  );

  return toPage(
    rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      type: r.type as StockMovementType,
      // Une correction manuelle (bouton « Corriger ») est un ajustement, affiché comme tel.
      typeLabel: r.sourceType === "stock.adjust" ? "Correction de stock" : STOCK_MOVEMENT_LABELS[r.type as StockMovementType],
      quantity: Number(r.quantity),
      unitCost: Number(r.unitCost),
      /** Valeur du mouvement (positive pour une entrée, négative pour une sortie). */
      value: Math.round(Number(r.quantity) * Number(r.unitCost)),
      balanceAfter: Number(r.balanceAfter),
      reason: r.reason,
      sourceType: r.sourceType,
      sourceId: r.sourceId,
      product: { id: r.product.id, name: r.product.name, reference: r.product.reference, unit: r.product.unit?.symbol ?? null },
      createdBy: { id: r.createdById, fullName: users.get(r.createdById) ?? "—" },
    })),
    total,
    query,
  );
}

const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? "" : String(value);
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const csvNumber = (n: number) => String(n).replace(".", ",");

export async function exportMovementsCsv(auth: AuthContext, rawQuery: unknown): Promise<string> {
  const base = listMovementsQuerySchema.parse({ ...(rawQuery as object), page: 1, pageSize: 100 });
  const rows = [];
  for (let page = 1; ; page++) {
    const batch = await listMovements(auth, { ...base, page, pageSize: 100 });
    rows.push(...batch.items);
    if (page >= batch.pageCount || page >= 500) break;
  }
  const header = ["Date", "Type", "Référence", "Produit", "Quantité", "Unité", "Coût unitaire (GNF)", "Valeur (GNF)", "Stock après", "Motif", "Utilisateur"];
  const lines = rows.map((m) =>
    [
      m.createdAt.toISOString().replace("T", " ").slice(0, 16),
      m.typeLabel, m.product.reference, m.product.name, csvNumber(m.quantity), m.product.unit ?? "",
      m.unitCost, m.value, csvNumber(m.balanceAfter), m.reason ?? "", m.createdBy.fullName,
    ].map(csvCell).join(";"),
  );
  return `﻿${[header.join(";"), ...lines].join("\r\n")}\r\n`;
}

// ---------------------------------------------------------------------------
// Synthèse : valeur du stock et alertes
// ---------------------------------------------------------------------------

export async function getSummary(auth: AuthContext) {
  const rows = await prisma.$queryRaw<
    { categoryId: string | null; categoryName: string | null; parentName: string | null; products: bigint; value: Prisma.Decimal | null; low: bigint; out: bigint }[]
  >`
    SELECT c."id" AS "categoryId", c."name" AS "categoryName", parent."name" AS "parentName",
           COUNT(p."id") AS "products",
           SUM(COALESCE(s.q, 0) * COALESCE(s.avg, 0)) AS "value",
           COUNT(*) FILTER (WHERE COALESCE(s.q, 0) > 0 AND COALESCE(s.q, 0) <= p."alertThreshold") AS "low",
           COUNT(*) FILTER (WHERE COALESCE(s.q, 0) <= 0) AS "out"
    FROM "products" p
    LEFT JOIN (
      SELECT "productId", SUM("quantity") AS q, MAX("averageCost") AS avg FROM "product_stocks" GROUP BY "productId"
    ) s ON s."productId" = p."id"
    LEFT JOIN "categories" c ON c."id" = p."categoryId"
    LEFT JOIN "categories" parent ON parent."id" = c."parentId"
    WHERE p."companyId" = ${auth.companyId}::uuid AND p."trackStock" AND p."archivedAt" IS NULL
    GROUP BY c."id", c."name", parent."name"
    ORDER BY "value" DESC NULLS LAST`;

  const byCategory = rows.map((r) => ({
    categoryId: r.categoryId,
    category: r.categoryName ? (r.parentName ? `${r.parentName} › ${r.categoryName}` : r.categoryName) : "Sans catégorie",
    products: Number(r.products),
    value: Math.round(Number(r.value ?? 0)),
    low: Number(r.low),
    out: Number(r.out),
  }));
  return {
    totalValue: byCategory.reduce((sum, c) => sum + c.value, 0),
    products: byCategory.reduce((sum, c) => sum + c.products, 0),
    low: byCategory.reduce((sum, c) => sum + c.low, 0),
    out: byCategory.reduce((sum, c) => sum + c.out, 0),
    byCategory,
  };
}
