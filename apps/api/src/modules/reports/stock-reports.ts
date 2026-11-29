import {
  REPORT_MAX_DAYS,
  REPORT_MAX_ROWS,
  STOCK_ALERT_FILTERS,
  STOCK_MOVEMENT_LABELS,
  STOCK_VALUATION_FILTERS,
  stockAlertsReportSchema,
  stockMovementsReportSchema,
  stockValuationReportSchema,
  type ReportCell,
  type StockMovementType,
} from "@micka/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";
import type { ReportBody } from "./reports.service.js";

/**
 * Rapports de stock. Mêmes règles que la fiche produit et le tableau de bord :
 * produits suivis en stock et non archivés ; rupture = quantité ≤ 0 ; stock faible = 0 < quantité ≤ seuil ;
 * valeur = quantité en stock × coût moyen pondéré (les quantités négatives valent 0).
 */

const n = (v: unknown) => Number(v ?? 0);
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Filtre de catégorie : la catégorie choisie et ses sous-catégories. */
async function categoryFilter(companyId: string, categoryId: string | undefined) {
  if (!categoryId) return { sql: Prisma.empty, label: null };
  const category = await prisma.category.findFirst({ where: { id: categoryId, companyId }, select: { name: true } });
  if (!category) throw new HttpError(400, "INVALID_CATEGORY", "Catégorie introuvable.", [{ champ: "categoryId", message: "Catégorie introuvable." }]);
  return {
    sql: Prisma.sql`AND (p."categoryId" = ${categoryId}::uuid OR c."parentId" = ${categoryId}::uuid)`,
    label: { label: "Catégorie", value: category.name },
  };
}

const categoryLabel = (name: string | null, parent: string | null) => (name ? (parent ? `${parent} › ${name}` : name) : "Sans catégorie");

interface ProductStockRow {
  reference: string;
  name: string;
  categoryName: string | null;
  parentName: string | null;
  unit: string | null;
  quantity: Prisma.Decimal | null;
  alertThreshold: Prisma.Decimal;
  averageCost: bigint | null;
  purchasePrice: bigint;
  salePrice: bigint;
}

const productStockSql = (companyId: string, lastReceipt: Prisma.Sql | null, where: Prisma.Sql, orderBy: Prisma.Sql) => Prisma.sql`
  SELECT p."reference", p."name", c."name" AS "categoryName", parent."name" AS "parentName", u."symbol" AS "unit",
         COALESCE(s.q, 0) AS "quantity", p."alertThreshold", s.avg AS "averageCost", p."purchasePrice", p."salePrice"
         ${lastReceipt ? Prisma.sql`, ls."supplierName", ls."unitCost" AS "lastCost", ls."receivedAt" AS "lastReceivedAt"` : Prisma.empty}
  FROM "products" p
  LEFT JOIN (
    SELECT "productId", SUM("quantity") AS q, MAX("averageCost") AS avg FROM "product_stocks" GROUP BY "productId"
  ) s ON s."productId" = p."id"
  LEFT JOIN "categories" c ON c."id" = p."categoryId"
  LEFT JOIN "categories" parent ON parent."id" = c."parentId"
  LEFT JOIN "units" u ON u."id" = p."unitId"
  ${lastReceipt ?? Prisma.empty}
  WHERE p."companyId" = ${companyId}::uuid AND p."trackStock" AND p."archivedAt" IS NULL ${where}
  ORDER BY ${orderBy}
  LIMIT ${REPORT_MAX_ROWS + 1}`;

// ---------------------------------------------------------------------------
// Produits en rupture et à réapprovisionner
// ---------------------------------------------------------------------------

