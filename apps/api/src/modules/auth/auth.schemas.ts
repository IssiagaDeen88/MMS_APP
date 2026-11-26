import { passwordSchema } from "@micka/shared";
import { z } from "zod";

/** Type de client : le Web reçoit le jeton de session en cookie, le mobile dans la réponse. */
export const clientTypeSchema = z.enum(["web", "mobile"]).default("web");

export const loginSchema = z.object({
  /** E-mail ou identifiant. */
  login: z.string({ error: "L'e-mail ou l'identifiant est obligatoire." }).trim().toLowerCase().min(1, {
    error: "L'e-mail ou l'identifiant est obligatoire.",
  }),
  password: z.string({ error: "Le mot de passe est obligatoire." }).min(1, { error: "Le mot de passe est obligatoire." }),
  client: clientTypeSchema,
});

export const refreshSchema = z.object({
  /** Mobile uniquement : le Web utilise le cookie. */
  refreshToken: z.string().min(1).optional(),
  client: clientTypeSchema,
});

export const logoutSchema = z.object({
  refreshToken: z.string().min(1).optional(),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string({ error: "Le mot de passe actuel est obligatoire." }).min(1, {
      error: "Le mot de passe actuel est obligatoire.",
    }),
    newPassword: passwordSchema,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    error: "Le nouveau mot de passe doit être différent de l'actuel.",
    path: ["newPassword"],
  });
