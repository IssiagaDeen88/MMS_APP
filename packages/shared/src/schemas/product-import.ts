/**
 * Import de produits depuis un fichier CSV (Excel) : colonnes du modèle et format des réponses,
 * communs à l'API et au Web.
 */

export const PRODUCT_IMPORT_MAX_ROWS = 2000;
export const PRODUCT_IMPORT_MAX_BYTES = 2 * 1024 * 1024;

export type ProductImportColumnKey =
  | "reference"
  | "name"
  | "category"
  | "unit"
  | "barcode"
  | "purchasePrice"
  | "salePrice"
  | "alertThreshold"
  | "trackStock"
  | "initialQuantity"
  | "initialCost";

export interface ProductImportColumn {
  key: ProductImportColumnKey;
  /** En-tête du modèle. */
  header: string;
  required: boolean;
  /** Autres en-têtes reconnus (sans accents ni majuscules). */
  aliases: string[];
  help: string;
}

export const PRODUCT_IMPORT_COLUMNS: ProductImportColumn[] = [
  { key: "reference", header: "Référence", required: false, aliases: ["ref", "code", "code article"], help: "Vide : générée automatiquement (ART-…)." },
  { key: "name", header: "Désignation", required: true, aliases: ["nom", "produit", "article", "libelle"], help: "Nom du produit." },
  { key: "category", header: "Catégorie", required: false, aliases: ["categorie", "famille"], help: "« Boissons » ou « Boissons > Jus » ; créée si elle n'existe pas." },
  { key: "unit", header: "Unité", required: false, aliases: ["unite"], help: "Symbole ou nom d'une unité existante (pce, kg…)." },
  { key: "barcode", header: "Code-barres", required: false, aliases: ["code barre", "codebarre", "ean"], help: "Facultatif." },
  { key: "purchasePrice", header: "Prix d'achat (GNF)", required: false, aliases: ["prix d'achat", "prix achat"], help: "0 par défaut." },
  { key: "salePrice", header: "Prix de vente (GNF)", required: true, aliases: ["prix de vente", "prix vente", "prix"], help: "Montant entier en GNF." },
  { key: "alertThreshold", header: "Seuil d'alerte", required: false, aliases: ["seuil", "alerte"], help: "Vide : seuil par défaut de l'entreprise." },
  { key: "trackStock", header: "Suivi du stock", required: false, aliases: ["suivi stock", "stock suivi"], help: "Oui ou Non (Oui par défaut)." },
  { key: "initialQuantity", header: "Stock initial", required: false, aliases: ["quantite initiale", "stock de depart"], help: "Facultatif : crée l'entrée de stock de départ." },
  { key: "initialCost", header: "Coût du stock initial (GNF)", required: false, aliases: ["cout du stock initial", "cout initial", "cout unitaire"], help: "Vide : prix d'achat." },
];

export interface ProductImportError {
  /** Ligne du fichier (1 = en-têtes) ; null pour une erreur qui concerne tout le fichier. */
  line: number | null;
  /** En-tête de la colonne concernée, s'il y en a une. */
  column: string | null;
  message: string;
}

export interface ProductImportPreviewRow {
  line: number;
  /** null : générée à l'import. */
  reference: string | null;
  name: string;
  category: string | null;
  unit: string | null;
  salePrice: number;
  purchasePrice: number;
  trackStock: boolean;
  initialQuantity: number | null;
}

export interface ProductImportAnalysis {
  /** Lignes de produits lues (hors en-têtes et lignes vides). */
  totalRows: number;
  validRows: number;
  errorCount: number;
  /** Les 200 premières erreurs. */
  errors: ProductImportError[];
  /** Catégories qui seront créées (« Parent › Enfant »). */
  newCategories: string[];
  /** Colonnes du fichier non reconnues, ignorées. */
  ignoredColumns: string[];
  /** Les 50 premiers produits valides. */
  preview: ProductImportPreviewRow[];
}

export interface ProductImportResult {
  created: number;
  categoriesCreated: number;
  initialStocks: number;
}

/** En-tête comparable : minuscules, sans accents, sans « (GNF) », espaces simplifiés. */
export function normalizeHeader(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[’`]/g, "'")
    .replace(/[_\-*]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
