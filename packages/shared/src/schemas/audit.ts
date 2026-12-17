import { z } from "zod";
import { idSchema, paginationSchema } from "./common.js";

/**
 * Journal d'audit (sections 3.6 et 8.1) : chaque opération sensible est enregistrée une fois,
 * jamais modifiée ni supprimée. Libellés et regroupements communs à l'API (export) et au Web.
 */

/** Libellé français de chaque action enregistrée. */
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "system.install": "Installation du système",
  "system.reset": "Réinitialisation des données",
  // Connexions
  "auth.login": "Connexion",
  "auth.logout": "Déconnexion",
  "auth.login_failed": "Échec de connexion",
  "auth.locked": "Compte bloqué (trop de tentatives)",
  "auth.token_reuse": "Réutilisation suspecte d'une session",
  "auth.password_changed": "Mot de passe modifié",
  // Utilisateurs et rôles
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
  // Paramètres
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
  "cash_register.users": "Employés d'une caisse modifiés",
  // Produits et stock
  "category.create": "Catégorie créée",
  "category.update": "Catégorie modifiée",
  "category.delete": "Catégorie supprimée",
  "unit.create": "Unité créée",
  "unit.create_common": "Unités courantes ajoutées",
  "unit.update": "Unité modifiée",
  "unit.delete": "Unité supprimée",
  "product.create": "Produit créé",
  "product.update": "Produit modifié",
  "product.archive": "Produit archivé",
  "product.restore": "Produit restauré",
  "product.import": "Import de produits",
  "product.image_updated": "Image d'un produit modifiée",
  "product.image_removed": "Image d'un produit retirée",
  "stock.entry": "Entrée de stock",
  "stock.exit": "Sortie de stock",
  "stock.adjust": "Correction de stock",
  "inventory.create": "Inventaire ouvert",
  "inventory.validate": "Inventaire validé",
  "inventory.cancel": "Inventaire annulé",
  // Clients et fournisseurs
  "customer.create": "Client créé",
  "customer.update": "Client modifié",
  "customer.credit_limit": "Plafond de crédit modifié",
  "customer.archive": "Client archivé",
  "customer.restore": "Client restauré",
  "customer.import": "Import de clients",
  "customer.payment": "Règlement d'un client encaissé",
  "supplier.create": "Fournisseur créé",
  "supplier.update": "Fournisseur modifié",
  "supplier.archive": "Fournisseur archivé",
  "supplier.restore": "Fournisseur restauré",
  "supplier.import": "Import de fournisseurs",
  // Ventes
  "sale.create": "Vente enregistrée",
  "sale.cart_abandon": "Panier abandonné",
  "sale.discount_approval": "Remise autorisée par un responsable",
  "sale.discount_refused": "Autorisation de remise refusée",
  "sale.cancel": "Vente annulée",
  "sale.return": "Retour d'articles (avoir)",
  "quote.create": "Devis enregistré",
  "quote.convert": "Devis chargé en caisse",
  "quote.refuse": "Devis refusé",
  // Caisse
  "cash.open": "Caisse ouverte",
  "cash.close": "Caisse clôturée",
  "cash.auto_close": "Caisse clôturée automatiquement (23 h 55)",
  "cash.count": "Caisse comptée par un responsable",
  "cash.validate": "Écart de caisse validé",
  // Achats
  "purchase_order.create": "Commande fournisseur créée",
  "purchase_order.update": "Commande fournisseur modifiée",
  "purchase_order.order": "Commande passée au fournisseur",
  "purchase_order.close": "Commande clôturée (reliquat abandonné)",
  "purchase_order.cancel": "Commande fournisseur annulée",
  "goods_receipt.create": "Marchandises réceptionnées",
  "supplier_return.create": "Retour au fournisseur",
  "supplier_invoice.create": "Facture fournisseur enregistrée",
  "supplier_invoice.cancel": "Facture fournisseur annulée",
  "supplier.payment": "Règlement d'un fournisseur",
  "supplier.payment_cancel": "Règlement fournisseur annulé",
  // Prestations
  "service_category.create": "Catégorie de services créée",
  "service_category.update": "Catégorie de services modifiée",
  "service.create": "Service créé",
  "service.update": "Service modifié",
  "service_order.create": "Prestation enregistrée",
  "service_order.update": "Prestation modifiée",
  "service_order.assign": "Prestation attribuée",
  "service_order.status": "Statut d'une prestation changé",
  "service_order.payment": "Paiement d'une prestation",
  "service_order.cancel": "Prestation annulée",
  // Finances
  "expense_category.create": "Catégorie de dépenses créée",
  "expense_category.update": "Catégorie de dépenses modifiée",
  "expense.create": "Dépense enregistrée",
  "expense.approve": "Dépense validée",
  "expense.reject": "Dépense rejetée",
  "expense.cancel": "Dépense annulée",
  "expense.attachment": "Justificatif d'une dépense ajouté",
  "treasury.opening_balance": "Solde de départ d'un mode de paiement",
  "treasury.adjustment": "Correction d'un solde",
  "treasury.transfer": "Transfert entre modes de paiement",
  "treasury.transfer_cancel": "Transfert annulé",
  // Rapports
  "report.export": "Rapport téléchargé (PDF / Excel)",
  "audit.export": "Journal d'audit exporté",
};

