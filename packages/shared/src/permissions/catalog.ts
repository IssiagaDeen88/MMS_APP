/**
 * Catalogue des permissions (cahier des charges V1.3, sections 3.3 à 3.5).
 *
 * Chaque permission a un code "module.action" (ex. "sales.create").
 * L'administrateur regroupe ces permissions dans des rôles ; l'API vérifie
 * le code requis sur chaque route. Ajouter une permission = l'ajouter ici.
 */

/** Modules fonctionnels de l'application. */
export const MODULES = {
  dashboard: "Tableau de bord",
  sales: "Ventes",
  products: "Produits",
  stock: "Stock",
  suppliers: "Fournisseurs",
  purchases: "Achats",
  customers: "Clients",
  services: "Services multiservices",
  cash: "Caisses",
  finance: "Finances",
  reports: "Rapports",
  users: "Utilisateurs",
  roles: "Rôles et permissions",
  settings: "Paramètres",
  audit: "Journal d'audit",
} as const;

export type ModuleKey = keyof typeof MODULES;

interface PermissionDefinition {
  module: ModuleKey;
  label: string;
  /** Opération sensible : toujours tracée dans le journal d'audit. */
  sensitive?: boolean;
}

export const PERMISSIONS = {
  // Tableau de bord
  "dashboard.view": { module: "dashboard", label: "Consulter le tableau de bord" },

  // Ventes et panier
  "sales.view": { module: "sales", label: "Consulter les ventes" },
  "sales.create": { module: "sales", label: "Enregistrer une vente (panier)" },
  "sales.cancel": { module: "sales", label: "Annuler une vente ou faire un retour", sensitive: true },
  "sales.discount_override": { module: "sales", label: "Accorder une remise au-delà du plafond", sensitive: true },
  "sales.price_override": { module: "sales", label: "Modifier le prix de vente au panier", sensitive: true },
  "sales.credit": { module: "sales", label: "Vendre à crédit", sensitive: true },
  "sales.export": { module: "sales", label: "Exporter / imprimer les ventes" },

  // Produits
  "products.view": { module: "products", label: "Consulter les produits" },
  "products.create": { module: "products", label: "Créer un produit" },
  "products.update": { module: "products", label: "Modifier un produit" },
  "products.delete": { module: "products", label: "Archiver un produit", sensitive: true },
  "products.export": { module: "products", label: "Exporter les produits" },

  // Stock
  "stock.view": { module: "stock", label: "Consulter le stock et les mouvements" },
  "stock.create": { module: "stock", label: "Enregistrer des entrées / sorties de stock" },
  "stock.adjust": { module: "stock", label: "Corriger le stock", sensitive: true },
  "stock.inventory": { module: "stock", label: "Réaliser un inventaire" },
  "stock.validate": { module: "stock", label: "Valider un inventaire", sensitive: true },
  "stock.export": { module: "stock", label: "Exporter le stock" },

  // Fournisseurs
  "suppliers.view": { module: "suppliers", label: "Consulter les fournisseurs" },
  "suppliers.create": { module: "suppliers", label: "Créer un fournisseur" },
  "suppliers.update": { module: "suppliers", label: "Modifier un fournisseur" },
  "suppliers.delete": { module: "suppliers", label: "Archiver un fournisseur", sensitive: true },

  // Achats
  "purchases.view": { module: "purchases", label: "Consulter les achats" },
  "purchases.create": { module: "purchases", label: "Créer une commande fournisseur" },
  "purchases.receive": { module: "purchases", label: "Réceptionner une commande" },
  "purchases.validate": { module: "purchases", label: "Valider un achat", sensitive: true },
  "purchases.pay": { module: "purchases", label: "Régler un fournisseur", sensitive: true },
  "purchases.export": { module: "purchases", label: "Exporter les achats" },

  // Clients
  "customers.view": { module: "customers", label: "Consulter les clients" },
  "customers.create": { module: "customers", label: "Créer un client" },
  "customers.update": { module: "customers", label: "Modifier un client" },
  "customers.credit_limit": { module: "customers", label: "Modifier le plafond de crédit d'un client", sensitive: true },
  "customers.delete": { module: "customers", label: "Archiver un client", sensitive: true },
  "customers.export": { module: "customers", label: "Exporter les clients" },

  // Services multiservices
  "services.view": { module: "services", label: "Consulter les prestations" },
  "services.create": { module: "services", label: "Enregistrer une demande de prestation" },
  "services.update": { module: "services", label: "Mettre à jour une prestation (statut)" },
  "services.assign": { module: "services", label: "Attribuer une prestation à un employé" },
  "services.cancel": { module: "services", label: "Annuler une prestation", sensitive: true },
  "services.manage_catalog": { module: "services", label: "Gérer le catalogue et les tarifs des services" },

  // Caisses
  "cash.view": { module: "cash", label: "Consulter les caisses" },
  "cash.open_close": { module: "cash", label: "Ouvrir / clôturer une session de caisse" },
  "cash.collect": { module: "cash", label: "Enregistrer un encaissement" },
  "cash.validate": { module: "cash", label: "Valider une clôture de caisse avec écart", sensitive: true },

  // Finances
  "finance.view": { module: "finance", label: "Consulter les finances et soldes par mode de paiement" },
  "finance.expense_create": { module: "finance", label: "Enregistrer une dépense" },
  "finance.expense_validate": { module: "finance", label: "Valider une dépense", sensitive: true },
  "finance.transfer": { module: "finance", label: "Transférer entre modes de paiement", sensitive: true },
  "finance.export": { module: "finance", label: "Exporter les données financières", sensitive: true },

  // Rapports
  "reports.view": { module: "reports", label: "Consulter les rapports" },
  "reports.export": { module: "reports", label: "Exporter les rapports (PDF / Excel)", sensitive: true },

  // Utilisateurs
  "users.view": { module: "users", label: "Consulter les utilisateurs" },
  "users.create": { module: "users", label: "Créer un utilisateur", sensitive: true },
  "users.update": { module: "users", label: "Modifier un utilisateur", sensitive: true },
  "users.disable": { module: "users", label: "Activer / désactiver / archiver un utilisateur", sensitive: true },

  // Rôles et permissions
  "roles.view": { module: "roles", label: "Consulter les rôles et permissions" },
  "roles.manage": { module: "roles", label: "Créer / modifier les rôles et permissions", sensitive: true },

  // Paramètres
  "settings.view": { module: "settings", label: "Consulter les paramètres" },
  "settings.update": { module: "settings", label: "Modifier les paramètres de l'entreprise", sensitive: true },

  // Journal d'audit
  "audit.view": { module: "audit", label: "Consulter le journal d'audit" },
} as const satisfies Record<string, PermissionDefinition>;

export type PermissionCode = keyof typeof PERMISSIONS;

/** Liste de tous les codes de permission. */
export const PERMISSION_CODES = Object.keys(PERMISSIONS) as PermissionCode[];

/** Vrai si la chaîne est un code de permission connu. */
export function isPermissionCode(value: string): value is PermissionCode {
  return Object.hasOwn(PERMISSIONS, value);
}

/** Permissions d'un module (pour l'écran de configuration des rôles). */
export function permissionsOfModule(module: ModuleKey): PermissionCode[] {
  return PERMISSION_CODES.filter((code) => PERMISSIONS[code].module === module);
}

/**
 * Périmètre des données (section 3.4) :
 * - own    : uniquement ses propres opérations
 * - all    : toutes les données du module
 * - branch : les données de son agence (future gestion multi-agences)
 */
export const DATA_SCOPES = ["own", "branch", "all"] as const;
export type DataScope = (typeof DATA_SCOPES)[number];
