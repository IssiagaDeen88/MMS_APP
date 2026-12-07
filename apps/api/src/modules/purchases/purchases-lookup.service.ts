import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";

/**
 * Recherches utiles aux écrans d'achat (comme /pos/products pour la caisse) : un acheteur ou un
 * magasinier n'a pas forcément accès au catalogue, aux fiches fournisseurs ou aux Paramètres.
 * Lecture seule, informations strictement nécessaires.
 */

export const searchSchema = z.object({ q: z.string().trim().max(100).default("") });

export async function searchPurchaseProducts(auth: AuthContext, rawQuery: unknown) {
  const { q } = searchSchema.parse(rawQuery);
  const rows = await prisma.product.findMany({
    where: {
      companyId: auth.companyId,
      archivedAt: null,
      trackStock: true,
      ...(q && {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { reference: { contains: q, mode: "insensitive" } },
          { barcode: { equals: q, mode: "insensitive" } },
        ],
      }),
    },
    select: {
      id: true,
      name: true,
      reference: true,
      purchasePrice: true,
      unit: { select: { symbol: true, allowsDecimal: true } },
      stocks: { select: { quantity: true } },
    },
    orderBy: { name: "asc" },
    take: 20,
  });
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    reference: p.reference,
    purchasePrice: Number(p.purchasePrice),
    unit: p.unit?.symbol ?? null,
    allowsDecimal: p.unit?.allowsDecimal ?? true,
    stock: p.stocks.reduce((s, x) => s + Number(x.quantity), 0),
  }));
}

// ---------------------------------------------------------------------------
// Produits à réapprovisionner (bouton « Voir les produits en rupture » de la commande)
// ---------------------------------------------------------------------------

export const RESTOCK_STATES = ["tous", "rupture", "faible"] as const;
export const restockSchema = z.object({
  etat: z.enum(RESTOCK_STATES).default("tous"),
  /** Seulement les produits dont le dernier achat vient de ce fournisseur. */
  supplierId: z.uuid().optional(),
});
const RESTOCK_MAX = 500;

/**
 * Produits en rupture (stock à 0 ou moins) ou sous leur seuil d'alerte, avec de quoi préremplir la
 * commande : quantité pour revenir au seuil, dernier fournisseur et dernier prix d'achat
 * (sinon coût moyen, sinon prix d'achat de la fiche — même règle que le rapport de rupture).
 */
export async function restockSuggestions(auth: AuthContext, rawQuery: unknown) {
  const query = restockSchema.parse(rawQuery);
  const q = Prisma.sql`COALESCE(s.q, 0)`;
  const state =
    query.etat === "rupture"
      ? Prisma.sql`${q} <= 0`
      : query.etat === "faible"
        ? Prisma.sql`${q} > 0 AND ${q} <= p."alertThreshold"`
        : Prisma.sql`${q} <= GREATEST(p."alertThreshold", 0)`;
  const rows = await prisma.$queryRaw<
    {
      id: string;
      name: string;
      reference: string;
      unit: string | null;
      allowsDecimal: boolean | null;
      quantity: Prisma.Decimal;
      alertThreshold: Prisma.Decimal;
      averageCost: bigint | null;
      purchasePrice: bigint;
      supplierId: string | null;
      supplierName: string | null;
      lastCost: bigint | null;
    }[]
  >`
    SELECT p."id", p."name", p."reference", u."symbol" AS "unit", u."allowsDecimal",
           ${q} AS "quantity", p."alertThreshold", s.avg AS "averageCost", p."purchasePrice",
           ls."supplierId", ls."supplierName", ls."unitCost" AS "lastCost"
    FROM "products" p
    LEFT JOIN (
      SELECT "productId", SUM("quantity") AS q, MAX("averageCost") AS avg FROM "product_stocks" GROUP BY "productId"
    ) s ON s."productId" = p."id"
    LEFT JOIN "units" u ON u."id" = p."unitId"
    LEFT JOIN LATERAL (
      SELECT gr."supplierId", sup."name" AS "supplierName", gri."unitCost"
      FROM "goods_receipt_items" gri
      JOIN "goods_receipts" gr ON gr."id" = gri."goodsReceiptId"
      JOIN "suppliers" sup ON sup."id" = gr."supplierId"
      WHERE gri."productId" = p."id"
      ORDER BY gr."receivedAt" DESC
      LIMIT 1
    ) ls ON TRUE
    WHERE p."companyId" = ${auth.companyId}::uuid AND p."trackStock" AND p."archivedAt" IS NULL AND ${state}
      ${query.supplierId ? Prisma.sql`AND ls."supplierId" = ${query.supplierId}::uuid` : Prisma.empty}
    ORDER BY (${q} <= 0) DESC, p."name" ASC
    LIMIT ${RESTOCK_MAX + 1}`;

  const items = rows.slice(0, RESTOCK_MAX).map((r) => {
    const stock = Number(r.quantity);
    const threshold = Number(r.alertThreshold);
    const allowsDecimal = r.allowsDecimal ?? true;
    // Quantité pour revenir au seuil (arrondie à l'unité supérieure si l'unité ne se fractionne pas) ;
    // sans seuil d'alerte, rien à proposer : l'acheteur saisit la quantité.
    const missing = Math.round((threshold - stock) * 1000) / 1000;
    const suggested = threshold > 0 && missing > 0 ? (allowsDecimal ? missing : Math.ceil(missing)) : null;
    const unitCost = Number(r.lastCost ?? 0) || Number(r.averageCost ?? 0) || Number(r.purchasePrice) || null;
    return {
      id: r.id,
      name: r.name,
      reference: r.reference,
      unit: r.unit,
      allowsDecimal,
      state: stock <= 0 ? ("out" as const) : ("low" as const),
      stock,
      threshold,
      suggestedQuantity: suggested,
      unitCost,
      lastSupplier: r.supplierId ? { id: r.supplierId, name: r.supplierName! } : null,
    };
  });
  return { items, truncated: rows.length > RESTOCK_MAX };
}

export async function searchPurchaseSuppliers(auth: AuthContext, rawQuery: unknown) {
  const { q } = searchSchema.parse(rawQuery);
  const rows = await prisma.supplier.findMany({
    where: { companyId: auth.companyId, archivedAt: null, ...(q && { name: { contains: q, mode: "insensitive" } }) },
    select: { id: true, name: true, phone: true, balance: true, paymentTerms: true },
    orderBy: { name: "asc" },
    take: 20,
  });
  return rows.map((s) => ({ ...s, balance: Number(s.balance) }));
}

/** Modes de paiement actifs (pour régler un fournisseur). */
export async function listPurchasePaymentMethods(auth: AuthContext) {
  return prisma.paymentMethod.findMany({
    where: { companyId: auth.companyId, isActive: true },
    select: { id: true, name: true, kind: true, requiresReference: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}
