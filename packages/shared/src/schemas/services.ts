import { z } from "zod";
import { amountGnfSchema, idSchema, paginationSchema, requiredText } from "./common.js";

/**
 * Services multiservices (section 4.5), communs à l'API et au Web.
 * Catalogue (catégories, services, tarifs) → demande de prestation PRE-… → attribution → statuts
 * (En attente, En cours, Terminé, Livré, Annulé) → acomptes et solde. Montants en GNF entiers.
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

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

export const serviceCategorySchema = z.object({ name: requiredText("Le nom de la catégorie", 80) });
export const updateServiceCategorySchema = z.object({ name: requiredText("Le nom de la catégorie", 80).optional(), isActive: z.boolean().optional() });

export const createServiceSchema = z.object({
  name: requiredText("Le nom du service", 120),
  categoryId: idSchema.nullable().optional(),
  description: optionalText(1000, "La description"),
  price: amountGnfSchema,
});
export type ServiceInput = z.input<typeof createServiceSchema>;
export const updateServiceSchema = createServiceSchema.partial().extend({ isActive: z.boolean().optional() });

export const listServicesQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  categoryId: idSchema.optional(),
  /** active (par défaut) : services proposés ; all : y compris les désactivés. */
  status: z.enum(["active", "all"]).default("active"),
});

// ---------------------------------------------------------------------------
// Prestations
// ---------------------------------------------------------------------------

export const SERVICE_ORDER_STATUS_LABELS = {
  PENDING: "En attente",
  IN_PROGRESS: "En cours",
  DONE: "Terminé",
  DELIVERED: "Livré",
  CANCELLED: "Annulé",
} as const;
export type ServiceOrderStatus = keyof typeof SERVICE_ORDER_STATUS_LABELS;
export const SERVICE_ORDER_STATUSES = Object.keys(SERVICE_ORDER_STATUS_LABELS) as [ServiceOrderStatus, ...ServiceOrderStatus[]];

/**
 * Changements de statut permis (l'annulation a sa propre action, avec motif et remboursement).
 * Un retour en arrière d'une étape est possible (ex. travail à reprendre), jamais après la livraison.
 */
export const SERVICE_STATUS_TRANSITIONS: Record<ServiceOrderStatus, ServiceOrderStatus[]> = {
  PENDING: ["IN_PROGRESS"],
  IN_PROGRESS: ["DONE", "PENDING"],
  DONE: ["DELIVERED", "IN_PROGRESS"],
  DELIVERED: [],
  CANCELLED: [],
};

export const createServiceOrderSchema = z.object({
  serviceId: idSchema,
  customerId: idSchema.nullable().optional(),
  assignedToId: idSchema.nullable().optional(),
  /** Besoin du client (ex. « Réparation écran Samsung A12 »). */
  description: optionalText(2000, "La description"),
  /** Prix convenu ; par défaut le tarif du service. */
  price: amountGnfSchema.optional(),
  discount: amountGnfSchema.default(0),
  /** Date promise au client. */
  dueAt: dateSchema.nullable().optional(),
});
export type CreateServiceOrderInput = z.input<typeof createServiceOrderSchema>;

/** Avant la livraison : client, description, prix, remise, date promise. */
export const updateServiceOrderSchema = z.object({
  customerId: idSchema.nullable().optional(),
  description: optionalText(2000, "La description"),
  price: amountGnfSchema.optional(),
  discount: amountGnfSchema.optional(),
  dueAt: dateSchema.nullable().optional(),
});
export type UpdateServiceOrderInput = z.input<typeof updateServiceOrderSchema>;

export const assignServiceOrderSchema = z.object({ assignedToId: idSchema.nullable() });

export const serviceStatusSchema = z.object({
  status: z.enum(["PENDING", "IN_PROGRESS", "DONE", "DELIVERED"]),
  note: optionalText(500, "La note"),
});

export const servicePaymentSchema = z.object({
  amount: amountGnfSchema.refine((a) => a > 0, { error: "Le montant doit être supérieur à 0." }),
  paymentMethodId: idSchema,
  /** Espèces : montant remis (monnaie à rendre). */
  tendered: amountGnfSchema.optional(),
  reference: optionalText(100, "La référence"),
});
export type ServicePaymentInput = z.input<typeof servicePaymentSchema>;

export const cancelServiceOrderSchema = z.object({
  reason: reasonSchema,
  /** Remboursement des acomptes déjà versés (obligatoire s'il y en a). */
  refund: z.object({ paymentMethodId: idSchema, reference: optionalText(100, "La référence") }).nullable().optional(),
});
export type CancelServiceOrderInput = z.input<typeof cancelServiceOrderSchema>;

export const listServiceOrdersQuerySchema = paginationSchema.extend({
  /** Numéro, client ou service. */
  q: z.string().trim().max(100).optional(),
  status: z.enum(SERVICE_ORDER_STATUSES).optional(),
  /** open : ni livrées ni annulées. */
  state: z.enum(["open", "late", "unpaid"]).optional(),
  assignedToId: z.union([idSchema, z.literal("none"), z.literal("me")]).optional(),
  customerId: idSchema.optional(),
  serviceId: idSchema.optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});
