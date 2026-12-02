import type { Prisma, StockMovementType } from "../generated/prisma/client.js";
import { HttpError } from "./http-error.js";
import { notify } from "./notifications.js";

/**
 * Registre du stock (section 4.3) : TOUTE variation passe par recordStockMovement.
 *
 * - Un mouvement n'est jamais modifié ni supprimé ; une erreur se corrige par un nouveau mouvement.
 * - La ligne de stock (produit × agence) est verrouillée (SELECT … FOR UPDATE) jusqu'à la fin de la
 *   transaction : deux ventes simultanées du même article ne peuvent pas vendre plus que le stock (section 5).
 * - Valorisation au coût unitaire moyen pondéré (CUMP), en GNF entiers :
 *     entrée : nouveau CUMP = (stock × CUMP + quantité entrée × coût) / (stock + quantité entrée)
 *     sortie : le CUMP ne change pas ; le coût de la sortie est figé au CUMP du moment.
 * - Le stock ne peut pas devenir négatif, sauf si les Paramètres l'autorisent.
 *
 * À appeler DANS la transaction de l'opération (vente, réception, inventaire…).
 */

type Tx = Prisma.TransactionClient;

/** Quantités : 3 décimales, calculées en millièmes entiers pour éviter les erreurs d'arrondi. */
const toMilli = (q: number | Prisma.Decimal) => Math.round(Number(q) * 1000);
const fromMilli = (m: number) => m / 1000;

export interface StockMovementInput {
  companyId: string;
  branchId: string;
  productId: string;
  type: StockMovementType;
  /** Positif = entrée, négatif = sortie. */
  quantity: number;
  /** Coût unitaire en GNF, obligatoire pour une entrée ; ignoré pour une sortie (CUMP du moment). */
  unitCost?: number;
  reason?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  userId: string;
  /** Corrections et inventaires : la quantité constatée fait foi, même si le résultat est négatif. */
  allowNegative?: boolean;
}

export interface StockMovementResult {
  movementId: string;
  balanceAfter: number;
  averageCost: number;
  /** Coût unitaire retenu pour ce mouvement (figé). */
  unitCost: number;
}

