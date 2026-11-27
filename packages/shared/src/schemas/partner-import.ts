import type { ProductImportError } from "./product-import.js";

/**
 * Import de clients et de fournisseurs depuis un fichier CSV (Excel) : même principe que les produits
 * (modèle, aperçu des erreurs, import en tout ou rien).
 */

export type ImportError = ProductImportError;

export const PARTNER_IMPORT_MAX_ROWS = 5000;
export const PARTNER_IMPORT_MAX_BYTES = 2 * 1024 * 1024;

export interface ImportColumn<K extends string> {
  key: K;
  header: string;
  required: boolean;
  /** Autres en-têtes reconnus (sans accents ni majuscules, voir normalizeHeader). */
  aliases: readonly string[];
  help: string;
}

export type CustomerImportColumnKey = "name" | "phone" | "email" | "address" | "notes" | "creditLimit" | "openingBalance";
export type SupplierImportColumnKey = "name" | "contactName" | "phone" | "email" | "address" | "paymentTerms" | "notes" | "openingBalance";

const phone = { key: "phone", header: "Téléphone", required: false, aliases: ["telephone", "tel", "numero", "portable", "mobile"], help: "9 chiffres, avec ou sans +224." } as const;
const email = { key: "email", header: "E-mail", required: false, aliases: ["email", "mail", "courriel", "adresse e mail"], help: "Facultatif." } as const;
const address = { key: "address", header: "Adresse", required: false, aliases: ["quartier", "ville"], help: "Facultatif." } as const;
const notes = { key: "notes", header: "Notes", required: false, aliases: ["note", "remarque", "remarques", "commentaire", "informations"], help: "Facultatif." } as const;

export const CUSTOMER_IMPORT_COLUMNS: ImportColumn<CustomerImportColumnKey>[] = [
  { key: "name", header: "Nom", required: true, aliases: ["nom du client", "client", "nom complet", "raison sociale"], help: "Nom du client ou de l'entreprise." },
  phone,
  email,
  address,
  notes,
  { key: "creditLimit", header: "Plafond de crédit (GNF)", required: false, aliases: ["plafond", "plafond de credit", "credit autorise"], help: "0 ou vide : pas de vente à crédit." },
  { key: "openingBalance", header: "Solde dû (GNF)", required: false, aliases: ["solde du", "solde", "creance", "doit", "solde de depart"], help: "Ce que le client doit déjà (solde de départ)." },
];

export const SUPPLIER_IMPORT_COLUMNS: ImportColumn<SupplierImportColumnKey>[] = [
  { key: "name", header: "Nom", required: true, aliases: ["fournisseur", "nom du fournisseur", "raison sociale", "societe", "entreprise"], help: "Nom du fournisseur." },
  { key: "contactName", header: "Contact", required: false, aliases: ["nom du contact", "interlocuteur", "personne a contacter"], help: "Personne à contacter." },
  phone,
  email,
  address,
  { key: "paymentTerms", header: "Conditions de paiement", required: false, aliases: ["conditions", "delai de paiement"], help: "Ex. « 30 jours », « comptant »." },
  notes,
  { key: "openingBalance", header: "Solde dû (GNF)", required: false, aliases: ["solde du", "solde", "dette", "montant du", "solde de depart"], help: "Ce que nous lui devons déjà (solde de départ)." },
];

export interface PartnerImportPreviewRow {
  line: number;
  name: string;
  phone: string | null;
  email: string | null;
  /** Fournisseurs : personne à contacter. */
  contactName: string | null;
  /** Clients : plafond de crédit. */
  creditLimit: number | null;
  openingBalance: number;
}

export interface PartnerImportAnalysis {
  totalRows: number;
  validRows: number;
  errorCount: number;
  /** Les 200 premières erreurs (bloquantes). */
  errors: ImportError[];
  /** Points à vérifier, non bloquants (ex. téléphone ou nom déjà connu). Les 200 premiers. */
  warnings: ImportError[];
  warningCount: number;
  ignoredColumns: string[];
  /** Les 50 premières lignes valides. */
  preview: PartnerImportPreviewRow[];
  /** Somme des soldes de départ des lignes valides (GNF). */
  totalOpeningBalance: number;
}

export interface PartnerImportResult {
  created: number;
  openingBalances: number;
  totalOpeningBalance: number;
}
