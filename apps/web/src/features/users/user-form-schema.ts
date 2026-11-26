import { emailSchema, phoneGnSchema, requiredText, usernameSchema } from "@micka/shared";
import { z } from "zod";

/** Validation du formulaire utilisateur : mêmes règles que l'API (@micka/shared), champs vides acceptés. */
export const userFormSchema = z.object({
  fullName: requiredText("Le nom complet", 120),
  username: usernameSchema,
  email: z.union([z.literal(""), emailSchema]),
  phone: z.union([z.literal(""), phoneGnSchema]),
  branchId: z.string(),
});

export const USER_FORM_FIELDS = ["fullName", "username", "email", "phone", "branchId"] as const;