export async function recordStockMovement(tx: Tx, input: StockMovementInput): Promise<StockMovementResult> {
  const qtyMilli = toMilli(input.quantity);
  if (qtyMilli === 0) throw new HttpError(400, "INVALID_QUANTITY", "La quantité du mouvement ne peut pas être nulle.");

  const product = await tx.product.findFirst({
    where: { id: input.productId, companyId: input.companyId },
    select: { name: true, trackStock: true, alertThreshold: true, unit: { select: { allowsDecimal: true, symbol: true } } },
  });
  if (!product) throw new HttpError(404, "PRODUCT_NOT_FOUND", "Produit introuvable.");
  if (!product.trackStock) {
    throw new HttpError(400, "STOCK_NOT_TRACKED", `Le stock de « ${product.name} » n'est pas suivi.`);
  }
  if (product.unit && !product.unit.allowsDecimal && qtyMilli % 1000 !== 0) {
    throw new HttpError(400, "INVALID_QUANTITY", `« ${product.name} » se compte en ${product.unit.symbol} entiers : pas de décimales.`);
  }

  // Crée la ligne si besoin, puis la verrouille jusqu'à la fin de la transaction.
  await tx.$executeRaw`
    INSERT INTO "product_stocks" ("productId", "branchId", "quantity", "averageCost", "updatedAt")
    VALUES (${input.productId}::uuid, ${input.branchId}::uuid, 0, 0, now())
    ON CONFLICT ("productId", "branchId") DO NOTHING`;
  const [row] = await tx.$queryRaw<{ quantity: Prisma.Decimal; averageCost: bigint }[]>`
    SELECT "quantity", "averageCost" FROM "product_stocks"
    WHERE "productId" = ${input.productId}::uuid AND "branchId" = ${input.branchId}::uuid
    FOR UPDATE`;
  if (!row) throw new Error("Ligne de stock introuvable.");

  const beforeMilli = toMilli(row.quantity);
  const beforeCost = Number(row.averageCost);
  const afterMilli = beforeMilli + qtyMilli;

  let unitCost: number;
  let averageCost: number;
  if (qtyMilli > 0) {
    if (input.unitCost === undefined || !Number.isSafeInteger(input.unitCost) || input.unitCost < 0) {
      throw new HttpError(400, "INVALID_COST", "Le coût unitaire d'une entrée doit être un montant entier positif ou nul (GNF).");
    }
    unitCost = input.unitCost;
    // Stock nul ou négatif avant l'entrée : le CUMP repart du coût de l'entrée.
    averageCost =
      beforeMilli <= 0 ? unitCost : Math.round((beforeMilli * beforeCost + qtyMilli * unitCost) / (beforeMilli + qtyMilli));
  } else {
    unitCost = beforeCost;
    averageCost = beforeCost;
    if (afterMilli < 0 && !input.allowNegative) {
      const company = await tx.company.findUniqueOrThrow({ where: { id: input.companyId }, select: { allowNegativeStock: true } });
      if (!company.allowNegativeStock) {
        const unit = product.unit?.symbol ? ` ${product.unit.symbol}` : "";
        throw new HttpError(
          409,
          "INSUFFICIENT_STOCK",
          `Stock insuffisant pour « ${product.name} » : ${fromMilli(beforeMilli)}${unit} disponible(s), ${fromMilli(-qtyMilli)}${unit} demandé(s).`,
          { productId: input.productId, disponible: fromMilli(beforeMilli), demande: fromMilli(-qtyMilli) },
        );
      }
    }
  }

  await tx.productStock.update({
    where: { productId_branchId: { productId: input.productId, branchId: input.branchId } },
    data: { quantity: fromMilli(afterMilli), averageCost: BigInt(averageCost) },
  });
  const movement = await tx.stockMovement.create({
    data: {
      companyId: input.companyId,
      branchId: input.branchId,
      productId: input.productId,
      type: input.type,
      quantity: fromMilli(qtyMilli),
      unitCost: BigInt(unitCost),
      balanceAfter: fromMilli(afterMilli),
      reason: input.reason ?? null,
      sourceType: input.sourceType ?? null,
      sourceId: input.sourceId ?? null,
      createdById: input.userId,
    },
    select: { id: true },
  });

  // Notification quand une sortie fait passer le produit à zéro (rupture) ou sous son seuil d'alerte.
  if (qtyMilli < 0) {
    const thresholdMilli = toMilli(product.alertThreshold);
    const unit = product.unit?.symbol ? ` ${product.unit.symbol}` : "";
    const link = `/produits/${input.productId}`;
    if (beforeMilli > 0 && afterMilli <= 0) {
      await notify(tx, {
        companyId: input.companyId,
        type: "stock_out",
        title: `Rupture : ${product.name}`,
        body: "Le stock est épuisé. Pensez à réapprovisionner.",
        link,
        key: `stock_out:${input.productId}`,
        to: { permission: "purchases.create" },
      });
    } else if (thresholdMilli > 0 && beforeMilli > thresholdMilli && afterMilli <= thresholdMilli) {
      await notify(tx, {
        companyId: input.companyId,
        type: "stock_low",
        title: `Stock faible : ${product.name}`,
        body: `Il reste ${fromMilli(afterMilli)}${unit} (seuil d'alerte : ${fromMilli(thresholdMilli)}${unit}).`,
        link,
        key: `stock_low:${input.productId}`,
        to: { permission: "purchases.create" },
      });
    }
  }

  return { movementId: movement.id, balanceAfter: fromMilli(afterMilli), averageCost, unitCost };
}

