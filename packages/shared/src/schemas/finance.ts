import { z } from "zod";
import { amountGnfSchema, idSchema, paginationSchema, requiredText } from "./common.js";

/**
 * Finances et trésorerie (section 4.7), communs à l'API et au Web.
 * Solde par mode de paiement = toutes les entrées − toutes les sorties ; dépenses (DEP-…) avec
 * validation au-delà du seuil ; transferts entre modes ; solde de départ et corrections tracées.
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

export const financeReasonSchema = z.object({ reason: reasonSchema });

/** Période (jours entiers) ; sans date : depuis le début / jusqu'à aujourd'hui. */
export const periodQuerySchema = z.object({ from: dateSchema.optional(), to: dateSchema.optional() });

// ---------------------------------------------------------------------------
// Trésorerie : catégories de mouvements
// ---------------------------------------------------------------------------

/** Nature d'une entrée ou d'une sortie d'argent (journal et état par mode). */
export const MONEY_FLOW_LABELS = {
  sale: "Ventes",
  customer_payment: "Règlements clients",
  service: "Prestations",
  refund: "Remboursements clients",
  supplier_payment: "Règlements fournisseurs",
  expense: "Dépenses",
  transfer_in: "Transferts reçus",
  transfer_out: "Transferts envoyés",
  cash_difference: "Écarts de caisse",
  opening_balance: "Solde de départ",
  adjustment: "Corrections",
} as const;
export type MoneyFlowKind = keyof typeof MONEY_FLOW_LABELS;
export const MONEY_FLOW_KINDS = Object.keys(MONEY_FLOW_LABELS) as [MoneyFlowKind, ...MoneyFlowKind[]];

export const journalQuerySchema = paginationSchema.extend({
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  paymentMethodId: idSchema.optional(),
  kind: z.enum(MONEY_FLOW_KINDS).optional(),
  direction: z.enum(["in", "out"]).optional(),
});

/** Solde de départ ou correction d'un mode (motif obligatoire). */
export const moneyAdjustmentSchema = z.object({
  paymentMethodId: idSchema,
  type: z.enum(["opening_balance", "adjustment"]),
  direction: z.enum(["in", "out"]),
  amount: amountGnfSchema.refine((a) => a > 0, { error: "Le montant doit être supérieur à 0." }),
  reason: reasonSchema,
});
export type MoneyAdjustmentInput = z.input<typeof moneyAdjustmentSchema>;

// ---------------------------------------------------------------------------
// Dépenses
// ---------------------------------------------------------------------------

export const EXPENSE_STATUS_LABELS = {
  PENDING_APPROVAL: "À valider",
  APPROVED: "Payée",
  REJECTED: "Rejetée",
  CANCELLED: "Annulée",
} as const;
export type ExpenseStatus = keyof typeof EXPENSE_STATUS_LABELS;

export const expenseCategorySchema = z.object({ name: requiredText("Le nom de la catégorie", 80) });
export const updateExpenseCategorySchema = z.object({ name: requiredText("Le nom de la catégorie", 80).optional(), isActive: z.boolean().optional() });

export const createExpenseSchema = z.object({
  categoryId: idSchema,
  paymentMethodId: idSchema,
  amount: amountGnfSchema.refine((a) => a > 0, { error: "Le montant doit être supérieur à 0." }),
  description: requiredText("La description", 500),
  expenseDate: dateSchema,
  reference: optionalText(100, "La référence"),
});
export type CreateExpenseInput = z.input<typeof createExpenseSchema>;

export const listExpensesQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(["PENDING_APPROVAL", "APPROVED", "REJECTED", "CANCELLED"]).optional(),
  categoryId: idSchema.optional(),
  paymentMethodId: idSchema.optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});

/** Justificatif : photo (JPEG, PNG, WebP) ou PDF, 2 Mo au plus. */
export const EXPENSE_ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024;
export const EXPENSE_ATTACHMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;

// ---------------------------------------------------------------------------
// Transferts entre modes
// ---------------------------------------------------------------------------

export const fundTransferSchema = z
  .object({
    fromPaymentMethodId: idSchema,
    toPaymentMethodId: idSchema,
    amount: amountGnfSchema.refine((a) => a > 0, { error: "Le montant doit être supérieur à 0." }),
    reference: optionalText(100, "La référence"),
    note: optionalText(500, "La note"),
  })
  .refine((v) => v.fromPaymentMethodId !== v.toPaymentMethodId, { error: "Choisissez deux modes de paiement différents.", path: ["toPaymentMethodId"] });
export type FundTransferInput = z.input<typeof fundTransferSchema>;

export const listTransfersQuerySchema = paginationSchema.extend({ from: dateSchema.optional(), to: dateSchema.optional() });