export async function stockAlertsReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = stockAlertsReportSchema.parse(rawQuery);
  const category = await categoryFilter(auth.companyId, query.categoryId);
  const q = Prisma.sql`COALESCE(s.q, 0)`;
  const state =
    query.etat === "rupture" ? Prisma.sql`AND ${q} <= 0` : query.etat === "faible" ? Prisma.sql`AND ${q} > 0 AND ${q} <= p."alertThreshold"` : Prisma.sql`AND ${q} <= GREATEST(p."alertThreshold", 0)`;

  // Dernière réception de chaque produit : fournisseur et coût d'achat les plus récents.
  const lastReceipt = Prisma.sql`
    LEFT JOIN LATERAL (
      SELECT sup."name" AS "supplierName", gri."unitCost", gr."receivedAt"
      FROM "goods_receipt_items" gri
      JOIN "goods_receipts" gr ON gr."id" = gri."goodsReceiptId"
      JOIN "suppliers" sup ON sup."id" = gr."supplierId"
      WHERE gri."productId" = p."id"
      ORDER BY gr."receivedAt" DESC
      LIMIT 1
    ) ls ON TRUE`;
  const rows = await prisma.$queryRaw<(ProductStockRow & { supplierName: string | null; lastCost: bigint | null; lastReceivedAt: Date | null })[]>(
    productStockSql(auth.companyId, lastReceipt, Prisma.sql`${state} ${category.sql}`, Prisma.sql`(${q} <= 0) DESC, p."name" ASC`),
  );
  const truncated = rows.length > REPORT_MAX_ROWS;

  let outCount = 0;
  let lowCount = 0;
  let estimate = 0;
  const lines = rows.slice(0, REPORT_MAX_ROWS).map((r): Record<string, ReportCell> => {
    const quantity = round3(n(r.quantity));
    const threshold = round3(n(r.alertThreshold));
    const out = quantity <= 0;
    if (out) outCount++;
    else lowCount++;
    // Coût unitaire retenu : dernier achat, sinon coût moyen, sinon prix d'achat indiqué sur la fiche.
    const unitCost = n(r.lastCost) || n(r.averageCost) || n(r.purchasePrice);
    const missing = round3(Math.max(threshold - quantity, 0));
    const cost = Math.round(missing * unitCost);
    estimate += cost;
    return {
      state: out ? "Rupture" : "Stock faible",
      reference: r.reference,
      name: r.name,
      category: categoryLabel(r.categoryName, r.parentName),
      unit: r.unit,
      quantity,
      threshold,
      missing,
      supplier: r.supplierName,
      lastReceivedAt: r.lastReceivedAt ? r.lastReceivedAt.toISOString() : null,
      unitCost,
      cost,
    };
  });

  return {
    filters: [{ label: "Produits", value: STOCK_ALERT_FILTERS[query.etat] }, ...(category.label ? [category.label] : [])],
    summary: [
      ...(query.etat !== "faible" ? [{ label: "Produits en rupture", value: outCount, type: "count" as const }] : []),
      ...(query.etat !== "rupture" ? [{ label: "Produits en stock faible", value: lowCount, type: "count" as const }] : []),
      { label: "Coût estimé pour revenir au seuil", value: estimate, type: "money" },
    ],
    columns: [
      { key: "state", header: "État", type: "text" },
      { key: "reference", header: "Référence", type: "text" },
      { key: "name", header: "Produit", type: "text", width: 2 },
      { key: "category", header: "Catégorie", type: "text" },
      { key: "unit", header: "Unité", type: "text" },
      { key: "quantity", header: "Stock", type: "quantity" },
      { key: "threshold", header: "Seuil", type: "quantity" },
      { key: "missing", header: "Manque", type: "quantity" },
      { key: "supplier", header: "Dernier fournisseur", type: "text" },
      { key: "lastReceivedAt", header: "Dernière réception", type: "date" },
      { key: "unitCost", header: "Coût unitaire", type: "money" },
      { key: "cost", header: "Coût estimé", type: "money" },
    ],
    rows: lines,
    totals: { cost: estimate },
    truncated,
    emptyMessage: "Aucun produit en rupture ni sous son seuil d'alerte.",
  };
}

// ---------------------------------------------------------------------------
// État du stock (valorisation)
// ---------------------------------------------------------------------------

