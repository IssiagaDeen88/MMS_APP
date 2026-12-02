import { z } from "zod";

/** Recherche globale (en-tête de l'application) : une requête, résultats regroupés par catégorie. */

export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_GROUP_LIMIT = 5;

/** Au moins 2 caractères, sauf un numéro (« 5 » retrouve FAC-…-000005). */
export const isSearchable = (q: string) => q.trim().length >= SEARCH_MIN_LENGTH || /^\d$/.test(q.trim());

export const globalSearchSchema = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .refine(isSearchable, { error: `Saisissez au moins ${SEARCH_MIN_LENGTH} caractères.` }),
});

export const SEARCH_GROUPS = {
  products: "Produits",
  customers: "Clients",
  suppliers: "Fournisseurs",
  sales: "Ventes",
  quotes: "Devis",
  services: "Prestations",
  purchases: "Achats",
  expenses: "Dépenses",
} as const;
export type SearchGroupKey = keyof typeof SEARCH_GROUPS;

export interface SearchResultItem {
  id: string;
  title: string;
  subtitle: string | null;
  /** Page de l'application à ouvrir. */
  link: string;
}

export interface SearchResultGroup {
  key: SearchGroupKey;
  label: string;
  items: SearchResultItem[];
  /** Un numéro de document correspond exactement : groupe affiché en premier. */
  exact: boolean;
}
