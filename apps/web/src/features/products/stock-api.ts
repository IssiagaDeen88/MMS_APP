import type { InventoryStatus, StockMovementType } from "@micka/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Page } from "@/features/users/types";
import { api } from "@/lib/api-client";
import { productKeys, type ProductDetail } from "./api";

export interface Movement {
  id: string;
  createdAt: string;
  type: StockMovementType;
  typeLabel: string;
  quantity: number;
  unitCost: number;
  value: number;
  balanceAfter: number;
  reason: string | null;
  sourceType: string | null;
  sourceId: string | null;
  product: { id: string; name: string; reference: string; unit: string | null };
  createdBy: { id: string; fullName: string };
}

export interface MovementParams {
  productId?: string;
  type?: string;
  from?: string;
  to?: string;
  page: number;
}

export interface StockSummary {
  totalValue: number;
  products: number;
  low: number;
  out: number;
  byCategory: { categoryId: string | null; category: string; products: number; value: number; low: number; out: number }[];
}

export interface InventorySummaryRow {
  id: string;
  status: InventoryStatus;
  note: string | null;
  createdAt: string;
  validatedAt: string | null;
  createdBy: string;
  validatedBy: string | null;
  linesCount: number;
  countedCount: number;
}

export interface InventoryLine {
  productId: string;
  name: string;
  reference: string;
  barcode: string | null;
  category: string | null;
  unit: string | null;
  allowsDecimal: boolean;
  expectedQty: number;
  countedQty: number | null;
  difference: number | null;
  differenceValue: number | null;
}

export interface InventoryDetail extends Omit<InventorySummaryRow, "linesCount" | "countedCount"> {
  summary: { lines: number; counted: number; withDifference: number; missingValue: number; surplusValue: number };
  lines: InventoryLine[];
}

export const stockKeys = {
  movements: (p: MovementParams) => ["stock", "movements", p] as const,
  summary: ["stock", "summary"] as const,
  inventories: (page: number) => ["stock", "inventories", page] as const,
  inventory: (id: string) => ["stock", "inventory", id] as const,
};

const qs = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  return s.toString() ? `?${s}` : "";
};

export const useMovements = (params: MovementParams, enabled = true) =>
  useQuery({
    queryKey: stockKeys.movements(params),
    queryFn: ({ signal }) => api.request<Page<Movement>>(`/stock/movements${qs({ ...params, pageSize: 20 })}`, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });

export const useStockSummary = () =>
  useQuery({ queryKey: stockKeys.summary, queryFn: ({ signal }) => api.request<StockSummary>("/stock/summary", { signal }) });

export const useInventories = (page: number) =>
  useQuery({
    queryKey: stockKeys.inventories(page),
    queryFn: ({ signal }) => api.request<Page<InventorySummaryRow>>(`/inventories?page=${page}&pageSize=20`, { signal }),
    placeholderData: keepPreviousData,
  });

export const useInventory = (id: string) =>
  useQuery({ queryKey: stockKeys.inventory(id), queryFn: ({ signal }) => api.request<InventoryDetail>(`/inventories/${id}`, { signal }) });

/** Après toute opération de stock : produits, mouvements et synthèse sont rechargés. */
function useInvalidateStock() {
  const queryClient = useQueryClient();
  return () => Promise.all([queryClient.invalidateQueries({ queryKey: productKeys.all }), queryClient.invalidateQueries({ queryKey: ["stock"] })]);
}

export function useStockOperations() {
  const invalidate = useInvalidateStock();
  return {
    entry: useMutation({
      mutationFn: (body: { productId: string; quantity: number; unitCost: number; reason: string }) =>
        api.request<ProductDetail>("/stock/entries", { method: "POST", body }),
      onSuccess: invalidate,
    }),
    exit: useMutation({
      mutationFn: (body: { productId: string; quantity: number; reason: string }) => api.request<ProductDetail>("/stock/exits", { method: "POST", body }),
      onSuccess: invalidate,
    }),
    adjust: useMutation({
      mutationFn: (body: { productId: string; countedQuantity: number; reason: string }) =>
        api.request<ProductDetail>("/stock/adjustments", { method: "POST", body }),
      onSuccess: invalidate,
    }),
  };
}

export function useInventoryMutations() {
  const invalidate = useInvalidateStock();
  const queryClient = useQueryClient();
  const setDetail = (data: InventoryDetail) => queryClient.setQueryData(stockKeys.inventory(data.id), data);
  return {
    create: useMutation({
      mutationFn: (body: { categoryId: string | null; note: string }) => api.request<InventoryDetail>("/inventories", { method: "POST", body }),
      onSuccess: invalidate,
    }),
    count: useMutation({
      mutationFn: ({ id, lines }: { id: string; lines: { productId: string; countedQty: number | null }[] }) =>
        api.request<InventoryDetail>(`/inventories/${id}/lines`, { method: "PUT", body: { lines } }),
      onSuccess: setDetail,
    }),
    validate: useMutation({
      mutationFn: (id: string) => api.request<InventoryDetail>(`/inventories/${id}/validate`, { method: "POST", body: {} }),
      onSuccess: async (data) => {
        setDetail(data);
        await invalidate();
      },
    }),
    cancel: useMutation({
      mutationFn: (id: string) => api.request<InventoryDetail>(`/inventories/${id}/cancel`, { method: "POST", body: {} }),
      onSuccess: async (data) => {
        setDetail(data);
        await invalidate();
      },
    }),
  };
}
