import { z } from "zod";
import { amountGnfSchema, idSchema, paginationSchema, requiredText } from "./common.js";

/**
 * Schémas du module Produits (section 4.3), communs à l'API et au Web.
 * Montants en GNF entiers ; quantités en décimal (3 chiffres après la virgule au plus).
 */

/** Champ facultatif : une chaîne vide (formulaire) devient null. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? null : value), schema.nullable().optional());

/** Quantité : nombre positif ou nul, 3 décimales au plus (ex. 1,250 kg). */
export const quantitySchema = (label = "La quantité") =>
  z.coerce
    .number({ error: `${label} doit être un nombre.` })
    .min(0, { error: `${label} ne peut pas être négative.` })
    .max(1_000_000_000, { error: `${label} est trop élevée.` })
    .refine((v) => Number.isInteger(Math.round(v * 1000)) && Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, {
      error: `${label} : 3 décimales au maximum.`,
    });

// ---------------------------------------------------------------------------
// Catégories
// ---------------------------------------------------------------------------

export const categorySchema = z.object({
  name: requiredText("Le nom de la catégorie", 80),
  /** Catégorie parente (2 niveaux au maximum). */
  parentId: optional(idSchema),
});

export const updateCategorySchema = categorySchema
  .extend({ isActive: z.boolean() })
  .partial()
  .refine((d) => Object.keys(d).length > 0, { error: "Aucune modification envoyée." });

// ---------------------------------------------------------------------------
// Unités
// ---------------------------------------------------------------------------

export const unitSchema = z.object({
  name: requiredText("Le nom de l'unité", 40),
  symbol: requiredText("Le symbole", 10),
  /** Quantités décimales autorisées (ex. kg, litre) ou entières seulement (ex. pièce). */
  allowsDecimal: z.boolean().default(false),
});

export const updateUnitSchema = unitSchema
  .partial()
  .refine((d) => Object.keys(d).length > 0, { error: "Aucune modification envoyée." });

/** Unités proposées en un clic (rien n'est créé automatiquement : décision 0002). */
export const COMMON_UNITS = [
  { name: "Pièce", symbol: "pce", allowsDecimal: false },
  { name: "Kilogramme", symbol: "kg", allowsDecimal: true },
  { name: "Litre", symbol: "L", allowsDecimal: true },
  { name: "Mètre", symbol: "m", allowsDecimal: true },
  { name: "Carton", symbol: "ctn", allowsDecimal: false },
  { name: "Paquet", symbol: "pqt", allowsDecimal: false },
  { name: "Sac", symbol: "sac", allowsDecimal: false },
] as const;

// ---------------------------------------------------------------------------
// Produits
// ---------------------------------------------------------------------------

const productFields = {
  /** Vide → générée automatiquement (ART-000001…). */
  reference: optional(
    z
      .string()
      .trim()
      .max(40, { error: "La référence ne doit pas dépasser 40 caractères." })
      .regex(/^[\p{L}\p{N}._\-/ ]+$/u, { error: "La référence contient des caractères non autorisés." }),
  ),
  barcode: optional(
    z
      .string()
      .trim()
      .regex(/^[0-9A-Za-z\-]{4,40}$/, { error: "Code-barres invalide (4 à 40 chiffres ou lettres)." }),
  ),
  name: requiredText("La désignation", 150),
  description: optional(z.string().trim().max(1000, { error: "La description ne doit pas dépasser 1 000 caractères." })),
  categoryId: optional(idSchema),
  unitId: optional(idSchema),
  purchasePrice: amountGnfSchema,
  salePrice: amountGnfSchema,
  alertThreshold: quantitySchema("Le seuil d'alerte"),
  /** false : article sans stock (frais, prestation vendue au comptoir…). */
  trackStock: z.boolean(),
};

export const createProductSchema = z.object({
  ...productFields,
  purchasePrice: amountGnfSchema.default(0),
  alertThreshold: quantitySchema("Le seuil d'alerte").optional(),
  trackStock: z.boolean().default(true),
  /** Stock de départ facultatif : crée le premier mouvement de stock. */
  initialStock: z
    .object({
      quantity: quantitySchema("La quantité initiale").refine((q) => q > 0, { error: "La quantité initiale doit être supérieure à 0." }),
      unitCost: amountGnfSchema,
    })
    .optional(),
});
export type CreateProductInput = z.input<typeof createProductSchema>;

export const updateProductSchema = z
  .object(productFields)
  .partial()
  .refine((d) => Object.keys(d).length > 0, { error: "Aucune modification envoyée." });
export type UpdateProductInput = z.input<typeof updateProductSchema>;

export const PRODUCT_STATUSES = ["active", "archived", "all"] as const;
export const STOCK_ALERTS = ["low", "out"] as const;

export const listProductsQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  categoryId: idSchema.optional(),
  status: z.enum(PRODUCT_STATUSES).default("active"),
  /** low = stock faible (au-dessus de 0 mais au seuil ou en dessous), out = rupture (0 ou moins). */
  stockAlert: z.enum(STOCK_ALERTS).optional(),
});

/** Marge d'un prix de vente par rapport au coût : montant et taux (en % du prix de vente). */
export function computeMargin(salePrice: number, cost: number): { amount: number; rate: number | null } {
  const amount = salePrice - cost;
  return { amount, rate: salePrice > 0 ? Math.round((amount / salePrice) * 1000) / 10 : null };
}
