import { z } from "zod";
import { STOCK_MOVEMENT_TYPES } from "./stock.js";

/**
 * Rapports (section 4.9), communs à l'API et au Web.
 * Un rapport est un tableau (colonnes, lignes, totaux) précédé de chiffres clés : l'API le calcule une fois,
 * puis l'envoie tel quel pour l'aperçu (JSON) ou le met en page en PDF (A4) ou en Excel (.xlsx).
 */

export const REPORT_GROUPS = { ventes: "Ventes", achats: "Achats", stock: "Stock", prestations: "Prestations", finances: "Finances", tiers: "Créances, dettes et employés" } as const;
export type ReportGroup = keyof typeof REPORT_GROUPS;

export const REPORTS = {
  "ventes-periode": {
    group: "ventes",
    title: "Ventes par période",
    description: "Chiffre d'affaires, remises, retours et marge, jour par jour, semaine par semaine ou mois par mois.",
    file: "ventes-par-periode",
  },
  "ventes-produits": {
    group: "ventes",
    title: "Ventes par produit",
    description: "Quantités vendues, chiffre d'affaires et marge de chaque produit et prestation vendus en caisse.",
    file: "ventes-par-produit",
  },
  "ventes-paiements": {
    group: "ventes",
    title: "Encaissements par mode de paiement",
    description: "Argent reçu sur chaque mode (espèces, mobile money, virement…) : ventes, règlements de créances, prestations, remboursements.",
    file: "encaissements-par-mode",
  },
  "ventes-journal": {
    group: "ventes",
    title: "Journal des ventes",
    description: "Liste des factures de la période : client, vendeur, montant, encaissé, reste dû et modes de paiement.",
    file: "journal-des-ventes",
  },
  "achats-fournisseurs": {
    group: "achats",
    title: "Achats par fournisseur",
    description: "Pour chaque fournisseur : commandé, reçu, retourné, facturé et réglé sur la période, et ce que nous lui devons aujourd'hui.",
    file: "achats-par-fournisseur",
  },
  "achats-receptions": {
    group: "achats",
    title: "Journal des réceptions",
    description: "Marchandises reçues sur la période : bon de réception, fournisseur, commande, valeur, retours et facture.",
    file: "journal-des-receptions",
  },
  "stock-alertes": {
    group: "stock",
    title: "Produits en rupture et à réapprovisionner",
    description: "Produits épuisés ou sous leur seuil d'alerte, avec le dernier fournisseur et le coût estimé pour revenir au seuil.",
    file: "rupture-stock",
  },
  "stock-valorisation": {
    group: "stock",
    title: "État du stock (valorisation)",
    description: "Quantité, coût moyen et valeur de chaque produit, avec la valeur totale du stock au coût et au prix de vente.",
    file: "etat-stock",
  },
  "stock-mouvements": {
    group: "stock",
    title: "Mouvements de stock",
    description: "Entrées et sorties sur une période : réceptions, ventes, retours, inventaires, corrections.",
    file: "mouvements-stock",
  },
  "stock-inventaires": {
    group: "stock",
    title: "Inventaires",
    description: "Inventaires validés sur la période : produits comptés, écarts en quantité et en valeur (manquants et surplus).",
    file: "inventaires",
  },
  "prestations-journal": {
    group: "prestations",
    title: "Prestations par période",
    description: "Prestations enregistrées sur la période : client, service, employé, statut, montant, versé et reste dû.",
    file: "prestations-par-periode",
  },
  "prestations-services": {
    group: "prestations",
    title: "Prestations par service",
    description: "Nombre de prestations, livraisons et chiffre d'affaires de chaque service ou catégorie de services.",
    file: "prestations-par-service",
  },
  "finances-recettes-depenses": {
    group: "finances",
    title: "Recettes et dépenses",
    description: "Argent encaissé (ventes, règlements, prestations) et argent sorti (dépenses par catégorie, fournisseurs), avec le résultat de la période.",
    file: "recettes-depenses",
  },
  "finances-modes": {
    group: "finances",
    title: "État par mode de paiement",
    description: "Pour chaque mode (espèces, mobile money, banque…) : solde au début, reçu, sorti, transferts et solde à la fin de la période.",
    file: "etat-par-mode",
  },
  "finances-clotures": {
    group: "finances",
    title: "Clôtures de caisse",
    description: "Chaque clôture de la période : caisse, caissier, et pour chaque mode le montant attendu, le montant constaté et l'écart.",
    file: "clotures-de-caisse",
  },
  "tiers-creances": {
    group: "tiers",
    title: "Créances clients",
    description: "Clients qui nous doivent de l'argent : créance, plafond, ancienneté des factures impayées (0-30, 31-60, 61-90, plus de 90 jours).",
    file: "creances-clients",
  },
  "tiers-dettes": {
    group: "tiers",
    title: "Dettes fournisseurs",
    description: "Fournisseurs à payer : dette, factures non soldées, montant échu et à échoir, plus ancienne échéance.",
    file: "dettes-fournisseurs",
  },
  "employes-performances": {
    group: "tiers",
    title: "Performances des employés",
    description: "Par employé : ventes, chiffre d'affaires, remises accordées, annulations, prestations livrées et écarts de caisse.",
    file: "performances-employes",
  },
} as const satisfies Record<string, { group: ReportGroup; title: string; description: string; file: string }>;
export type ReportKey = keyof typeof REPORTS;
export const REPORT_KEYS = Object.keys(REPORTS) as ReportKey[];
export const isReportKey = (value: string): value is ReportKey => value in REPORTS;