export async function stockValuationReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = stockValuationReportSchema.parse(rawQuery);
  const category = await categoryFilter(auth.companyId, query.categoryId);
  const q = Prisma.sql`COALESCE(s.q, 0)`;
  const state = {
    tous: Prisma.empty,
    en_stock: Prisma.sql`AND ${q} > 0`,
    faible: Prisma.sql`AND ${q} > 0 AND ${q} <= p."alertThreshold"`,
    rupture: Prisma.sql`AND ${q} <= 0`,
  }[query.etat];

  const rows = await prisma.$queryRaw<ProductStockRow[]>(
    productStockSql(auth.companyId, null, Prisma.sql`${state} ${category.sql}`, Prisma.sql`parent."name" ASC NULLS FIRST, c."name" ASC NULLS LAST, p."name" ASC`),
  );
  const truncated = rows.length > REPORT_MAX_ROWS;

  let value = 0;
  let saleValue = 0;
  let inStock = 0;
  const lines = rows.slice(0, REPORT_MAX_ROWS).map((r): Record<string, ReportCell> => {
    const quantity = round3(n(r.quantity));
    const threshold = n(r.alertThreshold);
    const averageCost = n(r.averageCost);
    const salePrice = n(r.salePrice);
    const counted = Math.max(quantity, 0);
    const v = Math.round(counted * averageCost);
    const sv = Math.round(counted * salePrice);
    value += v;
    saleValue += sv;
    if (quantity > 0) inStock++;
    return {
      reference: r.reference,
      name: r.name,
      category: categoryLabel(r.categoryName, r.parentName),
      unit: r.unit,
      quantity,
      averageCost,
      value: v,
      salePrice,
      saleValue: sv,
      state: quantity <= 0 ? "Rupture" : quantity <= threshold ? "Stock faible" : "En stock",
    };
  });

  return {
    filters: [{ label: "Produits", value: STOCK_VALUATION_FILTERS[query.etat] }, ...(category.label ? [category.label] : [])],
    summary: [
      { label: "Produits", value: lines.length, type: "count" },
      { label: "Produits en stock", value: inStock, type: "count" },
      { label: "Valeur du stock (coût moyen)", value, type: "money" },
      { label: "Valeur au prix de vente", value: saleValue, type: "money" },
      { label: "Marge potentielle", value: saleValue - value, type: "money" },
    ],
    columns: [
      { key: "reference", header: "Référence", type: "text" },
      { key: "name", header: "Produit", type: "text", width: 2 },
      { key: "category", header: "Catégorie", type: "text" },
      { key: "unit", header: "Unité", type: "text" },
      { key: "quantity", header: "Quantité", type: "quantity" },
      { key: "averageCost", header: "Coût moyen", type: "money" },
      { key: "value", header: "Valeur", type: "money" },
      { key: "salePrice", header: "Prix de vente", type: "money" },
      { key: "saleValue", header: "Valeur à la vente", type: "money" },
      { key: "state", header: "État", type: "text" },
    ],
    rows: lines,
    totals: { value, saleValue },
    truncated,
    emptyMessage: "Aucun produit ne correspond à ces filtres.",
  };
}

// ---------------------------------------------------------------------------
// Mouvements de stock sur une période
// ---------------------------------------------------------------------------

const DAY = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const frDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC" });

/** Période d'un rapport : par défaut les 30 derniers jours ; Conakry = UTC. */
export function reportPeriod(from?: string, to?: string) {
  const end = to ?? (from && from > isoDay(new Date()) ? from : isoDay(new Date()));
  const start = from ?? isoDay(new Date(new Date(`${end}T00:00:00Z`).getTime() - 29 * DAY));
  const gte = new Date(`${start}T00:00:00Z`);
  const lt = new Date(new Date(`${end}T00:00:00Z`).getTime() + DAY);
  if ((lt.getTime() - gte.getTime()) / DAY > REPORT_MAX_DAYS) {
    throw new HttpError(400, "PERIOD_TOO_LONG", `La période ne peut pas dépasser ${REPORT_MAX_DAYS} jours.`, [{ champ: "from", message: `${REPORT_MAX_DAYS} jours au maximum.` }]);
  }
  return { from: start, to: end, gte, lt, label: start === end ? `le ${frDay(start)}` : `du ${frDay(start)} au ${frDay(end)}` };
}

