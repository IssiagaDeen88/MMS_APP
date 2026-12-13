import {
  addCartItemSchema,
  assignServiceOrderSchema,
  auditQuerySchema,
  balanceEntriesQuerySchema,
  cancelSaleSchema,
  cancelServiceOrderSchema,
  cashRegisterSchema,
  cashRegisterUsersSchema,
  categorySchema,
  checkoutSchema,
  closeCashSessionSchema,
  countInventorySchema,
  createCustomerSchema,
  createExpenseSchema,
  createGoodsReceiptSchema,
  createInventorySchema,
  createProductSchema,
  createPurchaseOrderSchema,
  createQuoteSchema,
  createRoleSchema,
  createServiceOrderSchema,
  createServiceSchema,
  createSupplierInvoiceSchema,
  createSupplierSchema,
  createUserSchema,
  customerPaymentSchema,
  dashboardQuerySchema,
  discountApprovalSchema,
  expenseCategorySchema,
  financeReasonSchema,
  fundTransferSchema,
  globalSearchSchema,
  journalQuerySchema,
  listAbandonedCartsQuerySchema,
  listCashSessionsQuerySchema,
  listCustomersQuerySchema,
  listExpensesQuerySchema,
  listGoodsReceiptsQuerySchema,
  listMovementsQuerySchema,
  listProductsQuerySchema,
  listPurchaseOrdersQuerySchema,
  listQuotesQuerySchema,
  listSalesQuerySchema,
  listServiceOrdersQuerySchema,
  listServicesQuerySchema,
  listSupplierInvoicesQuerySchema,
  listSupplierPaymentsQuerySchema,
  listSupplierReturnsQuerySchema,
  listSuppliersQuerySchema,
  listTransfersQuerySchema,
  listUsersQuerySchema,
  moneyAdjustmentSchema,
  notificationListSchema,
  notificationHideSchema,
  notificationReadSchema,
  offlineSaleSchema,
  offlineServiceOrderSchema,
  openCashSessionSchema,
  paginationSchema,
  paymentMethodSchema,
  periodQuerySchema,
  posProductSearchSchema,
  purchaseReasonSchema,
  pushDeviceRemoveSchema,
  pushDeviceSchema,
  REPORT_KEYS,
  reorderSchema,
  saleReturnSchema,
  serviceCategorySchema,
  servicePaymentSchema,
  serviceStatusSchema,
  setRolePermissionsSchema,
  setUserOverridesSchema,
  setUserRolesSchema,
  stockAdjustSchema,
  stockEntrySchema,
  stockExitSchema,
  supplierPaymentSchema,
  supplierReturnSchema,
  unitSchema,
  updateBranchSchema,
  updateCartItemSchema,
  updateCartSchema,
  updateCashRegisterSchema,
  updateCategorySchema,
  updateCustomerSchema,
  updateExpenseCategorySchema,
  updatePaymentMethodSchema,
  updateProductSchema,
  updatePurchaseOrderSchema,
  updateRoleSchema,
  updateServiceCategorySchema,
  updateServiceOrderSchema,
  updateServiceSchema,
  updateSettingsSchema,
  updateNumberingSchema,
  updateSupplierSchema,
  updateUnitSchema,
  updateUserSchema,
  validateCashSessionSchema,
} from "@micka/shared";
import type { ZodType } from "zod";
import { changePasswordSchema, loginSchema, logoutSchema, refreshSchema } from "../modules/auth/auth.schemas.js";
import { restockSchema, searchSchema } from "../modules/purchases/purchases-lookup.service.js";

/**
 * Ce que reçoit et renvoie une route, pour la documentation (Swagger).
 * Les droits d'accès ne sont pas écrits ici : ils sont lus sur les routes elles-mêmes.
 */
export interface RouteDoc {
  /** Résumé en une ligne, en français. */
  summary: string;
  /** Précisions éventuelles (Markdown). */
  description?: string;
  /** Corps JSON (schéma Zod), ou fichier brut envoyé tel quel. */
  body?: ZodType | "csv" | "image" | "attachment";
  /** Paramètres de l'adresse (?cle=valeur). */
  query?: ZodType;
  /** Code de réponse en cas de succès (200 par défaut). */
  status?: 200 | 201 | 204;
  /** Réponse autre que du JSON. */
  produces?: "csv" | "image" | "attachment" | "report";
}

