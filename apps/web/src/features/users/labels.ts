import type { DataScope, UserStatus } from "@micka/shared";

export const SCOPE_LABELS: Record<DataScope, string> = {
  own: "Ses données",
  branch: "Son agence",
  all: "Tout",
};

export const SCOPE_HINTS: Record<DataScope, string> = {
  own: "Uniquement ses propres opérations",
  branch: "Les opérations de son agence",
  all: "Toutes les opérations du module",
};

export const STATUS_LABELS: Record<UserStatus, string> = {
  ACTIVE: "Actif",
  DISABLED: "Désactivé",
  ARCHIVED: "Archivé",
};

/** Libellés des actions du journal d'audit : source unique dans le paquet partagé. */
export { auditActionLabel } from "@micka/shared";