export const auditActionLabel = (action: string) => AUDIT_ACTION_LABELS[action] ?? action;

/** Regroupement des actions par module (filtre du journal) : préfixes des codes d'action. */
export const AUDIT_MODULES = {
  connexions: { label: "Connexions et sécurité", prefixes: ["auth.", "system."] },
  utilisateurs: { label: "Utilisateurs et rôles", prefixes: ["user.", "role."] },
  parametres: { label: "Paramètres", prefixes: ["settings.", "payment_method.", "branch.", "cash_register."] },
  produits: { label: "Produits et stock", prefixes: ["category.", "unit.", "product.", "stock.", "inventory."] },
  clients: { label: "Clients", prefixes: ["customer."] },
  ventes: { label: "Ventes et devis", prefixes: ["sale.", "quote."] },
  caisse: { label: "Caisse", prefixes: ["cash."] },
  achats: { label: "Achats et fournisseurs", prefixes: ["supplier", "purchase_order.", "goods_receipt."] },
  prestations: { label: "Prestations", prefixes: ["service"] },
  finances: { label: "Finances", prefixes: ["expense", "treasury."] },
  rapports: { label: "Rapports et exports", prefixes: ["report.", "audit."] },
} as const satisfies Record<string, { label: string; prefixes: readonly string[] }>;
export type AuditModule = keyof typeof AUDIT_MODULES;
export const AUDIT_MODULE_KEYS = Object.keys(AUDIT_MODULES) as [AuditModule, ...AuditModule[]];

/** Nature de l'élément concerné (entityType enregistré). */
export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  Company: "Entreprise",
  Session: "Session",
  User: "Utilisateur",
  Role: "Rôle",
  Branch: "Agence",
  PaymentMethod: "Mode de paiement",
  CashRegister: "Caisse",
  CashSession: "Session de caisse",
  Category: "Catégorie",
  Unit: "Unité",
  Product: "Produit",
  Inventory: "Inventaire",
  Customer: "Client",
  Supplier: "Fournisseur",
  Sale: "Vente",
  Cart: "Panier",
  Quote: "Devis",
  PurchaseOrder: "Commande",
  GoodsReceipt: "Réception",
  SupplierReturn: "Retour fournisseur",
  SupplierInvoice: "Facture fournisseur",
  SupplierPayment: "Règlement fournisseur",
  ServiceCategory: "Catégorie de services",
  Service: "Service",
  ServiceOrder: "Prestation",
  ExpenseCategory: "Catégorie de dépenses",
  Expense: "Dépense",
  FundTransfer: "Transfert",
  report: "Rapport",
  audit: "Journal d'audit",
};

export const auditQuerySchema = paginationSchema.extend({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date invalide (AAAA-MM-JJ)." }).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date invalide (AAAA-MM-JJ)." }).optional(),
  userId: idSchema.optional(),
  module: z.enum(AUDIT_MODULE_KEYS, { error: "Module inconnu." }).optional(),
  action: z.string().trim().max(60).optional(),
  /** Recherche dans le détail : n° de document, nom, motif… */
  q: z.string().trim().max(100).optional(),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export interface AuditEntryItem {
  id: string;
  createdAt: string;
  action: string;
  actionLabel: string;
  module: AuditModule | null;
  entityType: string;
  entityLabel: string;
  /** Repère lisible tiré du détail : n° de document, nom… */
  subject: string | null;
  user: { id: string; fullName: string } | null;
  ipAddress: string | null;
  userAgent: string | null;
  before: unknown;
  after: unknown;
}
