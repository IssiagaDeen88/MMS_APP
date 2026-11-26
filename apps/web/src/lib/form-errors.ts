import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { ApiError } from "./api-client";

/**
 * Place les erreurs renvoyées par l'API sous les champs concernés
 * (validation : details[].champ ; doublons : details[].champ).
 * Renvoie le message général s'il reste une erreur non rattachée à un champ.
 */
export function applyApiErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): string | null {
  if (!(error instanceof ApiError)) return "Une erreur inattendue est survenue.";
  const details = Array.isArray(error.details) ? (error.details as { champ?: string; message?: string }[]) : [];
  let placed = false;
  for (const detail of details) {
    const field = fields.find((f) => f === detail.champ);
    if (field && detail.message) {
      setError(field, { message: detail.message });
      placed = true;
    }
  }
  return placed ? null : error.message;
}
