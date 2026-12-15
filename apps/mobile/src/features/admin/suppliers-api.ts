import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { Page } from "./users-api";

/**
 * Fournisseurs (Administration) : fiches, dette (ce que nous leur devons), historique du solde,
 * création, modification, archivage et règlement. Mêmes routes que la plateforme Web ; droits vérifiés
 * par le serveur (suppliers.view/create/update/delete, purchases.view/pay).
 */

export interface Supplier {
  id: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  paymentTerms: string | null;
  notes: string | null;
  /** Montant que nous devons au fournisseur. */
  balance: number;
  archivedAt: string | null;
  createdAt: string;
}

export interface SupplierInput {
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  paymentTerms: string | null;
  notes: string | null;
  openingBalance?: number;
  allowDuplicatePhone?: boolean;
}

export interface SupplierBalanceEntry {
  id: string;
  createdAt: string;
  typeLabel: string;
  amount: number;
  balanceAfter: number;
  reason: string | null;
}

export interface SupplierInvoice {
  id: string;
  number: string;
  reference: string | null;
  invoiceDate: string;
  amount: number;
  due: number;
  statusLabel: string;
  overdue: boolean;
}

export interface PurchasePaymentMethod {
  id: string;
  name: string;
  kind: string;
  requiresReference: boolean;
}

export interface SupplierPayment {
  id: string;
  amount: number;
  method: string;
  supplier: { id: string; name: string; balance: number };
  allocations: { invoiceId: string | null; number: string | null; amount: number }[];
  cashSession: { id: string; cashRegister: string; open: boolean } | null;
}

export type SupplierStatus = "active" | "due" | "archived";

const qs = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  return s.toString();
};

export function useSuppliersList(q: string, filter: SupplierStatus) {
  const params = { q: q.trim() || undefined, status: filter === "archived" ? "archived" : "active", balance: filter === "due" ? "due" : undefined };
  return useInfiniteQuery({
    queryKey: ["partners", "supplier", "list", params],
    queryFn: ({ signal, pageParam }) =>
      api.request<Page<Supplier> & { summary: { totalDue: number; dueCount: number } }>(`/suppliers?${qs({ ...params, page: pageParam, pageSize: 20 })}`, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pageCount ? last.page + 1 : undefined),
  });
}

export const useSupplier = (id: string | undefined) =>
  useQuery({ queryKey: ["partners", "supplier", "detail", id], queryFn: ({ signal }) => api.request<Supplier>(`/suppliers/${id}`, { signal }), enabled: !!id });

export const useSupplierEntries = (id: string) =>
  useQuery({
    queryKey: ["partners", "supplier", "entries", id],
    queryFn: ({ signal }) => api.request<Page<SupplierBalanceEntry>>(`/suppliers/${id}/balance-entries?pageSize=20`, { signal }),
  });

/** Factures non soldées du fournisseur (les plus anciennes d'abord), pour choisir celle que l'on règle. */
export const useUnpaidInvoices = (supplierId: string, enabled: boolean) =>
  useQuery({
    queryKey: ["purchases", "invoices", "unpaid", supplierId],
    queryFn: async ({ signal }) => {
      const page = await api.request<Page<SupplierInvoice>>(`/supplier-invoices?${qs({ supplierId, pageSize: 100 })}`, { signal });
      return page.items.filter((i) => i.due > 0).sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate));
    },
    enabled,
  });

export const usePurchasePaymentMethods = (enabled: boolean) =>
  useQuery({
    queryKey: ["purchases", "payment-methods"],
    queryFn: ({ signal }) => api.request<PurchasePaymentMethod[]>("/purchases/lookup/payment-methods", { signal }),
    enabled,
    staleTime: 60_000,
  });

export function useSupplierActions() {
  const qc = useQueryClient();
  const refresh = () => Promise.all([["partners"], ["purchases"], ["finance"], ["cash"], ["dashboard"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
  return {
    create: useMutation({ mutationFn: (body: SupplierInput) => api.request<Supplier>("/suppliers", { method: "POST", body }), onSuccess: refresh }),
    update: useMutation({
      mutationFn: ({ id, ...body }: SupplierInput & { id: string }) => api.request<Supplier>(`/suppliers/${id}`, { method: "PATCH", body }),
      onSuccess: refresh,
    }),
    archive: useMutation({
      mutationFn: ({ id, archived }: { id: string; archived: boolean }) => api.request<Supplier>(`/suppliers/${id}/${archived ? "archive" : "restore"}`, { method: "POST" }),
      onSuccess: refresh,
    }),
    pay: useMutation({
      mutationFn: (body: { supplierId: string; supplierInvoiceId: string | null; amount: number; paymentMethodId: string; reference: string | null; note: string | null }) =>
        api.request<SupplierPayment>("/supplier-payments", { method: "POST", body }),
      onSuccess: refresh,
    }),
  };
}
