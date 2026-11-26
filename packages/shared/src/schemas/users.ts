import { z } from "zod";
import { DATA_SCOPES, isPermissionCode, type PermissionCode } from "../permissions/catalog.js";
import { idSchema, paginationSchema, phoneGnSchema, requiredText } from "./common.js";

/**
 * Schémas du module Utilisateurs & rôles, utilisés à l'identique
 * par l'API (contrôle des requêtes) et par le Web (formulaires).
 */

/** Champ facultatif : une chaîne vide (formulaire) devient null. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? null : value), schema.nullable().optional());

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email({ error: "Adresse e-mail invalide." }));

/** Identifiant de connexion : court (ex. « admin », « jean.camara ») ou au format e-mail. */
export const usernameSchema = z
  .string({ error: "L'identifiant est obligatoire." })
  .trim()
  .toLowerCase()
  .refine((value) => /^[a-z0-9._-]{3,40}$/.test(value) || z.email().safeParse(value).success, {
    error:
      "L'identifiant doit être une adresse e-mail, ou 3 à 40 caractères : lettres sans accent, chiffres, point, tiret ou souligné.",
  });

export const dataScopeSchema = z.enum(DATA_SCOPES, { error: "Périmètre invalide (own, branch ou all)." });

export const permissionCodeSchema = z
  .string()
  .refine(isPermissionCode, { error: "Permission inconnue." })
  .transform((code) => code as PermissionCode);

/** Liste sans doublon (même code de permission ou même identifiant). */
function unique<T>(key: (item: T) => string, message: string) {
  return (items: T[], ctx: z.RefinementCtx) => {
    const seen = new Set<string>();
    for (const item of items) {
      const k = key(item);
      if (seen.has(k)) ctx.addIssue({ code: "custom", message: `${message} : ${k}` });
      seen.add(k);
    }
  };
}

// ---------------------------------------------------------------------------
// Utilisateurs
// ---------------------------------------------------------------------------

export const USER_STATUSES = ["ACTIVE", "DISABLED", "ARCHIVED"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

const roleIdsSchema = z
  .array(idSchema, { error: "La liste des rôles est invalide." })
  .min(1, { error: "Attribuez au moins un rôle." })
  .superRefine(unique((id: string) => id, "Rôle en double"));

export const createUserSchema = z.object({
  fullName: requiredText("Le nom complet", 120),
  username: usernameSchema,
  email: optional(emailSchema),
  phone: optional(phoneGnSchema),
  branchId: optional(idSchema),
  roleIds: roleIdsSchema,
});
export type CreateUserInput = z.input<typeof createUserSchema>;

export const updateUserSchema = z
  .object({
    fullName: requiredText("Le nom complet", 120),
    username: usernameSchema,
    email: optional(emailSchema),
    phone: optional(phoneGnSchema),
    branchId: optional(idSchema),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, { error: "Aucune modification envoyée." });
export type UpdateUserInput = z.input<typeof updateUserSchema>;

export const setUserRolesSchema = z.object({ roleIds: roleIdsSchema });

export const permissionOverrideSchema = z.object({
  code: permissionCodeSchema,
  /** true = accordée en plus des rôles ; false = retirée. */
  granted: z.boolean({ error: "Précisez si la permission est accordée ou retirée." }),
  scope: dataScopeSchema.nullable().optional(),
});

export const setUserOverridesSchema = z.object({
  overrides: z
    .array(permissionOverrideSchema)
    .max(200)
    .superRefine(unique((o: { code: string }) => o.code, "Permission en double")),
});
export type SetUserOverridesInput = z.input<typeof setUserOverridesSchema>;

export const listUsersQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(USER_STATUSES).optional(),
  roleId: idSchema.optional(),
  branchId: idSchema.optional(),
  /** Par défaut, les comptes archivés sont masqués. */
  includeArchived: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});

// ---------------------------------------------------------------------------
// Rôles
// ---------------------------------------------------------------------------

export const scopedPermissionSchema = z.object({
  code: permissionCodeSchema,
  scope: dataScopeSchema.default("all"),
});

const rolePermissionsSchema = z
  .array(scopedPermissionSchema)
  .max(200)
  .superRefine(unique((p: { code: string }) => p.code, "Permission en double"));

export const createRoleSchema = z.object({
  name: requiredText("Le nom du rôle", 80),
  description: optional(z.string().trim().max(300, { error: "La description ne doit pas dépasser 300 caractères." })),
  permissions: rolePermissionsSchema,
});
export type CreateRoleInput = z.input<typeof createRoleSchema>;

export const updateRoleSchema = z
  .object({
    name: requiredText("Le nom du rôle", 80),
    description: optional(z.string().trim().max(300, { error: "La description ne doit pas dépasser 300 caractères." })),
    isActive: z.boolean(),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, { error: "Aucune modification envoyée." });
export type UpdateRoleInput = z.input<typeof updateRoleSchema>;

export const setRolePermissionsSchema = z.object({ permissions: rolePermissionsSchema });
export type SetRolePermissionsInput = z.input<typeof setRolePermissionsSchema>;
