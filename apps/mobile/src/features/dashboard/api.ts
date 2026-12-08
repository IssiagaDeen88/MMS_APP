import type { DashboardChart, DashboardPeriod } from "@micka/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

/** Réponse de GET /api/v1/dashboard (même que le Web) : chaque bloc n'est présent qu'avec la permission correspondante. */
export interface Dashboard {
  period: { key: DashboardPeriod; label: string; from: string; to: string };
  revenue?: { total: number; sales?: number; salesCount?: number; returns?: number; services?: number; servicesCount?: number; ownOnly: boolean };
  profit?: { salesMargin: number; services: number; expenses: number; estimate: number };
  cash?: { received: number; expenses: number };
  customers?: { total: number; new: number };
  receivables?: { total: number; customers: number };
  payables?: { total: number; suppliers: number; overdueCount?: number; overdueAmount?: number };
  stock?: { value: number; products: number };
  services?: { pending: number; inProgress: number; done: number; late: number };
  balances?: { total: number; methods: { id: string; name: string; kind: string; balance: number; received: number }[] };
  alerts: { key: AlertKey; count: number; amount?: number }[];
  chart: { range: DashboardChart; unit: "day" | "month"; revenue: boolean; expenses: boolean; points: { date: string; revenue: number; expenses: number }[] };
}

export type AlertKey = "stock_out" | "stock_low" | "cash_to_validate" | "expenses_pending" | "invoices_overdue" | "services_late" | "credit_exceeded";

export const useDashboard = (periode: DashboardPeriod, enabled: boolean) =>
  useQuery({
    queryKey: ["dashboard", periode],
    queryFn: ({ signal }) => api.request<Dashboard>(`/dashboard?periode=${periode}&graphique=7j`, { signal }),
    placeholderData: keepPreviousData,
    refetchInterval: 120_000,
    enabled,
  });

/** Réponse de GET /api/v1/dashboard/mine : mes chiffres pour aujourd'hui, ce mois et cette année. */
export type MyPeriod = "jour" | "mois" | "annee";
export interface MyActivityFigures {
  revenue: { total: number; sales: number; salesCount: number; services: number; servicesCount: number };
  expenses: { total: number; count: number; pending: number; pendingCount: number };
}

export const useMyActivity = (enabled: boolean) =>
  useQuery({
    queryKey: ["dashboard", "mine"],
    queryFn: ({ signal }) => api.request<Record<MyPeriod, MyActivityFigures>>("/dashboard/mine", { signal }),
    refetchInterval: 120_000,
    enabled,
  });