const CREATED = { status: 201 } as const;
const NO_CONTENT = { status: 204 } as const;
const CSV = { produces: "csv" } as const;
const IMPORT_NOTE =
  "Corps : le fichier CSV tel quel (séparateur `;` ou `,`, UTF-8). L'import est en tout ou rien : la moindre ligne invalide annule tout.";
const OFFLINE_NOTE =
  "Opération faite sans réseau sur le téléphone. Le champ `operationId` rend l'envoi sans risque de doublon : renvoyée, la même opération répond 200 avec `duplicate: true` au lieu d'être créée une seconde fois.";

/** Une entrée par route montée : un test vérifie qu'aucune n'est oubliée ni en trop. */
export const CATALOG: Record<string, RouteDoc> = {
  // Santé
  "GET /api/v1/health": { summary: "État de l'API et de la base de données" },

  // Connexion
  "POST /api/v1/auth/login": {
    summary: "Se connecter",
    description:
      "Renvoie le jeton d'accès (`accessToken`, à envoyer dans l'en-tête `Authorization: Bearer …`). Le jeton de session est renvoyé en cookie `HttpOnly` pour le Web, dans la réponse pour le mobile (`client: \"mobile\"`). Après plusieurs échecs, le compte est bloqué quelques minutes.",
    body: loginSchema,
  },
  "POST /api/v1/auth/refresh": {
    summary: "Renouveler le jeton d'accès",
    description: "Web : le cookie de session suffit. Mobile : envoyer `refreshToken`. Le jeton de session est remplacé à chaque appel.",
    body: refreshSchema,
  },
  "POST /api/v1/auth/logout": { summary: "Se déconnecter (fin de la session)", body: logoutSchema, ...NO_CONTENT },
  "GET /api/v1/auth/me": { summary: "Utilisateur connecté, ses droits et son entreprise" },
  "POST /api/v1/auth/change-password": { summary: "Changer son mot de passe", body: changePasswordSchema, ...NO_CONTENT },

  // Utilisateurs
  "GET /api/v1/users": { summary: "Liste des utilisateurs", query: listUsersQuerySchema },
  "POST /api/v1/users": {
    summary: "Créer un utilisateur",
    description: "Le mot de passe provisoire est renvoyé une seule fois ; l'utilisateur devra le changer à sa première connexion.",
    body: createUserSchema,
    ...CREATED,
  },
  "GET /api/v1/users/{id}": { summary: "Fiche d'un utilisateur" },
  "PATCH /api/v1/users/{id}": { summary: "Modifier un utilisateur", body: updateUserSchema },
  "PUT /api/v1/users/{id}/roles": { summary: "Rôles d'un utilisateur", body: setUserRolesSchema },
  "PUT /api/v1/users/{id}/permissions": {
    summary: "Droits accordés ou retirés en plus des rôles",
    body: setUserOverridesSchema,
  },
  "POST /api/v1/users/{id}/reset-password": { summary: "Nouveau mot de passe provisoire (renvoyé une seule fois)" },
  "POST /api/v1/users/{id}/disable": { summary: "Désactiver un utilisateur (ses sessions sont fermées)" },
  "POST /api/v1/users/{id}/enable": { summary: "Réactiver un utilisateur" },
  "POST /api/v1/users/{id}/archive": { summary: "Archiver un utilisateur" },
  "GET /api/v1/users/{id}/activity": { summary: "Historique des actions d'un utilisateur", query: paginationSchema },

  // Rôles
  "GET /api/v1/roles": { summary: "Liste des rôles" },
  "GET /api/v1/roles/templates": { summary: "Modèles de rôles proposés (caissier, gérant…)" },
  "POST /api/v1/roles": { summary: "Créer un rôle", body: createRoleSchema, ...CREATED },
  "GET /api/v1/roles/{id}": { summary: "Fiche d'un rôle et ses droits" },
  "PATCH /api/v1/roles/{id}": { summary: "Renommer ou décrire un rôle", body: updateRoleSchema },
  "PUT /api/v1/roles/{id}/permissions": { summary: "Droits d'un rôle", body: setRolePermissionsSchema },
  "DELETE /api/v1/roles/{id}": { summary: "Supprimer un rôle (s'il n'est plus attribué)", ...NO_CONTENT },

  // Agences
  "GET /api/v1/branches": { summary: "Agences de l'entreprise" },
  "PATCH /api/v1/branches/{id}": { summary: "Modifier une agence", body: updateBranchSchema },

  // Paramètres
  "GET /api/v1/settings/logo/{companyId}": {
    summary: "Logo de l'entreprise (public, pour les reçus et l'écran de connexion)",
    produces: "image",
  },
  "GET /api/v1/settings": { summary: "Paramètres de l'entreprise" },
  "PATCH /api/v1/settings": { summary: "Modifier les paramètres de l'entreprise", body: updateSettingsSchema },
  "PUT /api/v1/settings/logo": { summary: "Envoyer le logo (image PNG, JPEG ou WebP)", body: "image" },
  "DELETE /api/v1/settings/logo": { summary: "Retirer le logo" },
  "GET /api/v1/settings/numbering": { summary: "Numérotation des documents (factures, reçus…)" },
  "PUT /api/v1/settings/numbering": { summary: "Modifier la numérotation des documents", body: updateNumberingSchema },

  // Moyens de paiement
  "GET /api/v1/payment-methods": { summary: "Moyens de paiement (espèces, Orange Money, MTN MoMo…)" },
  "POST /api/v1/payment-methods": { summary: "Ajouter un moyen de paiement", body: paymentMethodSchema, ...CREATED },
  "PUT /api/v1/payment-methods/order": { summary: "Ordre d'affichage des moyens de paiement", body: reorderSchema },
  "PATCH /api/v1/payment-methods/{id}": { summary: "Modifier un moyen de paiement", body: updatePaymentMethodSchema },
  "DELETE /api/v1/payment-methods/{id}": { summary: "Supprimer un moyen de paiement jamais utilisé", ...NO_CONTENT },

  // Caisses (postes)
  "GET /api/v1/cash-registers": { summary: "Caisses de l'entreprise" },
  "GET /api/v1/cash-registers/assignable-users": { summary: "Utilisateurs pouvant être affectés à une caisse" },
  "PUT /api/v1/cash-registers/{id}/users": { summary: "Utilisateurs affectés à une caisse", body: cashRegisterUsersSchema },
  "POST /api/v1/cash-registers": { summary: "Créer une caisse", body: cashRegisterSchema, ...CREATED },
  "PATCH /api/v1/cash-registers/{id}": { summary: "Modifier une caisse", body: updateCashRegisterSchema },

  // Catégories et unités
  "GET /api/v1/categories": { summary: "Catégories de produits" },
  "POST /api/v1/categories": { summary: "Créer une catégorie", body: categorySchema, ...CREATED },
  "PATCH /api/v1/categories/{id}": { summary: "Modifier une catégorie", body: updateCategorySchema },
  "DELETE /api/v1/categories/{id}": { summary: "Supprimer une catégorie vide", ...NO_CONTENT },
  "GET /api/v1/units": { summary: "Unités de vente (pièce, kg, litre…)" },
  "POST /api/v1/units": { summary: "Créer une unité", body: unitSchema, ...CREATED },
  "POST /api/v1/units/common": { summary: "Ajouter les unités courantes manquantes" },
  "PATCH /api/v1/units/{id}": { summary: "Modifier une unité", body: updateUnitSchema },
  "DELETE /api/v1/units/{id}": { summary: "Supprimer une unité inutilisée", ...NO_CONTENT },

  // Produits
  "GET /api/v1/products/{id}/image": { summary: "Photo d'un produit (public)", produces: "image" },
  "GET /api/v1/products": { summary: "Liste des produits", query: listProductsQuerySchema },
  "GET /api/v1/products/export": { summary: "Exporter les produits (CSV)", query: listProductsQuerySchema, ...CSV },
  "GET /api/v1/products/import/template": { summary: "Modèle CSV pour l'import de produits", ...CSV },
  "POST /api/v1/products/import/preview": {
    summary: "Analyser un fichier d'import de produits (rien n'est enregistré)",
    description: IMPORT_NOTE,
    body: "csv",
  },
  "POST /api/v1/products/import": { summary: "Importer des produits", description: IMPORT_NOTE, body: "csv", ...CREATED },
  "POST /api/v1/products": { summary: "Créer un produit (stock initial facultatif)", body: createProductSchema, ...CREATED },
  "GET /api/v1/products/{id}": { summary: "Fiche d'un produit" },
  "PATCH /api/v1/products/{id}": { summary: "Modifier un produit", body: updateProductSchema },
  "POST /api/v1/products/{id}/archive": { summary: "Archiver un produit" },
  "POST /api/v1/products/{id}/restore": { summary: "Restaurer un produit archivé" },
  "PUT /api/v1/products/{id}/image": { summary: "Envoyer la photo d'un produit (PNG, JPEG ou WebP)", body: "image" },
  "DELETE /api/v1/products/{id}/image": { summary: "Retirer la photo d'un produit" },

  // Stock
  "POST /api/v1/stock/entries": { summary: "Entrée de stock", body: stockEntrySchema, ...CREATED },
  "POST /api/v1/stock/exits": { summary: "Sortie de stock (perte, casse, usage interne…)", body: stockExitSchema, ...CREATED },
  "POST /api/v1/stock/adjustments": { summary: "Correction du stock", body: stockAdjustSchema, ...CREATED },
  "GET /api/v1/stock/movements": { summary: "Mouvements de stock", query: listMovementsQuerySchema },
  "GET /api/v1/stock/movements/export": { summary: "Exporter les mouvements de stock (CSV)", query: listMovementsQuerySchema, ...CSV },
  "GET /api/v1/stock/summary": { summary: "Résumé du stock (valeur, ruptures, stock bas)" },
  "GET /api/v1/inventories": { summary: "Inventaires", query: paginationSchema },
  "POST /api/v1/inventories": { summary: "Commencer un inventaire", body: createInventorySchema, ...CREATED },
  "GET /api/v1/inventories/{id}": { summary: "Fiche d'un inventaire et ses lignes" },
  "PUT /api/v1/inventories/{id}/lines": { summary: "Saisir les quantités comptées", body: countInventorySchema },
  "POST /api/v1/inventories/{id}/validate": { summary: "Valider un inventaire (le stock est corrigé)" },
  "POST /api/v1/inventories/{id}/cancel": { summary: "Annuler un inventaire" },

  // Clients
  "GET /api/v1/customers": { summary: "Liste des clients", query: listCustomersQuerySchema },
  "GET /api/v1/customers/export": { summary: "Exporter les clients (CSV)", query: listCustomersQuerySchema, ...CSV },
  "GET /api/v1/customers/import/template": { summary: "Modèle CSV pour l'import de clients", ...CSV },
  "POST /api/v1/customers/import/preview": {
    summary: "Analyser un fichier d'import de clients (rien n'est enregistré)",
    description: IMPORT_NOTE,
    body: "csv",
  },
  "POST /api/v1/customers/import": { summary: "Importer des clients", description: IMPORT_NOTE, body: "csv", ...CREATED },
  "POST /api/v1/customers": { summary: "Créer un client", body: createCustomerSchema, ...CREATED },
  "GET /api/v1/customers/{id}": { summary: "Fiche d'un client et son solde" },
  "GET /api/v1/customers/{id}/balance-entries": {
    summary: "Relevé du compte d'un client (ventes à crédit, règlements)",
    query: balanceEntriesQuerySchema,
  },
  "PATCH /api/v1/customers/{id}": { summary: "Modifier un client", body: updateCustomerSchema },
  "POST /api/v1/customers/{id}/payments": {
    summary: "Règlement d'un client (réduit sa dette)",
    body: customerPaymentSchema,
    ...CREATED,
  },
  "POST /api/v1/customers/{id}/archive": { summary: "Archiver un client" },
  "POST /api/v1/customers/{id}/restore": { summary: "Restaurer un client archivé" },

  // Fournisseurs
  "GET /api/v1/suppliers": { summary: "Liste des fournisseurs", query: listSuppliersQuerySchema },
  "GET /api/v1/suppliers/export": { summary: "Exporter les fournisseurs (CSV)", query: listSuppliersQuerySchema, ...CSV },
  "GET /api/v1/suppliers/import/template": { summary: "Modèle CSV pour l'import de fournisseurs", ...CSV },
  "POST /api/v1/suppliers/import/preview": {
    summary: "Analyser un fichier d'import de fournisseurs (rien n'est enregistré)",
    description: IMPORT_NOTE,
    body: "csv",
  },
  "POST /api/v1/suppliers/import": { summary: "Importer des fournisseurs", description: IMPORT_NOTE, body: "csv", ...CREATED },
  "POST /api/v1/suppliers": { summary: "Créer un fournisseur", body: createSupplierSchema, ...CREATED },
  "GET /api/v1/suppliers/{id}": { summary: "Fiche d'un fournisseur et ce que l'entreprise lui doit" },
  "GET /api/v1/suppliers/{id}/balance-entries": {
    summary: "Relevé du compte d'un fournisseur (factures, paiements)",
    query: balanceEntriesQuerySchema,
  },
  "PATCH /api/v1/suppliers/{id}": { summary: "Modifier un fournisseur", body: updateSupplierSchema },
  "POST /api/v1/suppliers/{id}/archive": { summary: "Archiver un fournisseur" },
  "POST /api/v1/suppliers/{id}/restore": { summary: "Restaurer un fournisseur archivé" },

  // Sessions de caisse
  "GET /api/v1/cash/registers": { summary: "Caisses que l'utilisateur peut ouvrir" },
  "GET /api/v1/cash/sessions/current": {
    summary: "Session de caisse ouverte de l'utilisateur",
    description: "Indique aussi une session fermée automatiquement en fin de journée, à compter.",
  },
  "GET /api/v1/cash/sessions": { summary: "Historique des sessions de caisse", query: listCashSessionsQuerySchema },
  "POST /api/v1/cash/sessions": { summary: "Ouvrir la caisse (fond de caisse)", body: openCashSessionSchema, ...CREATED },
  "GET /api/v1/cash/sessions/{id}": { summary: "Détail d'une session de caisse (encaissements par moyen de paiement)" },
  "POST /api/v1/cash/sessions/{id}/close": { summary: "Fermer la caisse (montants comptés)", body: closeCashSessionSchema },
  "POST /api/v1/cash/sessions/{id}/count": {
    summary: "Compter une session fermée automatiquement",
    body: closeCashSessionSchema,
  },
  "POST /api/v1/cash/sessions/{id}/validate": {
    summary: "Valider la clôture d'une session (écarts justifiés)",
    body: validateCashSessionSchema,
  },

  // Paniers (caisse)
  "GET /api/v1/carts": { summary: "Paniers en cours et en attente de l'utilisateur" },
  "GET /api/v1/carts/current": { summary: "Panier actif (créé s'il n'existe pas)" },
  "POST /api/v1/carts": { summary: "Nouveau panier (le panier en cours passe en attente)", ...CREATED },
  "GET /api/v1/carts/{id}": { summary: "Détail d'un panier" },
  "PATCH /api/v1/carts/{id}": { summary: "Client, nom, remise globale, mise en attente ou reprise du panier", body: updateCartSchema },
  "POST /api/v1/carts/{id}/abandon": { summary: "Abandonner un panier" },
  "POST /api/v1/carts/{id}/items": { summary: "Ajouter un produit ou une prestation au panier", body: addCartItemSchema },
  "DELETE /api/v1/carts/{id}/items": { summary: "Vider le panier" },
  "PATCH /api/v1/carts/{id}/items/{itemId}": { summary: "Quantité, prix ou remise d'une ligne", body: updateCartItemSchema },
  "DELETE /api/v1/carts/{id}/items/{itemId}": { summary: "Retirer une ligne du panier" },
  "POST /api/v1/carts/{id}/discount-approval": {
    summary: "Accord d'un responsable pour une remise au-delà du plafond",
    body: discountApprovalSchema,
  },
  "POST /api/v1/carts/{id}/quote": { summary: "Transformer le panier en devis (le panier est vidé)", body: createQuoteSchema, ...CREATED },
  "POST /api/v1/carts/{id}/checkout": {
    summary: "Encaisser le panier (vente comptant, mixte ou à crédit)",
    description:
      "`expectedTotal` doit être égal au total calculé par le serveur : sinon la vente est refusée (`CART_CHANGED`), pour éviter d'encaisser un montant que le caissier n'a pas vu.",
    body: checkoutSchema,
    ...CREATED,
  },
  "GET /api/v1/pos/products": { summary: "Recherche de produits à la caisse (nom, code-barres)", query: posProductSearchSchema },

  // Ventes
  "GET /api/v1/sales": { summary: "Liste des ventes", query: listSalesQuerySchema },
  "GET /api/v1/sales/export": { summary: "Exporter les ventes (CSV)", query: listSalesQuerySchema, ...CSV },
  "GET /api/v1/sales/abandoned-carts": { summary: "Paniers abandonnés (contrôle)", query: listAbandonedCartsQuerySchema },
  "GET /api/v1/sales/returns/{id}": { summary: "Détail d'un avoir (retour d'articles)" },
  "GET /api/v1/sales/{id}": { summary: "Détail d'une vente" },
  "POST /api/v1/sales/{id}/cancel": {
    summary: "Annuler toute une vente (tant que sa session de caisse est ouverte)",
    body: cancelSaleSchema,
  },
  "POST /api/v1/sales/{id}/returns": { summary: "Retour d'articles (avoir, remboursement éventuel)", body: saleReturnSchema, ...CREATED },

  // Devis
  "GET /api/v1/quotes": { summary: "Liste des devis", query: listQuotesQuerySchema },
  "GET /api/v1/quotes/{id}": { summary: "Détail d'un devis" },
  "POST /api/v1/quotes/{id}/convert": { summary: "Recharger un devis dans un nouveau panier, aux prix du devis" },
  "POST /api/v1/quotes/{id}/refuse": { summary: "Marquer un devis comme refusé" },

  // Reçus
  "GET /api/v1/receipts/{id}": { summary: "Reçu d'un règlement, prêt à imprimer" },

  // Tableau de bord et rapports
  "GET /api/v1/dashboard": { summary: "Tableau de bord (indicateurs selon les droits)", query: dashboardQuerySchema },
  "GET /api/v1/dashboard/mine": { summary: "Mon activité : mes ventes et prestations (jour, mois, année)" },
  "GET /api/v1/reports/{key}": {
    summary: "Rapport : aperçu JSON ou fichier PDF / Excel",
    description: `Clés : ${REPORT_KEYS.map((key) => `\`${key}\``).join(", ")}.\n\nParamètre \`format\` : \`json\` (aperçu), \`pdf\` ou \`xlsx\` (fichier, droit « Exporter les rapports » en plus). Les autres paramètres (période \`from\` / \`to\`, filtres) dépendent du rapport.`,
    produces: "report",
  },

  // Finances
  "GET /api/v1/finance/treasury": { summary: "Trésorerie : solde de chaque moyen de paiement", query: periodQuerySchema },
  "GET /api/v1/finance/journal": { summary: "Journal des entrées et sorties d'argent", query: journalQuerySchema },
  "GET /api/v1/finance/journal/export": { summary: "Exporter le journal (CSV)", query: journalQuerySchema, ...CSV },
  "POST /api/v1/finance/adjustments": {
    summary: "Ajustement de solde (solde d'ouverture, correction)",
    body: moneyAdjustmentSchema,
    ...CREATED,
  },
  "GET /api/v1/finance/payment-methods": { summary: "Moyens de paiement actifs (pour les dépenses et virements)" },
  "GET /api/v1/finance/transfers": { summary: "Virements entre moyens de paiement", query: listTransfersQuerySchema },
  "POST /api/v1/finance/transfers": {
    summary: "Virement interne (ex. : caisse vers Orange Money)",
    body: fundTransferSchema,
    ...CREATED,
  },
  "POST /api/v1/finance/transfers/{id}/cancel": { summary: "Annuler un virement", body: financeReasonSchema },
  "GET /api/v1/finance/expense-categories": { summary: "Catégories de dépenses" },
  "POST /api/v1/finance/expense-categories": { summary: "Créer une catégorie de dépenses", body: expenseCategorySchema, ...CREATED },
  "PATCH /api/v1/finance/expense-categories/{id}": {
    summary: "Modifier une catégorie de dépenses",
    body: updateExpenseCategorySchema,
  },
  "GET /api/v1/finance/expenses": { summary: "Liste des dépenses", query: listExpensesQuerySchema },
  "GET /api/v1/finance/expenses/export": { summary: "Exporter les dépenses (CSV)", query: listExpensesQuerySchema, ...CSV },
  "GET /api/v1/finance/expenses/{id}": { summary: "Détail d'une dépense" },
  "POST /api/v1/finance/expenses": {
    summary: "Saisir une dépense",
    description: "Au-delà du seuil fixé dans les paramètres, la dépense attend la validation d'un responsable avant d'être payée.",
    body: createExpenseSchema,
    ...CREATED,
  },
  "POST /api/v1/finance/expenses/{id}/approve": { summary: "Valider une dépense en attente (elle est payée)" },
  "POST /api/v1/finance/expenses/{id}/reject": { summary: "Refuser une dépense en attente", body: financeReasonSchema },
  "POST /api/v1/finance/expenses/{id}/cancel": { summary: "Annuler une dépense", body: financeReasonSchema },
  "PUT /api/v1/finance/expenses/{id}/attachment": {
    summary: "Joindre un justificatif (image ou PDF)",
    body: "attachment",
  },
  "GET /api/v1/finance/expenses/{id}/attachment": { summary: "Télécharger le justificatif d'une dépense", produces: "attachment" },

  // Journal d'audit
  "GET /api/v1/audit": { summary: "Journal d'audit (qui a fait quoi, quand)", query: auditQuerySchema },
  "GET /api/v1/audit/filters": { summary: "Valeurs proposées pour filtrer le journal d'audit" },
  "GET /api/v1/audit/export": { summary: "Exporter le journal d'audit (CSV)", query: auditQuerySchema, ...CSV },

  // Notifications
  "GET /api/v1/notifications": { summary: "Mes notifications", query: notificationListSchema },
  "GET /api/v1/notifications/unread-count": { summary: "Nombre de notifications non lues" },
  "POST /api/v1/notifications/read": { summary: "Marquer des notifications comme lues", body: notificationReadSchema },
  "POST /api/v1/notifications/hide": { summary: "Masquer des notifications (sans liste : toutes celles déjà lues)", body: notificationHideSchema },
  "POST /api/v1/notifications/devices": {
    summary: "Enregistrer le téléphone pour les notifications push",
    body: pushDeviceSchema,
    ...NO_CONTENT,
  },
  "POST /api/v1/notifications/devices/remove": {
    summary: "Ne plus envoyer de notifications push à ce téléphone",
    body: pushDeviceRemoveSchema,
    ...NO_CONTENT,
  },

  // Hors connexion (mobile)
  "POST /api/v1/offline/sales": {
    summary: "Envoyer une vente faite hors connexion",
    description: OFFLINE_NOTE,
    body: offlineSaleSchema,
    ...CREATED,
  },
  "POST /api/v1/offline/service-orders": {
    summary: "Envoyer une prestation enregistrée hors connexion",
    description: OFFLINE_NOTE,
    body: offlineServiceOrderSchema,
    ...CREATED,
  },
  "GET /api/v1/offline/catalog": { summary: "Copie locale du téléphone (produits, clients, prestations… selon les droits)" },

  // Recherche
  "GET /api/v1/search": { summary: "Recherche globale (produits, clients, ventes… selon les droits)", query: globalSearchSchema },

  // Prestations
  "GET /api/v1/service-categories": { summary: "Catégories de prestations" },
  "POST /api/v1/service-categories": { summary: "Créer une catégorie de prestations", body: serviceCategorySchema, ...CREATED },
  "PATCH /api/v1/service-categories/{id}": {
    summary: "Modifier une catégorie de prestations",
    body: updateServiceCategorySchema,
  },
  "GET /api/v1/services": { summary: "Catalogue des prestations", query: listServicesQuerySchema },
  "GET /api/v1/services/{id}": { summary: "Fiche d'une prestation du catalogue" },
  "POST /api/v1/services": { summary: "Ajouter une prestation au catalogue", body: createServiceSchema, ...CREATED },
  "PATCH /api/v1/services/{id}": { summary: "Modifier une prestation du catalogue", body: updateServiceSchema },
  "GET /api/v1/service-orders": { summary: "Demandes de prestation (suivi)", query: listServiceOrdersQuerySchema },
  "GET /api/v1/service-orders/assignees": { summary: "Employés à qui attribuer une prestation" },
  "GET /api/v1/service-orders/{id}": { summary: "Fiche de suivi d'une prestation" },
  "POST /api/v1/service-orders": { summary: "Enregistrer une demande de prestation", body: createServiceOrderSchema, ...CREATED },
  "PATCH /api/v1/service-orders/{id}": { summary: "Modifier une demande de prestation", body: updateServiceOrderSchema },
  "POST /api/v1/service-orders/{id}/assign": { summary: "Attribuer une prestation à un employé", body: assignServiceOrderSchema },
  "POST /api/v1/service-orders/{id}/status": {
    summary: "Faire avancer une prestation (en cours, terminée, livrée…)",
    body: serviceStatusSchema,
  },
  "POST /api/v1/service-orders/{id}/payments": { summary: "Paiement d'une prestation", body: servicePaymentSchema, ...CREATED },
  "POST /api/v1/service-orders/{id}/cancel": { summary: "Annuler une prestation", body: cancelServiceOrderSchema },

  // Achats : recherches
  "GET /api/v1/purchases/lookup/products": { summary: "Recherche de produits pour une commande", query: searchSchema },
  "GET /api/v1/purchases/lookup/restock": { summary: "Produits à recommander (stock bas)", query: restockSchema },
  "GET /api/v1/purchases/lookup/suppliers": { summary: "Recherche de fournisseurs", query: searchSchema },
  "GET /api/v1/purchases/lookup/payment-methods": { summary: "Moyens de paiement pour payer un fournisseur" },

  // Commandes fournisseurs
  "GET /api/v1/purchase-orders": { summary: "Commandes fournisseurs", query: listPurchaseOrdersQuerySchema },
  "GET /api/v1/purchase-orders/export": {
    summary: "Exporter les commandes fournisseurs (CSV)",
    query: listPurchaseOrdersQuerySchema,
    ...CSV,
  },
  "GET /api/v1/purchase-orders/{id}": { summary: "Détail d'une commande fournisseur" },
  "POST /api/v1/purchase-orders": { summary: "Créer une commande (brouillon)", body: createPurchaseOrderSchema, ...CREATED },
  "PATCH /api/v1/purchase-orders/{id}": { summary: "Modifier une commande en brouillon", body: updatePurchaseOrderSchema },
  "POST /api/v1/purchase-orders/{id}/order": { summary: "Passer la commande au fournisseur" },
  "POST /api/v1/purchase-orders/{id}/cancel": { summary: "Annuler une commande", body: purchaseReasonSchema },
  "POST /api/v1/purchase-orders/{id}/close": {
    summary: "Clore une commande partiellement reçue (le reste ne viendra pas)",
    body: purchaseReasonSchema,
  },

  // Réceptions
  "GET /api/v1/goods-receipts": { summary: "Réceptions de marchandise", query: listGoodsReceiptsQuerySchema },
  "GET /api/v1/goods-receipts/export": { summary: "Exporter les réceptions (CSV)", query: listGoodsReceiptsQuerySchema, ...CSV },
  "GET /api/v1/goods-receipts/{id}": { summary: "Détail d'une réception" },
  "POST /api/v1/goods-receipts": { summary: "Réceptionner une commande (le stock augmente)", body: createGoodsReceiptSchema, ...CREATED },
  "POST /api/v1/goods-receipts/{id}/returns": { summary: "Retour au fournisseur", body: supplierReturnSchema, ...CREATED },
  "GET /api/v1/supplier-returns": { summary: "Retours aux fournisseurs", query: listSupplierReturnsQuerySchema },

  // Factures et paiements fournisseurs
  "GET /api/v1/supplier-invoices": { summary: "Factures fournisseurs", query: listSupplierInvoicesQuerySchema },
  "GET /api/v1/supplier-invoices/export": {
    summary: "Exporter les factures fournisseurs (CSV)",
    query: listSupplierInvoicesQuerySchema,
    ...CSV,
  },
  "GET /api/v1/supplier-invoices/{id}": { summary: "Détail d'une facture fournisseur" },
  "POST /api/v1/supplier-invoices": { summary: "Enregistrer une facture fournisseur", body: createSupplierInvoiceSchema, ...CREATED },
  "POST /api/v1/supplier-invoices/{id}/cancel": { summary: "Annuler une facture fournisseur", body: purchaseReasonSchema },
  "GET /api/v1/supplier-payments": { summary: "Paiements aux fournisseurs", query: listSupplierPaymentsQuerySchema },
  "GET /api/v1/supplier-payments/{id}": { summary: "Détail d'un paiement fournisseur" },
  "POST /api/v1/supplier-payments": { summary: "Payer un fournisseur", body: supplierPaymentSchema, ...CREATED },
  "POST /api/v1/supplier-payments/{id}/cancel": { summary: "Annuler un paiement fournisseur", body: purchaseReasonSchema },
};