export const REPORT_FORMATS = ["json", "pdf", "xlsx"] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];
export const reportFormatSchema = z.enum(REPORT_FORMATS, { error: "Format inconnu : json, pdf ou xlsx." }).default("json");

/** Plus de lignes que cela : le rapport est tronqué et invite à réduire la période. */
export const REPORT_MAX_ROWS = 5000;
/** Période maximale d'un rapport sur période (en jours). */
export const REPORT_MAX_DAYS = 366;

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Date invalide (AAAA-MM-JJ)." });
const categorySchema = z.uuid({ error: "Catégorie invalide." }).optional();

// ---------------------------------------------------------------------------
// Filtres de chaque rapport (valeurs reçues dans l'URL)
// ---------------------------------------------------------------------------

export const STOCK_ALERT_FILTERS = { tous: "Rupture et stock faible", rupture: "Rupture seulement", faible: "Stock faible seulement" } as const;
export const stockAlertsReportSchema = z.object({
  etat: z.enum(Object.keys(STOCK_ALERT_FILTERS) as [keyof typeof STOCK_ALERT_FILTERS, ...(keyof typeof STOCK_ALERT_FILTERS)[]]).default("tous"),
  categoryId: categorySchema,
});

export const STOCK_VALUATION_FILTERS = { tous: "Tous les produits", en_stock: "En stock", faible: "Stock faible", rupture: "En rupture" } as const;
export const stockValuationReportSchema = z.object({
  etat: z.enum(Object.keys(STOCK_VALUATION_FILTERS) as [keyof typeof STOCK_VALUATION_FILTERS, ...(keyof typeof STOCK_VALUATION_FILTERS)[]]).default("tous"),
  categoryId: categorySchema,
});

/** Période d'un rapport (sans dates : les 30 derniers jours). */
const periodShape = { from: dateSchema.optional(), to: dateSchema.optional() };
const periodOrder: [(q: { from?: string | undefined; to?: string | undefined }) => boolean, { error: string; path: string[] }] = [
  (q) => !q.from || !q.to || q.from <= q.to,
  { error: "La date de début doit précéder la date de fin.", path: ["from"] },
];

export const SALES_GROUPINGS = { jour: "Par jour", semaine: "Par semaine", mois: "Par mois" } as const;
export type SalesGrouping = keyof typeof SALES_GROUPINGS;
export const salesByPeriodReportSchema = z
  .object({ ...periodShape, regroupement: z.enum(Object.keys(SALES_GROUPINGS) as [SalesGrouping, ...SalesGrouping[]]).default("jour") })
  .refine(...periodOrder);

export const SALES_ITEM_KINDS = { tous: "Produits et prestations", produits: "Produits seulement", prestations: "Prestations seulement" } as const;
export const salesByProductReportSchema = z
  .object({
    ...periodShape,
    type: z.enum(Object.keys(SALES_ITEM_KINDS) as [keyof typeof SALES_ITEM_KINDS, ...(keyof typeof SALES_ITEM_KINDS)[]]).default("tous"),
    categoryId: categorySchema,
  })
  .refine(...periodOrder);

export const salesPaymentsReportSchema = z.object(periodShape).refine(...periodOrder);

export const SALES_JOURNAL_FILTERS = { toutes: "Toutes les ventes", impayees: "Avec un reste dû", annulees: "Annulées" } as const;
export const salesJournalReportSchema = z
  .object({
    ...periodShape,
    etat: z.enum(Object.keys(SALES_JOURNAL_FILTERS) as [keyof typeof SALES_JOURNAL_FILTERS, ...(keyof typeof SALES_JOURNAL_FILTERS)[]]).default("toutes"),
  })
  .refine(...periodOrder);

/** Sans dates : les 30 derniers jours. */
export const stockMovementsReportSchema = z
  .object({
    ...periodShape,
    type: z.enum(STOCK_MOVEMENT_TYPES, { error: "Type de mouvement inconnu." }).optional(),
    productId: z.uuid({ error: "Produit invalide." }).optional(),
  })
  .refine(...periodOrder);

export const purchasesBySupplierReportSchema = z.object(periodShape).refine(...periodOrder);

export const purchaseReceiptsReportSchema = z
  .object({ ...periodShape, supplierId: z.uuid({ error: "Fournisseur invalide." }).optional() })
  .refine(...periodOrder);

