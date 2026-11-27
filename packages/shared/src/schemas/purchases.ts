import { z } from "zod";
import { amountGnfSchema, idSchema, paginationSchema } from "./common.js";
import { quantitySchema } from "./products.js";

/**
 * Achats et fournisseurs (section 4.4), communs à l'API et au Web.
 * Commande (BC-…) → réception (BR-…, entrées de stock et CUMP) → facture fournisseur (dette)
 * → règlements. Retours au fournisseur depuis une réception. Montants en GNF entiers.
 */

const optionalText = (max: number, label: string) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().max(max, { error: `${label} ne doit pas dépasser ${max} caractères.` }).nullable().optional(),
  );

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date invalide (AAAA-MM-JJ)." });

const reasonSchema = z
  .string()
  .trim()
  .min(3, { error: "Indiquez le motif (3 caractères au moins)." })
  .max(500, { error: "Le motif ne doit pas dépasser 500 caractères." });

const positiveQuantity = (label: string) => quantitySchema(label).refine((q) => q > 0, { error: `${label} doit être supérieure à 0.` });

/** Filtres communs des listes d'achats. */
const purchaseListQuery = paginationSchema.extend({
  /** Numéro du document ou nom du fournisseur. */
  q: z.string().trim().max(100).optional(),
  supplierId: idSchema.optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});

// ---------------------------------------------------------------------------
// Bons de commande
// ---------------------------------------------------------------------------

export const PURCHASE_ORDER_STATUS_LABELS = {
  DRAFT: "Brouillon",
  ORDERED: "Commandée",
  PARTIALLY_RECEIVED: "Reçue en partie",
  RECEIVED: "Reçue",
  CANCELLED: "Annulée",
} as const;
export type PurchaseOrderStatus = keyof typeof PURCHASE_ORDER_STATUS_LABELS;
export const PURCHASE_ORDER_STATUSES = Object.keys(PURCHASE_ORDER_STATUS_LABELS) as PurchaseOrderStatus[];

const purchaseOrderItemSchema = z.object({
  productId: idSchema,
  quantity: positiveQuantity("La quantité commandée"),
  /** Coût unitaire négocié (GNF). */
  unitCost: amountGnfSchema,
});

const purchaseOrderItemsSchema = z
  .array(purchaseOrderItemSchema)
  .min(1, { error: "Ajoutez au moins un produit à la commande." })
  .max(200, { error: "200 lignes au maximum par commande." });

export const createPurchaseOrderSchema = z.object({
  supplierId: idSchema,
  expectedAt: dateSchema.nullable().optional(),
  note: optionalText(1000, "La note"),
  items: purchaseOrderItemsSchema,
});
export type CreatePurchaseOrderInput = z.input<typeof createPurchaseOrderSchema>;

/** Brouillon seulement. `items` remplace toutes les lignes. */
export const updatePurchaseOrderSchema = z.object({
  supplierId: idSchema.optional(),
  expectedAt: dateSchema.nullable().optional(),
  note: optionalText(1000, "La note"),
  items: purchaseOrderItemsSchema.optional(),
});
export type UpdatePurchaseOrderInput = z.input<typeof updatePurchaseOrderSchema>;

export const purchaseReasonSchema = z.object({ reason: reasonSchema });

export const listPurchaseOrdersQuerySchema = purchaseListQuery.extend({
  status: z.enum(PURCHASE_ORDER_STATUSES as [PurchaseOrderStatus, ...PurchaseOrderStatus[]]).optional(),
});

// ---------------------------------------------------------------------------
// Réceptions
// ---------------------------------------------------------------------------

