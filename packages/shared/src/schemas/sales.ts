import { z } from "zod";
import { amountGnfSchema, idSchema, paginationSchema } from "./common.js";
import { quantitySchema } from "./products.js";

/**
 * Ventes & caisse (sections 4.2 et 4.7), communs à l'API et au Web.
 * Montants en GNF entiers ; tous les totaux sont calculés par l'API, jamais saisis.
 */

const optionalText = (max: number, label: string) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().max(max, { error: `${label} ne doit pas dépasser ${max} caractères.` }).nullable().optional(),
  );

// ---------------------------------------------------------------------------
// Sessions de caisse
// ---------------------------------------------------------------------------

export const openCashSessionSchema = z.object({
  cashRegisterId: idSchema,
  /** Fond de caisse en espèces au moment de l'ouverture. */
  openingFloat: amountGnfSchema.default(0),
  note: optionalText(500, "La note"),
});

export const closeCashSessionSchema = z.object({
  /** Montant constaté pour chaque mode de paiement (espèces comptées, solde Orange Money…). */
  counts: z
    .array(z.object({ paymentMethodId: idSchema, declaredAmount: amountGnfSchema }))
    .min(1, { error: "Indiquez le montant constaté pour chaque mode de paiement." }),
  note: optionalText(1000, "La note"),
});

export const validateCashSessionSchema = z.object({ note: optionalText(1000, "La note") });

export const CASH_SESSION_STATUS_LABELS = { OPEN: "Ouverte", CLOSED: "Clôturée, à valider", VALIDATED: "Validée" } as const;
export type CashSessionStatus = keyof typeof CASH_SESSION_STATUS_LABELS;

export const listCashSessionsQuerySchema = paginationSchema.extend({
  status: z.enum(["OPEN", "CLOSED", "VALIDATED"]).optional(),
  cashRegisterId: idSchema.optional(),
});

// ---------------------------------------------------------------------------
// Panier
// ---------------------------------------------------------------------------

/** Remise : en pourcentage (0 à 100) ou en montant GNF. */
export const discountInputSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("percent"),
    value: z.number({ error: "Le pourcentage doit être un nombre." }).min(0, { error: "La remise ne peut pas être négative." }).max(100, { error: "La remise ne peut pas dépasser 100 %." }),
  }),
  z.object({ type: z.literal("amount"), value: amountGnfSchema }),
]);
export type DiscountInput = z.infer<typeof discountInputSchema>;

/**
 * Ligne de panier : un produit OU une prestation (panier mixte, section 4.2).
 * À la validation de la vente, chaque ligne de prestation crée sa fiche de prestation, déjà réglée par la facture.
 */
export const addCartItemSchema = z
  .object({
    productId: idSchema.optional(),
    serviceId: idSchema.optional(),
    quantity: quantitySchema("La quantité").refine((q) => q > 0, { error: "La quantité doit être supérieure à 0." }).default(1),
  })
  .refine((v) => !!v.productId !== !!v.serviceId, { error: "Choisissez un produit ou une prestation." });

export const updateCartItemSchema = z.object({
  quantity: quantitySchema("La quantité").refine((q) => q > 0, { error: "La quantité doit être supérieure à 0." }).optional(),
  /** Prix unitaire modifié à la main (droit « Modifier le prix de vente au panier »). */
  unitPrice: amountGnfSchema.optional(),
  /** null : retire la remise de la ligne. */
  discount: discountInputSchema.nullable().optional(),
});

export const CART_STATUSES = ["OPEN", "ON_HOLD"] as const;

export const updateCartSchema = z.object({
  /** null : vente au client comptoir (anonyme). */
  customerId: idSchema.nullable().optional(),
  label: optionalText(60, "Le nom du panier"),
  /** ON_HOLD : panier mis de côté ; OPEN : panier repris. */
  status: z.enum(CART_STATUSES).optional(),
  /** Remise sur le total ; null pour la retirer. */
  discount: discountInputSchema.nullable().optional(),
});

/** Validation sur place d'une remise au-delà du plafond, par un responsable. */
export const discountApprovalSchema = z.object({
  login: z.string().trim().min(1, { error: "Saisissez l'identifiant du responsable." }),
  password: z.string().min(1, { error: "Saisissez le mot de passe du responsable." }),
});

