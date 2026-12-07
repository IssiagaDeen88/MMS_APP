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
  "GET /api/health": { summary: "État de l'API et de la base de données" },

  // Connexion
  "POST /api/auth/login": {
    summary: "Se connecter",
    description:
      "Renvoie le jeton d'accès (`accessToken`, à envoyer dans l'en-tête `Authorization: Bearer …`). Le jeton de session est renvoyé en cookie `HttpOnly` pour le Web, dans la réponse pour le mobile (`client: \"mobile\"`). Après plusieurs échecs, le compte est bloqué quelques minutes.",
    body: loginSchema,
  },
  "POST /api/auth/refresh": {
    summary: "Renouveler le jeton d'accès",
    description: "Web : le cookie de session suffit. Mobile : envoyer `refreshToken`. Le jeton de session est remplacé à chaque appel.",
    body: refreshSchema,
  },
  "POST /api/auth/logout": { summary: "Se déconnecter (fin de la session)", body: logoutSchema, ...NO_CONTENT },
  "GET /api/auth/me": { summary: "Utilisateur connecté, ses droits et son entreprise" },
  "POST /api/auth/change-password": { summary: "Changer son mot de passe", body: changePasswordSchema, ...NO_CONTENT },

  // Utilisateurs
  "GET /api/users": { summary: "Liste des utilisateurs", query: listUsersQuerySchema },
  "POST /api/users": {
    summary: "Créer un utilisateur",
    description: "Le mot de passe provisoire est renvoyé une seule fois ; l'utilisateur devra le changer à sa première connexion.",
    body: createUserSchema,
    ...CREATED,
  },
  "GET /api/users/{id}": { summary: "Fiche d'un utilisateur" },
  "PATCH /api/users/{id}": { summary: "Modifier un utilisateur", body: updateUserSchema },
  "PUT /api/users/{id}/roles": { summary: "Rôles d'un utilisateur", body: setUserRolesSchema },
  "PUT /api/users/{id}/permissions": {
    summary: "Droits accordés ou retirés en plus des rôles",
    body: setUserOverridesSchema,
  },
  "POST /api/users/{id}/reset-password": { summary: "Nouveau mot de passe provisoire (renvoyé une seule fois)" },
  "POST /api/users/{id}/disable": { summary: "Désactiver un utilisateur (ses sessions sont fermées)" },
  "POST /api/users/{id}/enable": { summary: "Réactiver un utilisateur" },
  "POST /api/users/{id}/archive": { summary: "Archiver un utilisateur" },
  "GET /api/users/{id}/activity": { summary: "Historique des actions d'un utilisateur", query: paginationSchema },

  // Rôles
  "GET /api/roles": { summary: "Liste des rôles" },
  "GET /api/roles/templates": { summary: "Modèles de rôles proposés (caissier, gérant…)" },
  "POST /api/roles": { summary: "Créer un rôle", body: createRoleSchema, ...CREATED },
  "GET /api/roles/{id}": { summary: "Fiche d'un rôle et ses droits" },
  "PATCH /api/roles/{id}": { summary: "Renommer ou décrire un rôle", body: updateRoleSchema },
  "PUT /api/roles/{id}/permissions": { summary: "Droits d'un rôle", body: setRolePermissionsSchema },
  "DELETE /api/roles/{id}": { summary: "Supprimer un rôle (s'il n'est plus attribué)", ...NO_CONTENT },

  // Agences
  "GET /api/branches": { summary: "Agences de l'entreprise" },
  "PATCH /api/branches/{id}": { summary: "Modifier une agence", body: updateBranchSchema },

  // Paramètres
  "GET /api/settings/logo/{companyId}": {
    summary: "Logo de l'entreprise (public, pour les reçus et l'écran de connexion)",
    produces: "image",
  },
  "GET /api/settings": { summary: "Paramètres de l'entreprise" },
  "PATCH /api/settings": { summary: "Modifier les paramètres de l'entreprise", body: updateSettingsSchema },
  "PUT /api/settings/logo": { summary: "Envoyer le logo (image PNG, JPEG ou WebP)", body: "image" },
  "DELETE /api/settings/logo": { summary: "Retirer le logo" },
  "GET /api/settings/numbering": { summary: "Numérotation des documents (factures, reçus…)" },
  "PUT /api/settings/numbering": { summary: "Modifier la numérotation des documents", body: updateNumberingSchema },

  // Moyens de paiement
  "GET /api/payment-methods": { summary: "Moyens de paiement (espèces, Orange Money, MTN MoMo…)" },
  "POST /api/payment-methods": { summary: "Ajouter un moyen de paiement", body: paymentMethodSchema, ...CREATED },
  "PUT /api/payment-methods/order": { summary: "Ordre d'affichage des moyens de paiement", body: reorderSchema },
  "PATCH /api/payment-methods/{id}": { summary: "Modifier un moyen de paiement", body: updatePaymentMethodSchema },
  "DELETE /api/payment-methods/{id}": { summary: "Supprimer un moyen de paiement jamais utilisé", ...NO_CONTENT },

  // Caisses (postes)
  "GET /api/cash-registers": { summary: "Caisses de l'entreprise" },
  "GET /api/cash-registers/assignable-users": { summary: "Utilisateurs pouvant être affectés à une caisse" },
  "PUT /api/cash-registers/{id}/users": { summary: "Utilisateurs affectés à une caisse", body: cashRegisterUsersSchema },
  "POST /api/cash-registers": { summary: "Créer une caisse", body: cashRegisterSchema, ...CREATED },
  "PATCH /api/cash-registers/{id}": { summary: "Modifier une caisse", body: updateCashRegisterSchema },

  // Catégories et unités
  "GET /api/categories": { summary: "Catégories de produits" },
  "POST /api/categories": { summary: "Créer une catégorie", body: categorySchema, ...CREATED },
  "PATCH /api/categories/{id}": { summary: "Modifier une catégorie", body: updateCategorySchema },
  "DELETE /api/categories/{id}": { summary: "Supprimer une catégorie vide", ...NO_CONTENT },
  "GET /api/units": { summary: "Unités de vente (pièce, kg, litre…)" },
  "POST /api/units": { summary: "Créer une unité", body: unitSchema, ...CREATED },
  "POST /api/units/common": { summary: "Ajouter les unités courantes manquantes" },
  "PATCH /api/units/{id}": { summary: "Modifier une unité", body: updateUnitSchema },
  "DELETE /api/units/{id}": { summary: "Supprimer une unité inutilisée", ...NO_CONTENT },

  // Produits
  "GET /api/products/{id}/image": { summary: "Photo d'un produit (public)", produces: "image" },
  "GET /api/products": { summary: "Liste des produits", query: listProductsQuerySchema },
  "GET /api/products/export": { summary: "Exporter les produits (CSV)", query: listProductsQuerySchema, ...CSV },
  "GET /api/products/import/template": { summary: "Modèle CSV pour l'import de produits", ...CSV },
  "POST /api/products/import/preview": {
    summary: "Analyser un fichier d'import de produits (rien n'est enregistré)",
    description: IMPORT_NOTE,
    body: "csv",
  },
  "POST /api/products/import": { summary: "Importer des produits", description: IMPORT_NOTE, body: "csv", ...CREATED },
  "POST /api/products": { summary: "Créer un produit (stock initial facultatif)", body: createProductSchema, ...CREATED },
  "GET /api/products/{id}": { summary: "Fiche d'un produit" },
  "PATCH /api/products/{id}": { summary: "Modifier un produit", body: updateProductSchema },
  "POST /api/products/{id}/archive": { summary: "Archiver un produit" },
  "POST /api/products/{id}/restore": { summary: "Restaurer un produit archivé" },
  "PUT /api/products/{id}/image": { summary: "Envoyer la photo d'un produit (PNG, JPEG ou WebP)", body: "image" },
  "DELETE /api/products/{id}/image": { summary: "Retirer la photo d'un produit" },

  // Stock
  "POST /api/stock/entries": { summary: "Entrée de stock", body: stockEntrySchema, ...CREATED },
  "POST /api/stock/exits": { summary: "Sortie de stock (perte, casse, usage interne…)", body: stockExitSchema, ...CREATED },
  "POST /api/stock/adjustments": { summary: "Correction du stock", body: stockAdjustSchema, ...CREATED },
  "GET /api/stock/movements": { summary: "Mouvements de stock", query: listMovementsQuerySchema },
  "GET /api/stock/movements/export": { summary: "Exporter les mouvements de stock (CSV)", query: listMovementsQuerySchema, ...CSV },
  "GET /api/stock/summary": { summary: "Résumé du stock (valeur, ruptures, stock bas)" },
  "GET /api/inventories": { summary: "Inventaires", query: paginationSchema },
  "POST /api/inventories": { summary: "Commencer un inventaire", body: createInventorySchema, ...CREATED },
  "GET /api/inventories/{id}": { summary: "Fiche d'un inventaire et ses lignes" },
  "PUT /api/inventories/{id}/lines": { summary: "Saisir les quantités comptées", body: countInventorySchema },
  "POST /api/inventories/{id}/validate": { summary: "Valider un inventaire (le stock est corrigé)" },
  "POST /api/inventories/{id}/cancel": { summary: "Annuler un inventaire" },

  // Clients
  "GET /api/customers": { summary: "Liste des clients", query: listCustomersQuerySchema },
  "GET /api/customers/export": { summary: "Exporter les clients (CSV)", query: listCustomersQuerySchema, ...CSV },
  "GET /api/customers/import/template": { summary: "Modèle CSV pour l'import de clients", ...CSV },
  "POST /api/customers/import/preview": {
    summary: "Analyser un fichier d'import de clients (rien n'est enregistré)",
    description: IMPORT_NOTE,
    body: "csv",
  },
  "POST /api/customers/import": { summary: "Importer des clients", description: IMPORT_NOTE, body: "csv", ...CREATED },
  "POST /api/customers": { summary: "Créer un client", body: createCustomerSchema, ...CREATED },
  "GET /api/customers/{id}": { summary: "Fiche d'un client et son solde" },
  "GET /api/customers/{id}/balance-entries": {
    summary: "Relevé du compte d'un client (ventes à crédit, règlements)",
    query: balanceEntriesQuerySchema,
  },
  "PATCH /api/customers/{id}": { summary: "Modifier un client", body: updateCustomerSchema },
  "POST /api/customers/{id}/payments": {
    summary: "Règlement d'un client (réduit sa dette)",
    body: customerPaymentSchema,
    ...CREATED,
  },
  "POST /api/customers/{id}/archive": { summary: "Archiver un client" },
  "POST /api/customers/{id}/restore": { summary: "Restaurer un client archivé" },

  // Fournisseurs
  "GET /api/suppliers": { summary: "Liste des fournisseurs", query: listSuppliersQuerySchema },
  "GET /api/suppliers/export": { summary: "Exporter les fournisseurs (CSV)", query: listSuppliersQuerySchema, ...CSV },
  "GET /api/suppliers/import/template": { summary: "Modèle CSV pour l'import de fournisseurs", ...CSV },
  "POST /api/suppliers/import/preview": {
    summary: "Analyser un fichier d'import de fournisseurs (rien n'est enregistré)",
    description: IMPORT_NOTE,
    body: "csv",
  },
  "POST /api/suppliers/import": { summary: "Importer des fournisseurs", description: IMPORT_NOTE, body: "csv", ...CREATED },
  "POST /api/suppliers": { summary: "Créer un fournisseur", body: createSupplierSchema, ...CREATED },
  "GET /api/suppliers/{id}": { summary: "Fiche d'un fournisseur et ce que l'entreprise lui doit" },
  "GET /api/suppliers/{id}/balance-entries": {
    summary: "Relevé du compte d'un fournisseur (factures, paiements)",
    query: balanceEntriesQuerySchema,
  },
  "PATCH /api/suppliers/{id}": { summary: "Modifier un fournisseur", body: updateSupplierSchema },
  "POST /api/suppliers/{id}/archive": { summary: "Archiver un fournisseur" },
  "POST /api/suppliers/{id}/restore": { summary: "Restaurer un fournisseur archivé" },

  // Sessions de caisse
  "GET /api/cash/registers": { summary: "Caisses que l'utilisateur peut ouvrir" },
  "GET /api/cash/sessions/current": {
    summary: "Session de caisse ouverte de l'utilisateur",
    description: "Indique aussi une session fermée automatiquement en fin de journée, à compter.",
  },
  "GET /api/cash/sessions": { summary: "Historique des sessions de caisse", query: listCashSessionsQuerySchema },
  "POST /api/cash/sessions": { summary: "Ouvrir la caisse (fond de caisse)", body: openCashSessionSchema, ...CREATED },
  "GET /api/cash/sessions/{id}": { summary: "Détail d'une session de caisse (encaissements par moyen de paiement)" },
  "POST /api/cash/sessions/{id}/close": { summary: "Fermer la caisse (montants comptés)", body: closeCashSessionSchema },
  "POST /api/cash/sessions/{id}/count": {
    summary: "Compter une session fermée automatiquement",
    body: closeCashSessionSchema,
  },
  "POST /api/cash/sessions/{id}/validate": {
    summary: "Valider la clôture d'une session (écarts justifiés)",
    body: validateCashSessionSchema,
  },

  // Paniers (caisse)
  "GET /api/carts": { summary: "Paniers en cours et en attente de l'utilisateur" },
  "GET /api/carts/current": { summary: "Panier actif (créé s'il n'existe pas)" },
  "POST /api/carts": { summary: "Nouveau panier (le panier en cours passe en attente)", ...CREATED },
  "GET /api/carts/{id}": { summary: "Détail d'un panier" },
  "PATCH /api/carts/{id}": { summary: "Client, nom, remise globale, mise en attente ou reprise du panier", body: updateCartSchema },
  "POST /api/carts/{id}/abandon": { summary: "Abandonner un panier" },
  "POST /api/carts/{id}/items": { summary: "Ajouter un produit ou une prestation au panier", body: addCartItemSchema },
  "DELETE /api/carts/{id}/items": { summary: "Vider le panier" },
  "PATCH /api/carts/{id}/items/{itemId}": { summary: "Quantité, prix ou remise d'une ligne", body: updateCartItemSchema },
  "DELETE /api/carts/{id}/items/{itemId}": { summary: "Retirer une ligne du panier" },
  "POST /api/carts/{id}/discount-approval": {
    summary: "Accord d'un responsable pour une remise au-delà du plafond",
    body: discountApprovalSchema,
  },
  "POST /api/carts/{id}/quote": { summary: "Transformer le panier en devis (le panier est vidé)", body: createQuoteSchema, ...CREATED },
  "POST /api/carts/{id}/checkout": {
    summary: "Encaisser le panier (vente comptant, mixte ou à crédit)",
    description:
      "`expectedTotal` doit être égal au total calculé par le serveur : sinon la vente est refusée (`CART_CHANGED`), pour éviter d'encaisser un montant que le caissier n'a pas vu.",
    body: checkoutSchema,
    ...CREATED,
  },
  "GET /api/pos/products": { summary: "Recherche de produits à la caisse (nom, code-barres)", query: posProductSearchSchema },

  // Ventes
  "GET /api/sales": { summary: "Liste des ventes", query: listSalesQuerySchema },
  "GET /api/sales/export": { summary: "Exporter les ventes (CSV)", query: listSalesQuerySchema, ...CSV },
  "GET /api/sales/abandoned-carts": { summary: "Paniers abandonnés (contrôle)", query: listAbandonedCartsQuerySchema },
  "GET /api/sales/returns/{id}": { summary: "Détail d'un avoir (retour d'articles)" },
  "GET /api/sales/{id}": { summary: "Détail d'une vente" },
  "POST /api/sales/{id}/cancel": {
    summary: "Annuler toute une vente (tant que sa session de caisse est ouverte)",
    body: cancelSaleSchema,
  },
  "POST /api/sales/{id}/returns": { summary: "Retour d'articles (avoir, remboursement éventuel)", body: saleReturnSchema, ...CREATED },

  // Devis
  "GET /api/quotes": { summary: "Liste des devis", query: listQuotesQuerySchema },
  "GET /api/quotes/{id}": { summary: "Détail d'un devis" },
  "POST /api/quotes/{id}/convert": { summary: "Recharger un devis dans un nouveau panier, aux prix du devis" },
  "POST /api/quotes/{id}/refuse": { summary: "Marquer un devis comme refusé" },

  // Reçus
  "GET /api/receipts/{id}": { summary: "Reçu d'un règlement, prêt à imprimer" },

  // Tableau de bord et rapports
  "GET /api/dashboard": { summary: "Tableau de bord (indicateurs selon les droits)", query: dashboardQuerySchema },
  "GET /api/dashboard/mine": { summary: "Mon activité : mes ventes et prestations (jour, mois, année)" },
  "GET /api/reports/{key}": {
    summary: "Rapport : aperçu JSON ou fichier PDF / Excel",
    description: `Clés : ${REPORT_KEYS.map((key) => `\`${key}\``).join(", ")}.\n\nParamètre \`format\` : \`json\` (aperçu), \`pdf\` ou \`xlsx\` (fichier, droit « Exporter les rapports » en plus). Les autres paramètres (période \`from\` / \`to\`, filtres) dépendent du rapport.`,
    produces: "report",
  },

  // Finances
  "GET /api/finance/treasury": { summary: "Trésorerie : solde de chaque moyen de paiement", query: periodQuerySchema },
  "GET /api/finance/journal": { summary: "Journal des entrées et sorties d'argent", query: journalQuerySchema },
  "GET /api/finance/journal/export": { summary: "Exporter le journal (CSV)", query: journalQuerySchema, ...CSV },
  "POST /api/finance/adjustments": {
    summary: "Ajustement de solde (solde d'ouverture, correction)",
    body: moneyAdjustmentSchema,
    ...CREATED,
  },
  "GET /api/finance/payment-methods": { summary: "Moyens de paiement actifs (pour les dépenses et virements)" },
  "GET /api/finance/transfers": { summary: "Virements entre moyens de paiement", query: listTransfersQuerySchema },
  "POST /api/finance/transfers": {
    summary: "Virement interne (ex. : caisse vers Orange Money)",
    body: fundTransferSchema,
    ...CREATED,
  },
  "POST /api/finance/transfers/{id}/cancel": { summary: "Annuler un virement", body: financeReasonSchema },
  "GET /api/finance/expense-categories": { summary: "Catégories de dépenses" },
  "POST /api/finance/expense-categories": { summary: "Créer une catégorie de dépenses", body: expenseCategorySchema, ...CREATED },
  "PATCH /api/finance/expense-categories/{id}": {
    summary: "Modifier une catégorie de dépenses",
    body: updateExpenseCategorySchema,
  },
  "GET /api/finance/expenses": { summary: "Liste des dépenses", query: listExpensesQuerySchema },
  "GET /api/finance/expenses/export": { summary: "Exporter les dépenses (CSV)", query: listExpensesQuerySchema, ...CSV },
  "GET /api/finance/expenses/{id}": { summary: "Détail d'une dépense" },
  "POST /api/finance/expenses": {
    summary: "Saisir une dépense",
    description: "Au-delà du seuil fixé dans les paramètres, la dépense attend la validation d'un responsable avant d'être payée.",
    body: createExpenseSchema,
    ...CREATED,
  },
  "POST /api/finance/expenses/{id}/approve": { summary: "Valider une dépense en attente (elle est payée)" },
  "POST /api/finance/expenses/{id}/reject": { summary: "Refuser une dépense en attente", body: financeReasonSchema },
  "POST /api/finance/expenses/{id}/cancel": { summary: "Annuler une dépense", body: financeReasonSchema },
  "PUT /api/finance/expenses/{id}/attachment": {
    summary: "Joindre un justificatif (image ou PDF)",
    body: "attachment",
  },
  "GET /api/finance/expenses/{id}/attachment": { summary: "Télécharger le justificatif d'une dépense", produces: "attachment" },

  // Journal d'audit
  "GET /api/audit": { summary: "Journal d'audit (qui a fait quoi, quand)", query: auditQuerySchema },
  "GET /api/audit/filters": { summary: "Valeurs proposées pour filtrer le journal d'audit" },
  "GET /api/audit/export": { summary: "Exporter le journal d'audit (CSV)", query: auditQuerySchema, ...CSV },

  // Notifications
  "GET /api/notifications": { summary: "Mes notifications", query: notificationListSchema },
  "GET /api/notifications/unread-count": { summary: "Nombre de notifications non lues" },
  "POST /api/notifications/read": { summary: "Marquer des notifications comme lues", body: notificationReadSchema },
  "POST /api/notifications/devices": {
    summary: "Enregistrer le téléphone pour les notifications push",
    body: pushDeviceSchema,
    ...NO_CONTENT,
  },
  "POST /api/notifications/devices/remove": {
    summary: "Ne plus envoyer de notifications push à ce téléphone",
    body: pushDeviceRemoveSchema,
    ...NO_CONTENT,
  },

  // Hors connexion (mobile)
  "POST /api/offline/sales": {
    summary: "Envoyer une vente faite hors connexion",
    description: OFFLINE_NOTE,
    body: offlineSaleSchema,
    ...CREATED,
  },
  "POST /api/offline/service-orders": {
    summary: "Envoyer une prestation enregistrée hors connexion",
    description: OFFLINE_NOTE,
    body: offlineServiceOrderSchema,
    ...CREATED,
  },
  "GET /api/offline/catalog": { summary: "Copie locale du téléphone (produits, clients, prestations… selon les droits)" },

  // Recherche
  "GET /api/search": { summary: "Recherche globale (produits, clients, ventes… selon les droits)", query: globalSearchSchema },

  // Prestations
  "GET /api/service-categories": { summary: "Catégories de prestations" },
  "POST /api/service-categories": { summary: "Créer une catégorie de prestations", body: serviceCategorySchema, ...CREATED },
  "PATCH /api/service-categories/{id}": {
    summary: "Modifier une catégorie de prestations",
    body: updateServiceCategorySchema,
  },
  "GET /api/services": { summary: "Catalogue des prestations", query: listServicesQuerySchema },
  "GET /api/services/{id}": { summary: "Fiche d'une prestation du catalogue" },
  "POST /api/services": { summary: "Ajouter une prestation au catalogue", body: createServiceSchema, ...CREATED },
  "PATCH /api/services/{id}": { summary: "Modifier une prestation du catalogue", body: updateServiceSchema },
  "GET /api/service-orders": { summary: "Demandes de prestation (suivi)", query: listServiceOrdersQuerySchema },
  "GET /api/service-orders/assignees": { summary: "Employés à qui attribuer une prestation" },
  "GET /api/service-orders/{id}": { summary: "Fiche de suivi d'une prestation" },
  "POST /api/service-orders": { summary: "Enregistrer une demande de prestation", body: createServiceOrderSchema, ...CREATED },
  "PATCH /api/service-orders/{id}": { summary: "Modifier une demande de prestation", body: updateServiceOrderSchema },
  "POST /api/service-orders/{id}/assign": { summary: "Attribuer une prestation à un employé", body: assignServiceOrderSchema },
  "POST /api/service-orders/{id}/status": {
    summary: "Faire avancer une prestation (en cours, terminée, livrée…)",
    body: serviceStatusSchema,
  },
  "POST /api/service-orders/{id}/payments": { summary: "Paiement d'une prestation", body: servicePaymentSchema, ...CREATED },
  "POST /api/service-orders/{id}/cancel": { summary: "Annuler une prestation", body: cancelServiceOrderSchema },

  // Achats : recherches
  "GET /api/purchases/lookup/products": { summary: "Recherche de produits pour une commande", query: searchSchema },
  "GET /api/purchases/lookup/restock": { summary: "Produits à recommander (stock bas)", query: restockSchema },
  "GET /api/purchases/lookup/suppliers": { summary: "Recherche de fournisseurs", query: searchSchema },
  "GET /api/purchases/lookup/payment-methods": { summary: "Moyens de paiement pour payer un fournisseur" },

  // Commandes fournisseurs
  "GET /api/purchase-orders": { summary: "Commandes fournisseurs", query: listPurchaseOrdersQuerySchema },
  "GET /api/purchase-orders/export": {
    summary: "Exporter les commandes fournisseurs (CSV)",
    query: listPurchaseOrdersQuerySchema,
    ...CSV,
  },
  "GET /api/purchase-orders/{id}": { summary: "Détail d'une commande fournisseur" },
  "POST /api/purchase-orders": { summary: "Créer une commande (brouillon)", body: createPurchaseOrderSchema, ...CREATED },
  "PATCH /api/purchase-orders/{id}": { summary: "Modifier une commande en brouillon", body: updatePurchaseOrderSchema },
  "POST /api/purchase-orders/{id}/order": { summary: "Passer la commande au fournisseur" },
  "POST /api/purchase-orders/{id}/cancel": { summary: "Annuler une commande", body: purchaseReasonSchema },
  "POST /api/purchase-orders/{id}/close": {
    summary: "Clore une commande partiellement reçue (le reste ne viendra pas)",
    body: purchaseReasonSchema,
  },

  // Réceptions
  "GET /api/goods-receipts": { summary: "Réceptions de marchandise", query: listGoodsReceiptsQuerySchema },
  "GET /api/goods-receipts/export": { summary: "Exporter les réceptions (CSV)", query: listGoodsReceiptsQuerySchema, ...CSV },
  "GET /api/goods-receipts/{id}": { summary: "Détail d'une réception" },
  "POST /api/goods-receipts": { summary: "Réceptionner une commande (le stock augmente)", body: createGoodsReceiptSchema, ...CREATED },
  "POST /api/goods-receipts/{id}/returns": { summary: "Retour au fournisseur", body: supplierReturnSchema, ...CREATED },
  "GET /api/supplier-returns": { summary: "Retours aux fournisseurs", query: listSupplierReturnsQuerySchema },

  // Factures et paiements fournisseurs
  "GET /api/supplier-invoices": { summary: "Factures fournisseurs", query: listSupplierInvoicesQuerySchema },
  "GET /api/supplier-invoices/export": {
    summary: "Exporter les factures fournisseurs (CSV)",
    query: listSupplierInvoicesQuerySchema,
    ...CSV,
  },
  "GET /api/supplier-invoices/{id}": { summary: "Détail d'une facture fournisseur" },
  "POST /api/supplier-invoices": { summary: "Enregistrer une facture fournisseur", body: createSupplierInvoiceSchema, ...CREATED },
  "POST /api/supplier-invoices/{id}/cancel": { summary: "Annuler une facture fournisseur", body: purchaseReasonSchema },
  "GET /api/supplier-payments": { summary: "Paiements aux fournisseurs", query: listSupplierPaymentsQuerySchema },
  "GET /api/supplier-payments/{id}": { summary: "Détail d'un paiement fournisseur" },
  "POST /api/supplier-payments": { summary: "Payer un fournisseur", body: supplierPaymentSchema, ...CREATED },
  "POST /api/supplier-payments/{id}/cancel": { summary: "Annuler un paiement fournisseur", body: purchaseReasonSchema },
};
