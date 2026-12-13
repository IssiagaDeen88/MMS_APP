import type { MoneyFlowKind } from "@micka/shared";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { Page } from "./users-api";

/**
 * Finances (Administration) : trésorerie, journal des mouvements, transferts entre modes de paiement.
 * Mêmes routes que la plateforme Web ; droits vérifiés par le serveur (finance.view, finance.transfer).
 */

export interface FinanceMethod {
  id: string;
  name: string;
  kind: "CASH" | "MOBILE_MONEY" | "BANK_TRANSFER" | "CHEQUE" | "OTHER";
  requiresReference: boolean;
}

export interface TreasuryLine {
  paymentMethodId: string;
  name: string;
  kind: FinanceMethod["kind"];
  isActive: boolean;
  opening: number;
  received: number;
  paid: number;
  balance: number;
  detail: { kind: MoneyFlowKind; label: string; received: number; paid: number; count: number }[];
}

export interface Treasury {
  from: string | null;
  to: string | null;
  methods: TreasuryLine[];
  totals: { opening: number; received: number; paid: number; balance: number };
}

export interface JournalEntry {
  at: string;
  paymentMethodId: string;
  method: string;
  amount: number;
  kind: MoneyFlowKind;
  kindLabel: string;
  label: string | null;
  reference: string | null;
  sourceId: string;
  by: string;
}

export interface FundTransfer {
  id: string;
  createdAt: string;
  from: { id: string; name: string };
  to: { id: string; name: string };
  amount: number;
  reference: string | null;
  note: string | null;
  cashRegister: string | null;
  createdBy: string;
  cancellation: { at: string; by: string; reason: string | null } | null;
  canCancel: boolean;
}

export interface Period {
  from: string;
  to: string;
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Raccourcis de période (mêmes que le Web). « Tout » : sans dates. */
export function periodPresets(): { key: string; label: string; period: Period }[] {
  const now = new Date();
  const day = (offset: number) => iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  return [
    { key: "jour", label: "Aujourd'hui", period: { from: day(0), to: day(0) } },
    { key: "7j", label: "7 jours", period: { from: day(-6), to: day(0) } },
    { key: "mois", label: "Ce mois", period: { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: day(0) } },
    { key: "mois-1", label: "Mois dernier", period: { from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: iso(new Date(now.getFullYear(), now.getMonth(), 0)) } },
    { key: "tout", label: "Tout", period: { from: "", to: "" } },
  ];
}

const qs = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  return s.toString();
};

export const useTreasury = (period: Period) =>
  useQuery({
    queryKey: ["finance", "treasury", period],
    queryFn: ({ signal }) => api.request<Treasury>(`/finance/treasury?${qs({ ...period })}`, { signal }),
    placeholderData: keepPreviousData,
  });

export const useFinanceMethods = () =>
  useQuery({ queryKey: ["finance", "methods"], queryFn: ({ signal }) => api.request<FinanceMethod[]>("/finance/payment-methods", { signal }), staleTime: 60_000 });

export function useJournal(params: Period & { paymentMethodId?: string; direction?: "" | "in" | "out" }) {
  return useInfiniteQuery({
    queryKey: ["finance", "journal", params],
    queryFn: ({ signal, pageParam }) =>
      api.request<Page<JournalEntry> & { summary: { received: number; paid: number } }>(`/finance/journal?${qs({ ...params, page: pageParam, pageSize: 30 })}`, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pageCount ? last.page + 1 : undefined),
  });
}

export function useTransfers(period: Period) {
  return useInfiniteQuery({
    queryKey: ["finance", "transfers", period],
    queryFn: ({ signal, pageParam }) => api.request<Page<FundTransfer>>(`/finance/transfers?${qs({ ...period, page: pageParam, pageSize: 20 })}`, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pageCount ? last.page + 1 : undefined),
  });
}

export function useFinanceActions() {
  const qc = useQueryClient();
  const refresh = () => Promise.all([["finance"], ["cash"], ["dashboard"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
  return {
    transfer: useMutation({
      mutationFn: (body: { fromPaymentMethodId: string; toPaymentMethodId: string; amount: number; reference: string | null; note: string | null }) =>
        api.request<FundTransfer>("/finance/transfers", { method: "POST", body }),
      onSuccess: refresh,
    }),
    cancelTransfer: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) => api.request<FundTransfer>(`/finance/transfers/${id}/cancel`, { method: "POST", body: { reason } }),
      onSuccess: refresh,
    }),
  };
}
