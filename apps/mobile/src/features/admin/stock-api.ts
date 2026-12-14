import type { StockMovementType } from "@micka/shared";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { Period } from "./finance-api";
import type { Page } from "./users-api";

/**
 * Stock (Administration) : synthèse (valeur, alertes, par catégorie), historique des mouvements,
 * entrées, sorties et corrections. Mêmes routes que la plateforme Web ; droits vérifiés par le serveur
 * (stock.view, stock.create, stock.adjust).
 */

export interface StockSummary {
  totalValue: number;
  products: number;
  low: number;
  out: number;
  byCategory: { categoryId: string | null; category: string; products: number; value: number; low: number; out: number }[];
}

export interface StockMovement {
  id: string;
  createdAt: string;
  type: StockMovementType;
  typeLabel: string;
  quantity: number;
  unitCost: number;
  /** Positive pour une entrée, négative pour une sortie. */
  value: number;
  balanceAfter: number;
  reason: string | null;
  product: { id: string; name: string; reference: string; unit: string | null };
  createdBy: { id: string; fullName: string };
}

const qs = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  return s.toString();
};

export const useStockSummary = () => useQuery({ queryKey: ["stock", "summary"], queryFn: ({ signal }) => api.request<StockSummary>("/stock/summary", { signal }) });

export function useStockMovements(params: Period & { type?: StockMovementType | "" }) {
  return useInfiniteQuery({
    queryKey: ["stock", "movements", "list", params],
    queryFn: ({ signal, pageParam }) => api.request<Page<StockMovement>>(`/stock/movements?${qs({ ...params, page: pageParam, pageSize: 30 })}`, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pageCount ? last.page + 1 : undefined),
  });
}

/** Entrée (coût unitaire pour le CUMP), sortie, ou correction à la quantité réellement constatée. */
export function useStockOperations() {
  const qc = useQueryClient();
  const refresh = () => Promise.all([["products"], ["stock"], ["dashboard"], ["reports"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
  return {
    entry: useMutation({
      mutationFn: (body: { productId: string; quantity: number; unitCost: number; reason: string }) => api.request("/stock/entries", { method: "POST", body }),
      onSuccess: refresh,
    }),
    exit: useMutation({
      mutationFn: (body: { productId: string; quantity: number; reason: string }) => api.request("/stock/exits", { method: "POST", body }),
      onSuccess: refresh,
    }),
    adjust: useMutation({
      mutationFn: (body: { productId: string; countedQuantity: number; reason: string }) => api.request("/stock/adjustments", { method: "POST", body }),
      onSuccess: refresh,
    }),
  };
}