/** Agence de travail : celle de l'utilisateur, sinon l'agence principale (V1 : une seule agence). */
export async function resolveBranchId(tx: Pick<Tx, "branch">, companyId: string, preferred: string | null): Promise<string> {
  if (preferred) return preferred;
  const branch = await tx.branch.findFirst({
    where: { companyId, isActive: true },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (!branch) throw new HttpError(400, "NO_BRANCH", "Aucune agence active.");
  return branch.id;
}

/** Verrouille la ligne de stock (créée si besoin) et renvoie la quantité et le CUMP actuels. */
export async function lockStock(tx: Tx, productId: string, branchId: string): Promise<{ quantity: number; averageCost: number }> {
  await tx.$executeRaw`
    INSERT INTO "product_stocks" ("productId", "branchId", "quantity", "averageCost", "updatedAt")
    VALUES (${productId}::uuid, ${branchId}::uuid, 0, 0, now())
    ON CONFLICT ("productId", "branchId") DO NOTHING`;
  const [row] = await tx.$queryRaw<{ quantity: Prisma.Decimal; averageCost: bigint }[]>`
    SELECT "quantity", "averageCost" FROM "product_stocks"
    WHERE "productId" = ${productId}::uuid AND "branchId" = ${branchId}::uuid
    FOR UPDATE`;
  if (!row) throw new Error("Ligne de stock introuvable.");
  return { quantity: fromMilli(toMilli(row.quantity)), averageCost: Number(row.averageCost) };
}

/**
 * Amène le stock à une quantité constatée (correction) : l'écart est calculé SOUS VERROU,
 * donc juste même si une vente a lieu au même instant. Renvoie null s'il n'y a aucun écart.
 * Un écart positif est valorisé au CUMP actuel (ou, à défaut, au prix d'achat du produit).
 */
export async function adjustStockTo(
  tx: Tx,
  input: Omit<StockMovementInput, "quantity" | "unitCost" | "type"> & { targetQuantity: number },
): Promise<(StockMovementResult & { difference: number; before: number }) | null> {
  const current = await lockStock(tx, input.productId, input.branchId);
  const differenceMilli = toMilli(input.targetQuantity) - toMilli(current.quantity);
  if (differenceMilli === 0) return null;

  let unitCost = current.averageCost;
  if (differenceMilli > 0 && unitCost === 0) {
    const product = await tx.product.findUnique({ where: { id: input.productId }, select: { purchasePrice: true } });
    unitCost = Number(product?.purchasePrice ?? 0);
  }
  const result = await recordStockMovement(tx, {
    ...input,
    type: "INVENTORY_ADJUSTMENT",
    quantity: fromMilli(differenceMilli),
    unitCost,
    allowNegative: true,
  });
  return { ...result, difference: fromMilli(differenceMilli), before: current.quantity };
}

/**
 * Stock de départ de produits CRÉÉS DANS LA MÊME TRANSACTION (import de produits).
 * Ces produits n'ont encore aucune ligne de stock ni aucun mouvement : personne d'autre ne peut
 * les vendre avant la fin de la transaction, donc pas de verrou, et le CUMP est le coût d'entrée.
 * Les lignes sont écrites en lot (quelques requêtes pour des milliers de produits).
 */
export async function recordInitialStocks(
  tx: Tx,
  input: {
    companyId: string;
    branchId: string;
    userId: string;
    sourceType: string;
    items: { productId: string; quantity: number; unitCost: number }[];
  },
): Promise<void> {
  const items = input.items.filter((i) => toMilli(i.quantity) > 0);
  for (const item of items) {
    if (!Number.isSafeInteger(item.unitCost) || item.unitCost < 0) {
      throw new HttpError(400, "INVALID_COST", "Le coût unitaire d'une entrée doit être un montant entier positif ou nul (GNF).");
    }
  }
  for (let i = 0; i < items.length; i += 500) {
    const chunk = items.slice(i, i + 500);
    await tx.productStock.createMany({
      data: chunk.map((item) => ({
        productId: item.productId,
        branchId: input.branchId,
        quantity: fromMilli(toMilli(item.quantity)),
        averageCost: BigInt(item.unitCost),
      })),
    });
    await tx.stockMovement.createMany({
      data: chunk.map((item) => ({
        companyId: input.companyId,
        branchId: input.branchId,
        productId: item.productId,
        type: "MANUAL_IN" as const,
        quantity: fromMilli(toMilli(item.quantity)),
        unitCost: BigInt(item.unitCost),
        balanceAfter: fromMilli(toMilli(item.quantity)),
        reason: "Stock initial",
        sourceType: input.sourceType,
        sourceId: item.productId,
        createdById: input.userId,
      })),
    });
  }
}
