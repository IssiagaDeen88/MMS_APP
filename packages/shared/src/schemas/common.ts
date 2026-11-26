import { z } from "zod";

/**
 * Schémas de validation communs, utilisés à l'identique par l'API
 * (contrôle des requêtes) et par le Web / mobile (contrôle des formulaires).
 */

/** Montant en GNF : entier positif ou nul (section 5 du cahier des charges). */
export const amountGnfSchema = z
  .number({ error: "Le montant doit être un nombre." })
  .int({ error: "Le montant doit être un nombre entier (pas de décimales en GNF)." })
  .nonnegative({ error: "Le montant ne peut pas être négatif." })
  .max(Number.MAX_SAFE_INTEGER, { error: "Montant trop élevé." });

/** Identifiant d'enregistrement (UUID). */
export const idSchema = z.uuid({ error: "Identifiant invalide." });

/** Pagination des listes (valeurs reçues en texte dans l'URL, d'où la conversion). */
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type Pagination = z.infer<typeof paginationSchema>;

/**
 * Numéro de téléphone guinéen : 9 chiffres, avec ou sans indicatif (+224 / 00224).
 * Exemples acceptés : "622 12 34 56", "+224 622123456", "00224622123456".
 * Valeur retournée normalisée : "+224622123456".
 */
export const phoneGnSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s.-]/g, "").replace(/^(\+224|00224)/, ""))
  .pipe(z.string().regex(/^\d{9}$/, { error: "Numéro de téléphone invalide (9 chiffres attendus)." }))
  .transform((digits) => `+224${digits}`);

/** Texte obligatoire, espaces retirés aux extrémités. */
export const requiredText = (label: string, max = 200) =>
  z
    .string()
    .trim()
    .min(1, { error: `${label} est obligatoire.` })
    .max(max, { error: `${label} ne doit pas dépasser ${max} caractères.` });

/**
 * Mot de passe choisi par un utilisateur : 10 caractères minimum,
 * au moins une lettre et un chiffre. Même règle pour l'API et les formulaires.
 */
export const passwordSchema = z
  .string()
  .min(10, { error: "Le mot de passe doit contenir au moins 10 caractères." })
  .max(128, { error: "Le mot de passe ne doit pas dépasser 128 caractères." })
  .regex(/\p{L}/u, { error: "Le mot de passe doit contenir au moins une lettre." })
  .regex(/\d/, { error: "Le mot de passe doit contenir au moins un chiffre." });
