import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";

/**
 * Recherches utiles aux écrans d'achat (comme /pos/products pour la caisse) : un acheteur ou un
 * magasinier n'a pas forcément accès au catalogue, aux fiches fournisseurs ou aux Paramètres.
 * Lecture seule, informations strictement nécessaires.
 */

const searchSchema = z.object({ q: z.string().trim().max(100).default("") });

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
