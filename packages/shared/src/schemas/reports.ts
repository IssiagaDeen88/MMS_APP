import { z } from "zod";
import { STOCK_MOVEMENT_TYPES } from "./stock.js";

/**
 * Rapports (section 4.9), communs à l'API et au Web.
 * Un rapport est un tableau (colonnes, lignes, totaux) précédé de chiffres clés : l'API le calcule une fois,
 * puis l'envoie tel quel pour l'aperçu (JSON) ou le met en page en PDF (A4) ou en Excel (.xlsx).
 */

export const REPORT_GROUPS = { stock: "Stock" } as const;
export type ReportGroup = keyof typeof REPORT_GROUPS;

export const REPORTS = {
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

/** Sans dates : les 30 derniers jours. */
export const stockMovementsReportSchema = z
  .object({
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    type: z.enum(STOCK_MOVEMENT_TYPES, { error: "Type de mouvement inconnu." }).optional(),
    productId: z.uuid({ error: "Produit invalide." }).optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { error: "La date de début doit précéder la date de fin.", path: ["from"] });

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
