import { z } from "zod";
import { amountGnfSchema, paginationSchema, phoneGnSchema, requiredText } from "./common.js";

/**
 * Clients (section 4.6) et fournisseurs (section 4.4), communs à l'API et au Web.
 * Montants en GNF entiers. Le solde n'est jamais saisi directement : il évolue par le registre
 * des soldes (solde de départ, ventes à crédit, factures, règlements…).
 */

/** Champ facultatif : une chaîne vide (formulaire, fichier CSV) devient null. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? null : value), schema.nullable().optional());

const emailSchema = z.string().trim().toLowerCase().pipe(z.email({ error: "Adresse e-mail invalide." }));

const contactFields = {
  name: requiredText("Le nom", 150),
  phone: optional(phoneGnSchema),
  email: optional(emailSchema),
  address: optional(z.string().trim().max(300, { error: "L'adresse ne doit pas dépasser 300 caractères." })),
  notes: optional(z.string().trim().max(1000, { error: "Les notes ne doivent pas dépasser 1 000 caractères." })),
};

/** Création seulement : solde repris (créance ou dette déjà existante avant le logiciel). */
const openingBalance = amountGnfSchema.optional();
/** Créer malgré un téléphone déjà utilisé (ex. membres d'une même famille). */
const allowDuplicatePhone = z.boolean().optional();

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

export const customerSchema = z.object({
  ...contactFields,
  /** Plafond de crédit autorisé ; 0 = pas de vente à crédit. */
  creditLimit: amountGnfSchema.default(0),
});
export const createCustomerSchema = customerSchema.extend({ openingBalance, allowDuplicatePhone });
export type CreateCustomerInput = z.input<typeof createCustomerSchema>;
export const updateCustomerSchema = customerSchema.partial().extend({ allowDuplicatePhone });
export type UpdateCustomerInput = z.input<typeof updateCustomerSchema>;

export const PARTNER_STATUSES = ["active", "archived", "all"] as const;
export const CUSTOMER_BALANCE_FILTERS = ["due", "over_limit"] as const;

export const listCustomersQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(PARTNER_STATUSES).default("active"),
  /** due : doit de l'argent ; over_limit : créance au-delà du plafond. */
  balance: z.enum(CUSTOMER_BALANCE_FILTERS).optional(),
});

// ---------------------------------------------------------------------------
// Fournisseurs
// ---------------------------------------------------------------------------

export const supplierSchema = z.object({
  ...contactFields,
  contactName: optional(z.string().trim().max(150, { error: "Le nom du contact ne doit pas dépasser 150 caractères." })),
  paymentTerms: optional(z.string().trim().max(200, { error: "Les conditions de paiement ne doivent pas dépasser 200 caractères." })),
});
export const createSupplierSchema = supplierSchema.extend({ openingBalance, allowDuplicatePhone });
export type CreateSupplierInput = z.input<typeof createSupplierSchema>;
export const updateSupplierSchema = supplierSchema.partial().extend({ allowDuplicatePhone });
export type UpdateSupplierInput = z.input<typeof updateSupplierSchema>;

export const listSuppliersQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(PARTNER_STATUSES).default("active"),
  /** due : nous lui devons de l'argent. */
  balance: z.enum(["due"]).optional(),
});

// ---------------------------------------------------------------------------
// Registre des soldes
// ---------------------------------------------------------------------------

export const BALANCE_ENTRY_TYPES = [
  "OPENING_BALANCE",
  "SALE_CREDIT",
  "SERVICE_CREDIT",
  "SALE_RETURN",
  "CUSTOMER_PAYMENT",
  "SUPPLIER_INVOICE",
  "SUPPLIER_RETURN",
  "SUPPLIER_PAYMENT",
  "ADJUSTMENT",
] as const;
export type BalanceEntryType = (typeof BALANCE_ENTRY_TYPES)[number];

export const BALANCE_ENTRY_LABELS: Record<BalanceEntryType, string> = {
  OPENING_BALANCE: "Solde de départ",
  SALE_CREDIT: "Vente à crédit",
  SERVICE_CREDIT: "Prestation à crédit",
  SALE_RETURN: "Retour de vente",
  CUSTOMER_PAYMENT: "Règlement du client",
  SUPPLIER_INVOICE: "Facture fournisseur",
  SUPPLIER_RETURN: "Retour fournisseur",
  SUPPLIER_PAYMENT: "Règlement au fournisseur",
  ADJUSTMENT: "Correction",
};

export const balanceEntriesQuerySchema = paginationSchema;