export async function stockMovementsReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = stockMovementsReportSchema.parse(rawQuery);
  const period = reportPeriod(query.from, query.to);
  const product = query.productId
    ? await prisma.product.findFirst({ where: { id: query.productId, companyId: auth.companyId }, select: { name: true } })
    : null;
  if (query.productId && !product) throw new HttpError(400, "INVALID_PRODUCT", "Produit introuvable.", [{ champ: "productId", message: "Produit introuvable." }]);

  const where: Prisma.StockMovementWhereInput = {
    companyId: auth.companyId,
    createdAt: { gte: period.gte, lt: period.lt },
    ...(query.type && { type: query.type }),
    ...(query.productId && { productId: query.productId }),
  };
  const [rows, totals] = await Promise.all([
    prisma.stockMovement.findMany({
      where,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: REPORT_MAX_ROWS + 1,
      include: { product: { select: { name: true, reference: true, unit: { select: { symbol: true } } } } },
    }),
    // Totaux sur toute la période, même si le détail est tronqué.
    prisma.$queryRaw<{ count: bigint; entries: Prisma.Decimal | null; exits: Prisma.Decimal | null }[]>`
      SELECT COUNT(*) AS "count",
             SUM(CASE WHEN "quantity" > 0 THEN "quantity" * "unitCost" ELSE 0 END) AS "entries",
             SUM(CASE WHEN "quantity" < 0 THEN -"quantity" * "unitCost" ELSE 0 END) AS "exits"
      FROM "stock_movements"
      WHERE "companyId" = ${auth.companyId}::uuid AND "createdAt" >= ${period.gte} AND "createdAt" < ${period.lt}
        ${query.type ? Prisma.sql`AND "type" = ${query.type}::"StockMovementType"` : Prisma.empty}
        ${query.productId ? Prisma.sql`AND "productId" = ${query.productId}::uuid` : Prisma.empty}`,
  ]);
  const truncated = rows.length > REPORT_MAX_ROWS;
  const kept = rows.slice(0, REPORT_MAX_ROWS);
  const users = new Map(
    (await prisma.user.findMany({ where: { id: { in: [...new Set(kept.map((r) => r.createdById))] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]),
  );
  const entries = Math.round(n(totals[0]?.entries));
  const exits = Math.round(n(totals[0]?.exits));

  return {
    filters: [
      { label: "Période", value: period.label },
      ...(query.type ? [{ label: "Type", value: STOCK_MOVEMENT_LABELS[query.type as StockMovementType] }] : []),
      ...(product ? [{ label: "Produit", value: product.name }] : []),
    ],
    summary: [
      { label: "Mouvements", value: n(totals[0]?.count), type: "count" },
      { label: "Valeur des entrées", value: entries, type: "money" },
      { label: "Valeur des sorties", value: exits, type: "money" },
    ],
    columns: [
      { key: "date", header: "Date", type: "datetime" },
      { key: "type", header: "Type", type: "text" },
      { key: "reference", header: "Référence", type: "text" },
      { key: "name", header: "Produit", type: "text", width: 2 },
      { key: "quantity", header: "Quantité", type: "quantity" },
      { key: "unit", header: "Unité", type: "text" },
      { key: "unitCost", header: "Coût unitaire", type: "money" },
      { key: "value", header: "Valeur", type: "money" },
      { key: "balanceAfter", header: "Stock après", type: "quantity" },
      { key: "reason", header: "Motif", type: "text", width: 2 },
      { key: "user", header: "Utilisateur", type: "text" },
    ],
    rows: kept.map((m) => ({
      date: m.createdAt.toISOString(),
      // Une correction manuelle (bouton « Corriger ») est un ajustement, affichée comme telle (comme l'historique).
      type: m.sourceType === "stock.adjust" ? "Correction de stock" : STOCK_MOVEMENT_LABELS[m.type as StockMovementType],
      reference: m.product.reference,
      name: m.product.name,
      quantity: round3(n(m.quantity)),
      unit: m.product.unit?.symbol ?? null,
      unitCost: n(m.unitCost),
      value: Math.round(n(m.quantity) * n(m.unitCost)),
      balanceAfter: round3(n(m.balanceAfter)),
      reason: m.reason,
      user: users.get(m.createdById) ?? "—",
    })),
    totals: null,
    truncated,
    emptyMessage: "Aucun mouvement de stock sur cette période.",
  };
}