export const createGoodsReceiptSchema = z
  .object({
    /** Réception d'une commande ; sinon achat direct (sans commande) : supplierId obligatoire. */
    purchaseOrderId: idSchema.optional(),
    supplierId: idSchema.optional(),
    /** Date de livraison (aujourd'hui par défaut). */
    receivedAt: dateSchema.optional(),
    note: optionalText(1000, "La note"),
    items: z
      .array(
        z.object({
          /** Ligne de la commande reçue (réception d'une commande). */
          purchaseOrderItemId: idSchema.optional(),
          /** Produit (achat direct). */
          productId: idSchema.optional(),
          quantity: positiveQuantity("La quantité reçue"),
          /** Coût réel ; par défaut celui de la commande (ou le prix d'achat du produit). */
          unitCost: amountGnfSchema.optional(),
        }),
      )
      .min(1, { error: "Indiquez au moins un produit reçu." })
      .max(200, { error: "200 lignes au maximum par réception." }),
  })
  .refine((v) => v.purchaseOrderId || v.supplierId, { error: "Choisissez la commande reçue ou le fournisseur.", path: ["supplierId"] });
export type CreateGoodsReceiptInput = z.input<typeof createGoodsReceiptSchema>;

export const listGoodsReceiptsQuerySchema = purchaseListQuery.extend({
  purchaseOrderId: idSchema.optional(),
  /** true : réceptions sans facture fournisseur enregistrée. */
  uninvoiced: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

// ---------------------------------------------------------------------------
// Retours au fournisseur
// ---------------------------------------------------------------------------

export const supplierReturnSchema = z.object({
  items: z
    .array(z.object({ goodsReceiptItemId: idSchema, quantity: positiveQuantity("La quantité retournée") }))
    .min(1, { error: "Choisissez au moins un produit à retourner." }),
  reason: reasonSchema,
});
export type SupplierReturnInput = z.input<typeof supplierReturnSchema>;

export const listSupplierReturnsQuerySchema = purchaseListQuery;

// ---------------------------------------------------------------------------
// Factures fournisseurs
// ---------------------------------------------------------------------------

export const SUPPLIER_INVOICE_STATUS_LABELS = { UNPAID: "Non payée", PARTIAL: "Payée en partie", PAID: "Payée", CANCELLED: "Annulée" } as const;
export type SupplierInvoiceStatus = keyof typeof SUPPLIER_INVOICE_STATUS_LABELS;

export const createSupplierInvoiceSchema = z
  .object({
    supplierId: idSchema,
    /** Réception facturée (facultatif). */
    goodsReceiptId: idSchema.nullable().optional(),
    /** Numéro porté par la facture du fournisseur. */
    reference: z.string().trim().min(1, { error: "Indiquez le numéro de la facture du fournisseur." }).max(100, { error: "100 caractères au maximum." }),
    invoiceDate: dateSchema,
    dueDate: dateSchema.nullable().optional(),
    amount: amountGnfSchema.refine((a) => a > 0, { error: "Le montant doit être supérieur à 0." }),
    note: optionalText(1000, "La note"),
  })
  .refine((v) => !v.dueDate || v.dueDate >= v.invoiceDate, { error: "L'échéance ne peut pas précéder la date de la facture.", path: ["dueDate"] });
export type CreateSupplierInvoiceInput = z.input<typeof createSupplierInvoiceSchema>;

export const listSupplierInvoicesQuerySchema = purchaseListQuery.extend({
  status: z.enum(["UNPAID", "PARTIAL", "PAID", "CANCELLED"]).optional(),
  /** true : factures non soldées dont l'échéance est dépassée. */
  overdue: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

// ---------------------------------------------------------------------------
// Règlements fournisseurs
// ---------------------------------------------------------------------------

export const supplierPaymentSchema = z.object({
  supplierId: idSchema,
  /** Facture réglée ; sans facture, le règlement solde les factures les plus anciennes. */
  supplierInvoiceId: idSchema.nullable().optional(),
  amount: amountGnfSchema.refine((a) => a > 0, { error: "Le montant doit être supérieur à 0." }),
  paymentMethodId: idSchema,
  reference: optionalText(100, "La référence"),
  paidAt: dateSchema.optional(),
  note: optionalText(500, "La note"),
});
export type SupplierPaymentInput = z.input<typeof supplierPaymentSchema>;

export const listSupplierPaymentsQuerySchema = purchaseListQuery.extend({
  paymentMethodId: idSchema.optional(),
});