export const checkoutSchema = z.object({
  payments: z
    .array(
      z.object({
        paymentMethodId: idSchema,
        /** Montant affecté à la vente dans ce mode (jamais plus que le reste dû). */
        amount: amountGnfSchema.refine((a) => a > 0, { error: "Le montant doit être supérieur à 0." }),
        /** Espèces : montant remis par le client, pour calculer la monnaie à rendre. */
        tendered: amountGnfSchema.optional(),
        reference: optionalText(100, "La référence"),
      }),
    )
    .max(10, { error: "10 paiements au maximum." })
    .default([]),
  /** Total affiché au caissier : si le panier a changé entre-temps, la vente est refusée. */
  expectedTotal: amountGnfSchema,
  note: optionalText(500, "La note"),
});
export type CheckoutInput = z.input<typeof checkoutSchema>;

// ---------------------------------------------------------------------------
// Ventes
// ---------------------------------------------------------------------------

export const PAYMENT_STATUS_LABELS = { UNPAID: "Non payée", PARTIAL: "Payée en partie", PAID: "Payée" } as const;
export type PaymentStatus = keyof typeof PAYMENT_STATUS_LABELS;
export const SALE_STATUS_LABELS = { COMPLETED: "Validée", PARTIALLY_RETURNED: "Retour partiel", RETURNED: "Retournée", CANCELLED: "Annulée" } as const;
export type SaleStatus = keyof typeof SALE_STATUS_LABELS;

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date invalide (AAAA-MM-JJ)." });

export const listSalesQuerySchema = paginationSchema.extend({
  /** Numéro de facture ou nom du client. */
  q: z.string().trim().max(100).optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  sellerId: idSchema.optional(),
  customerId: idSchema.optional(),
  cashSessionId: idSchema.optional(),
  paymentStatus: z.enum(["UNPAID", "PARTIAL", "PAID"]).optional(),
});

export const posProductSearchSchema = z.object({
  q: z.string().trim().min(1).max(100),
});

// ---------------------------------------------------------------------------
// Annulations et retours (avoirs)
// ---------------------------------------------------------------------------

const reasonSchema = z
  .string()
  .trim()
  .min(3, { error: "Indiquez le motif (3 caractères au moins)." })
  .max(500, { error: "Le motif ne doit pas dépasser 500 caractères." });

export const cancelSaleSchema = z.object({ reason: reasonSchema });

export const saleReturnSchema = z.object({
  items: z
    .array(
      z.object({
        saleItemId: idSchema,
        quantity: quantitySchema("La quantité retournée").refine((q) => q > 0, { error: "La quantité retournée doit être supérieure à 0." }),
        /** false : article abîmé, non remis en stock. */
        restock: z.boolean().default(true),
      }),
    )
    .min(1, { error: "Choisissez au moins un article retourné." }),
  reason: reasonSchema,
  /** Remboursement de ce qui dépasse le reste dû de la vente (sinon : null). */
  refund: z
    .object({ paymentMethodId: idSchema, reference: optionalText(100, "La référence") })
    .nullable()
    .optional(),
});
export type SaleReturnInput = z.input<typeof saleReturnSchema>;

// ---------------------------------------------------------------------------
// Règlement d'une créance client
// ---------------------------------------------------------------------------

export const customerPaymentSchema = z.object({
  amount: amountGnfSchema.refine((a) => a > 0, { error: "Le montant doit être supérieur à 0." }),
  paymentMethodId: idSchema,
  /** Espèces : montant remis (monnaie à rendre). */
  tendered: amountGnfSchema.optional(),
  reference: optionalText(100, "La référence"),
  note: optionalText(500, "La note"),
});
export type CustomerPaymentInput = z.input<typeof customerPaymentSchema>;

// ---------------------------------------------------------------------------
// Devis / proforma
// ---------------------------------------------------------------------------

export const createQuoteSchema = z.object({
  validityDays: z.number().int().min(1, { error: "1 jour au minimum." }).max(365, { error: "365 jours au maximum." }).default(30),
  note: optionalText(500, "La note"),
});

export const QUOTE_FILTERS = ["valid", "expired", "converted", "refused"] as const;
export const QUOTE_STATE_LABELS = { valid: "Valable", expired: "Expiré", converted: "Transformé en vente", refused: "Refusé" } as const;
export type QuoteState = keyof typeof QUOTE_STATE_LABELS;

export const listQuotesQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  state: z.enum(QUOTE_FILTERS).optional(),
});

export const listAbandonedCartsQuerySchema = paginationSchema.extend({
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});
