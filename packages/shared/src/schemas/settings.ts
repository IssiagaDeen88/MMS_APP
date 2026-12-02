import { z } from "zod";
import { DOCUMENT_TYPES } from "../documents/numbering.js";
import { amountGnfSchema, phoneGnSchema, requiredText } from "./common.js";
import { emailSchema } from "./users.js";

/**
 * Schémas du module Paramètres (section 4.11), communs à l'API et au Web.
 */

/** Champ facultatif : une chaîne vide (formulaire) devient null. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? null : value), schema.nullable().optional());

const text = (label: string, max: number) =>
  z.string().trim().max(max, { error: `${label} ne doit pas dépasser ${max} caractères.` });

const percentSchema = (label: string) =>
  z.coerce
    .number({ error: `${label} doit être un nombre.` })
    .min(0, { error: `${label} ne peut pas être négatif.` })
    .max(100, { error: `${label} ne peut pas dépasser 100 %.` })
    .refine((v) => Number.isInteger(v * 100), { error: `${label} : 2 décimales au maximum.` });

export const PAYMENT_METHOD_KINDS = ["CASH", "MOBILE_MONEY", "BANK_TRANSFER", "CHEQUE", "OTHER"] as const;
export type PaymentMethodKind = (typeof PAYMENT_METHOD_KINDS)[number];
export const PAYMENT_METHOD_KIND_LABELS: Record<PaymentMethodKind, string> = {
  CASH: "Espèces",
  MOBILE_MONEY: "Mobile money",
  BANK_TRANSFER: "Virement bancaire",
  CHEQUE: "Chèque",
  OTHER: "Autre",
};

// ---------------------------------------------------------------------------
// Entreprise, factures et seuils
// ---------------------------------------------------------------------------

export const updateSettingsSchema = z
  .object({
    // Identité
    name: requiredText("Le nom de l'entreprise", 150),
    legalName: optional(text("La raison sociale", 200)),
    nif: optional(text("Le NIF", 50)),
    rccm: optional(text("Le RCCM", 80)),
    address: optional(text("L'adresse", 300)),
    phone: optional(phoneGnSchema),
    email: optional(emailSchema),
    // Factures et reçus
    vatEnabled: z.boolean(),
    vatRate: percentSchema("Le taux de TVA"),
    invoiceFooter: optional(text("La mention des factures", 1000)),
    receiptFooter: optional(text("La mention des reçus", 1000)),
    // Règles et seuils
    allowNegativeStock: z.boolean(),
    defaultMaxDiscountPct: percentSchema("Le plafond de remise"),
    expenseApprovalThreshold: amountGnfSchema,
    defaultAlertThreshold: z.coerce
      .number({ error: "Le seuil d'alerte doit être un nombre." })
      .min(0, { error: "Le seuil d'alerte ne peut pas être négatif." })
      .max(1_000_000_000, { error: "Seuil d'alerte trop élevé." }),
    // Notifications « activité inhabituelle » (0 = désactivée)
    cashDifferenceAlert: amountGnfSchema,
    cancellationAlertCount: z.coerce
      .number({ error: "Le nombre d'annulations doit être un nombre." })
      .int({ error: "Le nombre d'annulations doit être un nombre entier." })
      .min(0, { error: "Le nombre d'annulations ne peut pas être négatif." })
      .max(1000, { error: "Nombre d'annulations trop élevé." }),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, { error: "Aucune modification envoyée." });
export type UpdateSettingsInput = z.input<typeof updateSettingsSchema>;

// ---------------------------------------------------------------------------
// Numérotation
// ---------------------------------------------------------------------------

export const documentFormatSchema = z.object({
  type: z.enum(DOCUMENT_TYPES, { error: "Type de document inconnu." }),
  prefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,8}$/, { error: "Le préfixe doit faire 1 à 8 caractères : lettres sans accent ou chiffres." }),
  padding: z.coerce
    .number()
    .int({ error: "Le nombre de chiffres doit être un entier." })
    .min(3, { error: "Au moins 3 chiffres." })
    .max(10, { error: "Au plus 10 chiffres." }),
  resetYearly: z.boolean(),
});

export const updateNumberingSchema = z.object({
  formats: z
    .array(documentFormatSchema)
    .min(1, { error: "Aucun format envoyé." })
    .superRefine((formats, ctx) => {
      const types = new Set<string>();
      const prefixes = new Map<string, string>();
      for (const f of formats) {
        if (types.has(f.type)) ctx.addIssue({ code: "custom", message: `Type en double : ${f.type}` });
        types.add(f.type);
        const other = prefixes.get(f.prefix);
        if (other) ctx.addIssue({ code: "custom", message: `Le préfixe « ${f.prefix} » est utilisé deux fois.` });
        prefixes.set(f.prefix, f.type);
      }
    }),
});
export type UpdateNumberingInput = z.input<typeof updateNumberingSchema>;

// ---------------------------------------------------------------------------
// Modes de paiement, agence, caisses
// ---------------------------------------------------------------------------

export const paymentMethodSchema = z.object({
  name: requiredText("Le nom du mode de paiement", 60),
  kind: z.enum(PAYMENT_METHOD_KINDS, { error: "Type de paiement inconnu." }),
  requiresReference: z.boolean().default(false),
});
export type PaymentMethodInput = z.input<typeof paymentMethodSchema>;

export const updatePaymentMethodSchema = paymentMethodSchema
  .extend({ isActive: z.boolean() })
  .partial()
  .refine((data) => Object.keys(data).length > 0, { error: "Aucune modification envoyée." });

export const reorderSchema = z.object({
  ids: z.array(z.uuid({ error: "Identifiant invalide." })).min(1),
});

export const updateBranchSchema = z
  .object({
    name: requiredText("Le nom de l'agence", 100),
    address: optional(text("L'adresse", 300)),
    phone: optional(phoneGnSchema),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, { error: "Aucune modification envoyée." });

export const cashRegisterSchema = z.object({
  name: requiredText("Le nom de la caisse", 60),
  /** Facultatif : par défaut, l'agence principale. */
  branchId: z.uuid().optional(),
});

/** Employés autorisés à ouvrir une caisse (remplace la liste entière ; vide = l'administrateur seul). */
export const cashRegisterUsersSchema = z.object({
  userIds: z.array(z.uuid({ error: "Employé invalide." })).max(200, { error: "Trop d'employés." }),
});

export const updateCashRegisterSchema = z
  .object({ name: requiredText("Le nom de la caisse", 60), isActive: z.boolean() })
  .partial()
  .refine((data) => Object.keys(data).length > 0, { error: "Aucune modification envoyée." });
