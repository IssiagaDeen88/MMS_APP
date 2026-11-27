import type { Prisma } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";

export type Tx = Prisma.TransactionClient;

/** Transactions d'achat : plusieurs lignes de stock et de solde à verrouiller. */
export const TX = { maxWait: 15_000, timeout: 60_000 } as const;

/** Quantités : 3 décimales, calculées en millièmes entiers. */
export const toMilli = (q: number | Prisma.Decimal) => Math.round(Number(q) * 1000);
export const fromMilli = (m: number) => m / 1000;

/** Valeur d'une ligne : quantité × coût unitaire, arrondie au GNF. */
export const lineAmount = (quantity: number | Prisma.Decimal, unitCost: number | bigint) => Math.round((toMilli(quantity) * Number(unitCost)) / 1000);

/** Périmètre « ses propres données » de la permission purchases.view (section 3.4). */
export const ownOnly = (auth: AuthContext) => auth.scopes.get("purchases.view") === "own";

/** Filtre de période sur un champ date (jours entiers, fuseau Conakry = UTC). */
export function dayRange(from?: string, to?: string) {
  if (!from && !to) return undefined;
  return {
    ...(from && { gte: new Date(`${from}T00:00:00.000Z`) }),
    ...(to && { lt: new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86_400_000) }),
  };
}

/** « 2026-11-28 » → date à midi UTC (évite tout décalage de jour à l'affichage). */
export const parseDay = (day: string) => new Date(`${day}T12:00:00.000Z`);

/** Fournisseur actif de l'entreprise (refuse un fournisseur archivé). */
export async function activeSupplier(db: Tx, auth: AuthContext, id: string) {
  const supplier = await db.supplier.findFirst({ where: { id, companyId: auth.companyId }, select: { id: true, name: true, archivedAt: true } });
  if (!supplier) throw new HttpError(404, "SUPPLIER_NOT_FOUND", "Fournisseur introuvable.");
  if (supplier.archivedAt) throw new HttpError(409, "SUPPLIER_ARCHIVED", `« ${supplier.name} » est archivé : restaurez-le d'abord.`);
  return supplier;
}

/**
 * Produits achetables : de l'entreprise, non archivés, à stock suivi ; quantités conformes à l'unité.
 * Renvoie les produits par identifiant.
 */
export async function purchasableProducts(db: Tx, auth: AuthContext, lines: { productId: string; quantity: number }[]) {
  const ids = [...new Set(lines.map((l) => l.productId))];
  const products = await db.product.findMany({
    where: { id: { in: ids }, companyId: auth.companyId },
    select: { id: true, name: true, reference: true, purchasePrice: true, trackStock: true, archivedAt: true, unit: { select: { allowsDecimal: true, symbol: true } } },
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  for (const line of lines) {
    const product = byId.get(line.productId);
    if (!product) throw new HttpError(404, "PRODUCT_NOT_FOUND", "Produit introuvable.");
    if (product.archivedAt) throw new HttpError(409, "PRODUCT_ARCHIVED", `« ${product.name} » est archivé.`);
    if (!product.trackStock) throw new HttpError(400, "STOCK_NOT_TRACKED", `Le stock de « ${product.name} » n'est pas suivi : il ne peut pas être acheté pour le stock.`);
    if (product.unit && !product.unit.allowsDecimal && toMilli(line.quantity) % 1000 !== 0) {
      throw new HttpError(400, "INVALID_QUANTITY", `« ${product.name} » se compte en ${product.unit.symbol} entiers : pas de décimales.`);
    }
  }
  return byId;
}

/** Noms des utilisateurs (auteurs, validateurs…). */
export async function userNames(ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((v): v is string => !!v))];
  if (unique.length === 0) return new Map<string, string>();
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } });
  return new Map(users.map((u) => [u.id, u.fullName]));
}

/** En-tête des documents imprimés (bon de commande, bon de réception). */
export const companyPrintSelect = {
  name: true,
  legalName: true,
  nif: true,
  rccm: true,
  address: true,
  phone: true,
  email: true,
  logoUrl: true,
  invoiceFooter: true,
} satisfies Prisma.CompanySelect;
