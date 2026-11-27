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
  "settings.update": "Paramètres de l'entreprise modifiés",
  "settings.logo_updated": "Logo modifié",
  "settings.logo_removed": "Logo retiré",
  "settings.numbering_updated": "Numérotation modifiée",
  "payment_method.create": "Mode de paiement ajouté",
  "payment_method.update": "Mode de paiement modifié",
  "payment_method.reorder": "Ordre des modes de paiement modifié",
  "payment_method.delete": "Mode de paiement supprimé",
  "branch.update": "Agence modifiée",
  "cash_register.create": "Caisse créée",
  "cash_register.update": "Caisse modifiée",
  "category.create": "Catégorie créée",
  "category.update": "Catégorie modifiée",
  "category.delete": "Catégorie supprimée",
  "unit.create": "Unité créée",
  "unit.create_common": "Unités courantes ajoutées",
  "unit.update": "Unité modifiée",
  "unit.delete": "Unité supprimée",
  "product.create": "Produit créé",
  "product.import": "Import de produits",
  "customer.create": "Client créé",
  "customer.update": "Client modifié",
  "customer.credit_limit": "Plafond de crédit modifié",
  "customer.archive": "Client archivé",
  "customer.restore": "Client restauré",
  "customer.import": "Import de clients",
  "supplier.create": "Fournisseur créé",
  "supplier.update": "Fournisseur modifié",
  "supplier.archive": "Fournisseur archivé",
  "supplier.restore": "Fournisseur restauré",
  "supplier.import": "Import de fournisseurs",
  "product.update": "Produit modifié",
  "product.archive": "Produit archivé",
  "product.restore": "Produit restauré",
  "product.image_updated": "Image d'un produit modifiée",
  "product.image_removed": "Image d'un produit retirée",
  "stock.entry": "Entrée de stock",
  "stock.exit": "Sortie de stock",
  "stock.adjust": "Correction de stock",
  "inventory.create": "Inventaire ouvert",
  "inventory.validate": "Inventaire validé",
  "inventory.cancel": "Inventaire annulé",
};

export function auditActionLabel(action: string): string {
  return AUDIT_ACTIONS[action] ?? action;
}