export const INVENTORY_REPORT_VIEWS = { inventaires: "Un inventaire par ligne", ecarts: "Détail des écarts par produit" } as const;
export const inventoriesReportSchema = z
  .object({
    ...periodShape,
    affichage: z.enum(Object.keys(INVENTORY_REPORT_VIEWS) as [keyof typeof INVENTORY_REPORT_VIEWS, ...(keyof typeof INVENTORY_REPORT_VIEWS)[]]).default("inventaires"),
  })
  .refine(...periodOrder);

export const SERVICE_JOURNAL_FILTERS = {
  toutes: "Toutes les prestations",
  ouvertes: "Non livrées (en attente, en cours, terminées)",
  en_retard: "En retard",
  impayees: "Avec un reste dû",
  livrees: "Livrées",
  annulees: "Annulées",
} as const;
export const serviceJournalReportSchema = z
  .object({
    ...periodShape,
    etat: z.enum(Object.keys(SERVICE_JOURNAL_FILTERS) as [keyof typeof SERVICE_JOURNAL_FILTERS, ...(keyof typeof SERVICE_JOURNAL_FILTERS)[]]).default("toutes"),
  })
  .refine(...periodOrder);

export const SERVICE_REPORT_GROUPINGS = { service: "Par service", categorie: "Par catégorie de services" } as const;
export const servicesByServiceReportSchema = z
  .object({
    ...periodShape,
    regroupement: z.enum(Object.keys(SERVICE_REPORT_GROUPINGS) as [keyof typeof SERVICE_REPORT_GROUPINGS, ...(keyof typeof SERVICE_REPORT_GROUPINGS)[]]).default("service"),
  })
  .refine(...periodOrder);

export const incomeExpenseReportSchema = z.object(periodShape).refine(...periodOrder);
export const paymentMethodsReportSchema = z.object(periodShape).refine(...periodOrder);

export const CASH_CLOSING_FILTERS = {
  toutes: "Toutes les clôtures",
  avec_ecart: "Avec un écart",
  a_valider: "Écart à valider",
  a_compter: "Comptage à faire (clôture automatique)",
  validees: "Validées",
} as const;
export const cashClosingsReportSchema = z
  .object({
    ...periodShape,
    etat: z.enum(Object.keys(CASH_CLOSING_FILTERS) as [keyof typeof CASH_CLOSING_FILTERS, ...(keyof typeof CASH_CLOSING_FILTERS)[]]).default("toutes"),
  })
  .refine(...periodOrder);

export const RECEIVABLES_FILTERS = {
  toutes: "Tous les clients débiteurs",
  plafond_depasse: "Plafond de crédit dépassé",
  plus_90j: "Avec une facture impayée de plus de 90 jours",
} as const;
export const receivablesReportSchema = z.object({
  etat: z.enum(Object.keys(RECEIVABLES_FILTERS) as [keyof typeof RECEIVABLES_FILTERS, ...(keyof typeof RECEIVABLES_FILTERS)[]]).default("toutes"),
});

export const PAYABLES_FILTERS = { toutes: "Tous les fournisseurs à payer", en_retard: "Avec une facture échue" } as const;
export const payablesReportSchema = z.object({
  etat: z.enum(Object.keys(PAYABLES_FILTERS) as [keyof typeof PAYABLES_FILTERS, ...(keyof typeof PAYABLES_FILTERS)[]]).default("toutes"),
});

export const employeePerformanceReportSchema = z.object(periodShape).refine(...periodOrder);

// ---------------------------------------------------------------------------
// Contenu d'un rapport (réponse JSON, base du PDF et de l'Excel)
// ---------------------------------------------------------------------------

/** money : GNF entiers ; quantity : jusqu'à 3 décimales ; datetime : date ISO. */
export type ReportValueType = "text" | "money" | "quantity" | "count" | "date" | "datetime";

export interface ReportColumn {
  key: string;
  header: string;
  type: ReportValueType;
  /** Largeur relative (1 = normale) : sert au PDF et à l'Excel. */
  width?: number;
}

export type ReportCell = string | number | null;

export interface ReportData {
  key: ReportKey;
  title: string;
  company: { name: string; legalName: string | null; address: string | null; phone: string | null; email: string | null; nif: string | null; rccm: string | null };
  generatedAt: string;
  generatedBy: string;
  /** Filtres appliqués, imprimés sous le titre. */
  filters: { label: string; value: string }[];
  /** Chiffres clés, imprimés avant le tableau. */
  summary: { label: string; value: number; type: ReportValueType }[];
  columns: ReportColumn[];
  rows: Record<string, ReportCell>[];
  /** Ligne de total (colonnes absentes = cellule vide). */
  totals: Record<string, ReportCell> | null;
  /** Lignes non incluses au-delà de REPORT_MAX_ROWS. */
  truncated: boolean;
  emptyMessage: string;
}
