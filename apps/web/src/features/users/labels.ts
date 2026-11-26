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

/** Libellés des actions du journal d'audit (historique d'activité). */
const AUDIT_ACTIONS: Record<string, string> = {
  "system.install": "Installation du système",
  "auth.login": "Connexion",
  "auth.logout": "Déconnexion",
  "auth.login_failed": "Échec de connexion",
  "auth.locked": "Compte bloqué (trop de tentatives)",
  "auth.token_reuse": "Réutilisation suspecte d'une session",
  "auth.password_changed": "Mot de passe modifié",
  "user.create": "Utilisateur créé",
  "user.update": "Utilisateur modifié",
  "user.roles_changed": "Rôles modifiés",
  "user.permissions_changed": "Autorisations individuelles modifiées",
  "user.password_reset": "Mot de passe réinitialisé",
  "user.disabled": "Utilisateur désactivé",
  "user.enabled": "Utilisateur réactivé",
  "user.archived": "Utilisateur archivé",
  "role.create": "Rôle créé",
  "role.update": "Rôle modifié",
  "role.permissions_changed": "Permissions d'un rôle modifiées",
  "role.delete": "Rôle supprimé",
};

export function auditActionLabel(action: string): string {
  return AUDIT_ACTIONS[action] ?? action;
}
