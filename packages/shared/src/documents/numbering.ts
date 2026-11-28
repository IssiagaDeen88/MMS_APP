/**
 * Numérotation des documents (cahier des charges, sections 4.11 et 5) :
 * séquentielle, sans trou ni doublon, ex. « FAC-2026-000125 ».
 */

export const DOCUMENT_TYPES = [
  "INVOICE",
  "RECEIPT",
  "QUOTE",
  "SALE_RETURN",
  "PURCHASE_ORDER",
  "GOODS_RECEIPT",
  "SERVICE_ORDER",
  "EXPENSE",
  "SUPPLIER_INVOICE",
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  INVOICE: "Facture",
  RECEIPT: "Reçu",
  QUOTE: "Devis",
  SALE_RETURN: "Retour / avoir",
  PURCHASE_ORDER: "Bon de commande",
  GOODS_RECEIPT: "Bon de réception",
  SERVICE_ORDER: "Prestation",
  EXPENSE: "Dépense",
  SUPPLIER_INVOICE: "Facture fournisseur",
};

export interface DocumentFormat {
  prefix: string;
  /** Nombre de chiffres du numéro (complété par des zéros). */
  padding: number;
  /** La numérotation repart de 1 chaque année (l'année figure alors dans le numéro). */
  resetYearly: boolean;
}

/** Formats utilisés tant que l'administrateur ne les a pas modifiés. */
export const DEFAULT_DOCUMENT_FORMATS: Record<DocumentType, DocumentFormat> = {
  INVOICE: { prefix: "FAC", padding: 6, resetYearly: true },
  RECEIPT: { prefix: "REC", padding: 6, resetYearly: true },
  QUOTE: { prefix: "DEV", padding: 6, resetYearly: true },
  SALE_RETURN: { prefix: "AVO", padding: 6, resetYearly: true },
  PURCHASE_ORDER: { prefix: "BC", padding: 6, resetYearly: true },
  GOODS_RECEIPT: { prefix: "BR", padding: 6, resetYearly: true },
  SERVICE_ORDER: { prefix: "PRE", padding: 6, resetYearly: true },
  EXPENSE: { prefix: "DEP", padding: 6, resetYearly: true },
  SUPPLIER_INVOICE: { prefix: "FF", padding: 6, resetYearly: true },
};

/** « FAC-2026-000125 » (ou « FAC-000125 » sans remise à zéro annuelle). */
export function formatDocumentNumber(format: DocumentFormat, year: number, sequence: number): string {
  const digits = String(sequence).padStart(format.padding, "0");
  return format.resetYearly ? `${format.prefix}-${year}-${digits}` : `${format.prefix}-${digits}`;
}
