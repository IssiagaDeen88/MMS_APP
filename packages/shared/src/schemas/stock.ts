import { z } from "zod";
import { amountGnfSchema, idSchema, paginationSchema, requiredText } from "./common.js";
import { quantitySchema } from "./products.js";

/**
 * Schémas du stock (section 4.3) : entrées, sorties, corrections, inventaires, historique.
 */

export const STOCK_MOVEMENT_TYPES = [
  "PURCHASE_RECEIPT",
  "PURCHASE_RETURN",
  "SALE",
  "SALE_RETURN",
  "SALE_CANCELLATION",
  "INVENTORY_ADJUSTMENT",
  "MANUAL_IN",
  "MANUAL_OUT",
] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

export const STOCK_MOVEMENT_LABELS: Record<StockMovementType, string> = {
  PURCHASE_RECEIPT: "Réception fournisseur",
  PURCHASE_RETURN: "Retour fournisseur",
  SALE: "Vente",
  SALE_RETURN: "Retour client",
  SALE_CANCELLATION: "Annulation de vente",
  INVENTORY_ADJUSTMENT: "Ajustement d'inventaire",
  MANUAL_IN: "Entrée manuelle",
  MANUAL_OUT: "Sortie manuelle",
};

/** Motifs proposés (le choix « Autre » demande une précision). */
export const STOCK_IN_REASONS = ["Achat au comptant", "Don", "Retour d'un prêt", "Stock retrouvé", "Autre"] as const;
export const STOCK_OUT_REASONS = ["Casse", "Produit périmé", "Consommation interne", "Perte ou vol", "Don", "Autre"] as const;

const reasonSchema = (label = "Le motif") =>
  requiredText(label, 200);

export const stockEntrySchema = z.object({
  productId: idSchema,
  quantity: quantitySchema("La quantité").refine((q) => q > 0, { error: "La quantité doit être supérieure à 0." }),
  /** Coût unitaire de l'entrée (sert au calcul du CUMP). */
  unitCost: amountGnfSchema,
  reason: reasonSchema(),
});
export type StockEntryInput = z.input<typeof stockEntrySchema>;

export const stockExitSchema = z.object({
  productId: idSchema,
  quantity: quantitySchema("La quantité").refine((q) => q > 0, { error: "La quantité doit être supérieure à 0." }),
  reason: reasonSchema(),
});
export type StockExitInput = z.input<typeof stockExitSchema>;

/** Correction : on saisit la quantité réellement constatée ; l'écart est calculé par le serveur. */
export const stockAdjustSchema = z.object({
  productId: idSchema,
  countedQuantity: quantitySchema("La quantité constatée"),
  reason: reasonSchema("Le motif de la correction"),
});
export type StockAdjustInput = z.input<typeof stockAdjustSchema>;

/** Date « AAAA-MM-JJ » (jour entier, fuseau Africa/Conakry = UTC). */
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date invalide (AAAA-MM-JJ)." });

export const listMovementsQuerySchema = paginationSchema.extend({
  productId: idSchema.optional(),
  type: z.enum(STOCK_MOVEMENT_TYPES).optional(),
  userId: idSchema.optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});

// ---------------------------------------------------------------------------
// Inventaires
// ---------------------------------------------------------------------------

export const INVENTORY_STATUSES = ["DRAFT", "VALIDATED", "CANCELLED"] as const;
export type InventoryStatus = (typeof INVENTORY_STATUSES)[number];
export const INVENTORY_STATUS_LABELS: Record<InventoryStatus, string> = {
  DRAFT: "En cours",
  VALIDATED: "Validé",
  CANCELLED: "Annulé",
};

export const createInventorySchema = z.object({
  /** Facultatif : limite l'inventaire à une catégorie (et ses sous-catégories). */
  categoryId: idSchema.nullable().optional(),
  note: z.string().trim().max(300).nullable().optional(),
});

export const countInventorySchema = z.object({
  lines: z
    .array(
      z.object({
        productId: idSchema,
        /** null = remettre la ligne à « non comptée ». */
        countedQty: quantitySchema("La quantité comptée").nullable(),
      }),
    )
    .min(1, { error: "Aucune quantité envoyée." })
    .max(5000),
});
export type CountInventoryInput = z.input<typeof countInventorySchema>;
