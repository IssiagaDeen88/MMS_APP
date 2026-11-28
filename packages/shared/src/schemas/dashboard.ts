import { z } from "zod";

/**
 * Tableau de bord (section 4.1), commun à l'API et au Web.
 * Période des indicateurs et plage des graphiques d'évolution.
 */

export const DASHBOARD_PERIOD_LABELS = {
  jour: "Aujourd'hui",
  "7j": "7 jours",
  "30j": "30 jours",
  mois: "Ce mois",
  "12m": "12 mois",
} as const;
export type DashboardPeriod = keyof typeof DASHBOARD_PERIOD_LABELS;

export const DASHBOARD_CHART_LABELS = { "7j": "7 jours", "30j": "30 jours", "12m": "12 mois" } as const;
export type DashboardChart = keyof typeof DASHBOARD_CHART_LABELS;

export const dashboardQuerySchema = z.object({
  periode: z.enum(Object.keys(DASHBOARD_PERIOD_LABELS) as [DashboardPeriod, ...DashboardPeriod[]]).default("jour"),
  graphique: z.enum(Object.keys(DASHBOARD_CHART_LABELS) as [DashboardChart, ...DashboardChart[]]).default("7j"),
});
