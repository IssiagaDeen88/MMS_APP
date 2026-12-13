import {
  CASH_CLOSING_FILTERS,
  INVENTORY_REPORT_VIEWS,
  PAYABLES_FILTERS,
  RECEIVABLES_FILTERS,
  SALES_GROUPINGS,
  SALES_ITEM_KINDS,
  SALES_JOURNAL_FILTERS,
  SERVICE_JOURNAL_FILTERS,
  SERVICE_REPORT_GROUPINGS,
  STOCK_ALERT_FILTERS,
  STOCK_MOVEMENT_LABELS,
  STOCK_MOVEMENT_TYPES,
  STOCK_VALUATION_FILTERS,
  formatGnf,
  type ReportCell,
  type ReportData,
  type ReportKey,
  type ReportValueType,
} from "@micka/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

/**
 * Rapports (Administration) : mêmes rapports et mêmes filtres que la plateforme Web (période et choix simples ;
 * le filtre par catégorie ou par fournisseur reste sur le Web). L'aperçu, le PDF et l'Excel sont calculés par le serveur.
 */

export interface SelectFilter {
  key: string;
  label: string;
  options: Record<string, string>;
  /** Valeur par défaut du serveur : non envoyée. */
  fallback: string;
}

const MOVEMENT_TYPES: Record<string, string> = { "": "Tous les types", ...Object.fromEntries(STOCK_MOVEMENT_TYPES.map((t) => [t, STOCK_MOVEMENT_LABELS[t]])) };

export const REPORT_FILTERS: Record<ReportKey, { period?: boolean; selects?: SelectFilter[] }> = {
  "ventes-periode": { period: true, selects: [{ key: "regroupement", label: "Regroupement", options: SALES_GROUPINGS, fallback: "jour" }] },
  "ventes-produits": { period: true, selects: [{ key: "type", label: "Articles", options: SALES_ITEM_KINDS, fallback: "tous" }] },
  "ventes-paiements": { period: true },
  "ventes-journal": { period: true, selects: [{ key: "etat", label: "Ventes", options: SALES_JOURNAL_FILTERS, fallback: "toutes" }] },
  "stock-alertes": { selects: [{ key: "etat", label: "Produits", options: STOCK_ALERT_FILTERS, fallback: "tous" }] },
  "stock-valorisation": { selects: [{ key: "etat", label: "Produits", options: STOCK_VALUATION_FILTERS, fallback: "tous" }] },
  "stock-mouvements": { period: true, selects: [{ key: "type", label: "Type", options: MOVEMENT_TYPES, fallback: "" }] },
  "stock-inventaires": { period: true, selects: [{ key: "affichage", label: "Affichage", options: INVENTORY_REPORT_VIEWS, fallback: "inventaires" }] },
  "achats-fournisseurs": { period: true },
  "achats-receptions": { period: true },
  "prestations-journal": { period: true, selects: [{ key: "etat", label: "Prestations", options: SERVICE_JOURNAL_FILTERS, fallback: "toutes" }] },
  "prestations-services": { period: true, selects: [{ key: "regroupement", label: "Regroupement", options: SERVICE_REPORT_GROUPINGS, fallback: "service" }] },
  "finances-recettes-depenses": { period: true },
  "finances-modes": { period: true },
  "finances-clotures": { period: true, selects: [{ key: "etat", label: "Clôtures", options: CASH_CLOSING_FILTERS, fallback: "toutes" }] },
  "tiers-creances": { selects: [{ key: "etat", label: "Clients", options: RECEIVABLES_FILTERS, fallback: "toutes" }] },
  "tiers-dettes": { selects: [{ key: "etat", label: "Fournisseurs", options: PAYABLES_FILTERS, fallback: "toutes" }] },
  "employes-performances": { period: true },
};

/** Paramètres envoyés au serveur : seulement les valeurs renseignées et différentes du défaut. */
export function reportQuery(key: ReportKey, values: Record<string, string>): string {
  const s = new URLSearchParams();
  const f = REPORT_FILTERS[key];
  if (f.period) {
    if (values.from) s.set("from", values.from);
    if (values.to) s.set("to", values.to);
  }
  for (const sel of f.selects ?? []) {
    const v = values[sel.key];
    if (v && v !== sel.fallback) s.set(sel.key, v);
  }
  return s.toString();
}

export const useReport = (key: ReportKey, query: string) =>
  useQuery({
    queryKey: ["reports", key, query],
    queryFn: ({ signal }) => api.request<ReportData>(`/reports/${key}${query ? `?${query}` : ""}`, { signal }),
    placeholderData: keepPreviousData,
  });

const TZ = "Africa/Conakry";

/** Mise en forme d'une valeur de rapport (comme l'aperçu du Web). */
export function formatReportValue(type: ReportValueType, value: ReportCell): string {
  if (value === null || value === "") return "";
  switch (type) {
    case "money":
      return formatGnf(Math.round(Number(value)));
    case "quantity":
      return Number(value).toLocaleString("fr-FR", { maximumFractionDigits: 3 });
    case "count":
      return Number(value).toLocaleString("fr-FR");
    case "date":
      return new Date(String(value).length === 10 ? `${value}T00:00:00Z` : String(value)).toLocaleDateString("fr-FR", { timeZone: TZ });
    case "datetime":
      return new Date(String(value)).toLocaleString("fr-FR", { timeZone: TZ, dateStyle: "short", timeStyle: "short" });
    default:
      return String(value);
  }
}
