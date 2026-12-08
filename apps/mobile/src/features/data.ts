import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Receipt } from "@/features/sales/payment-sheet";
import { api } from "@/lib/api-client";

/**
 * Consultation (étape 3) : produits et stock, clients, ventes. Mêmes routes et mêmes réponses que le Web ;
 * le serveur applique les droits et les périmètres (« ses propres ventes »…).
 */

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

const qs = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  return s.toString();
};

/** Liste paginée chargée au fil du défilement. */
function useList<T, E extends object = object>(key: unknown[], path: string, params: Record<string, string | number | undefined>, enabled = true) {
  return useInfiniteQuery({
    queryKey: [...key, params],
    queryFn: ({ signal, pageParam }) => api.request<Page<T> & E>(`${path}?${qs({ ...params, page: pageParam, pageSize: 20 })}`, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pageCount ? last.page + 1 : undefined),
    enabled,
  });
}

// ---------------------------------------------------------------------------
// Produits et stock
// ---------------------------------------------------------------------------

export type StockStatus = "ok" | "low" | "out" | "untracked";

export interface Product {
  id: string;
  reference: string;
  barcode: string | null;
  name: string;
  description: string | null;
  imageUrl: string | null;
  purchasePrice: number;
  salePrice: number;
  alertThreshold: number;
  trackStock: boolean;
  archivedAt: string | null;
  category: { id: string; name: string } | null;
  unit: { id: string; name: string; symbol: string; allowsDecimal: boolean } | null;
  stock: { quantity: number; averageCost: number; value: number };
  stockStatus: StockStatus;
  margin: { amount: number; rate: number | null };
}

export interface Movement {
  id: string;
  createdAt: string;
  typeLabel: string;
  quantity: number;
  balanceAfter: number;
  reason: string | null;
  createdBy: { id: string; fullName: string };
}

export const useProducts = (q: string, stockAlert: "" | "low" | "out") =>
  useList<Product>(["products", "list"], "/products", { q: q.trim() || undefined, stockAlert: stockAlert || undefined, status: "active" });

export const useProduct = (id: string) => useQuery({ queryKey: ["products", "detail", id], queryFn: ({ signal }) => api.request<Product>(`/products/${id}`, { signal }) });

export const useMovements = (productId: string, enabled: boolean) =>
  useQuery({
    queryKey: ["stock", "movements", productId],
    queryFn: ({ signal }) => api.request<Page<Movement>>(`/stock/movements?${qs({ productId, pageSize: 10 })}`, { signal }),
    enabled,
  });

/** Recherche exacte d'un code-barres scanné (ou d'une référence). */
export async function findByCode(code: string): Promise<Product[]> {
  const res = await api.request<Page<Product>>(`/products?${qs({ q: code, pageSize: 5, status: "active" })}`);
  const exact = res.items.filter((p) => p.barcode === code || p.reference.toLowerCase() === code.toLowerCase());
  return exact.length ? exact : res.items;
}

/** Image d'un produit : l'API renvoie un chemin (/api/v1/products/…/image), on le complète avec l'adresse du serveur. */
export const productImageUri = (imageUrl: string | null) => (imageUrl ? `${api.baseUrl.replace(/\/api\/v1$/, "")}${imageUrl}` : null);

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  balance: number;
  creditLimit: number;
  availableCredit: number;
  overLimit: boolean;
  archivedAt: string | null;
}

export interface BalanceEntry {
  id: string;
  createdAt: string;
  typeLabel: string;
  amount: number;
  balanceAfter: number;
  reason: string | null;
}

export const useCustomers = (q: string, balance: "" | "due" | "over_limit") =>
  useList<Customer, { summary: { totalDue: number; dueCount: number } }>(["partners", "customer", "list"], "/customers", { q: q.trim() || undefined, balance: balance || undefined, status: "active" });

export const useCustomer = (id: string) => useQuery({ queryKey: ["partners", "customer", "detail", id], queryFn: ({ signal }) => api.request<Customer>(`/customers/${id}`, { signal }) });

/** Création rapide d'un client (caisse, prestation). Droit « Créer un client ». */
export function useCreateCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; phone: string | null; allowDuplicatePhone?: boolean }) => api.request<Customer>("/customers", { method: "POST", body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["partners"] }),
  });
}

/** Règlement d'une créance (reçu REC-…, factures les plus anciennes d'abord). Droit « Enregistrer un encaissement ». */
export function useCustomerPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ customerId, ...body }: { customerId: string; amount: number; paymentMethodId: string; tendered?: number; reference: string | null }) =>
      api.request<Receipt>(`/customers/${customerId}/payments`, { method: "POST", body }),
    onSuccess: () => {
      for (const queryKey of [["partners"], ["sales"], ["cash"], ["dashboard"], ["services"]]) void qc.invalidateQueries({ queryKey });
    },
  });
}

export const useBalanceEntries = (id: string) =>
  useQuery({ queryKey: ["partners", "customer", "entries", id], queryFn: ({ signal }) => api.request<Page<BalanceEntry>>(`/customers/${id}/balance-entries?pageSize=15`, { signal }) });

// ---------------------------------------------------------------------------
// Ventes
// ---------------------------------------------------------------------------

export interface SaleListItem {
  id: string;
  number: string;
  createdAt: string;
  status: "COMPLETED" | "CANCELLED";
  statusLabel: string;
  paymentStatus: "UNPAID" | "PARTIAL" | "PAID";
  customer: { id: string; name: string } | null;
  seller: { id: string; fullName: string };
  itemsCount: number;
  total: number;
  paidAmount: number;
  due: number;
}

export interface Sale {
  id: string;
  number: string;
  createdAt: string;
  status: "COMPLETED" | "CANCELLED";
  statusLabel: string;
  paymentStatusLabel: string;
  customer: { id: string; name: string; phone: string | null } | null;
  seller: { id: string; fullName: string };
  cashRegister: string | null;
  items: {
    id: string;
    description: string;
    reference: string | null;
    unit: string | null;
    quantity: number;
    returnedQuantity: number;
    unitPrice: number;
    discountAmount: number;
    lineTotal: number;
    /** Ligne de prestation : fiche de suivi créée à la validation. */
    serviceOrder: { id: string; number: string; status: string } | null;
  }[];
  subtotal: number;
  discountTotal: number;
  vatTotal: number;
  total: number;
  returnedAmount: number;
  paidAmount: number;
  due: number;
  /** sale : à la vente ; receipt : règlement ultérieur ; refund : remboursement (négatif). */
  payments: { id: string; method: string; type: "sale" | "receipt" | "refund"; amount: number; reference: string | null; cancelled: boolean; createdAt: string }[];
  returns: { id: string; number: string; createdAt: string; reason: string; total: number }[];
  cancellation: { at: string; by: string; reason: string | null } | null;
  note: string | null;
}

export const useSales = (params: { q?: string; customerId?: string; sellerId?: string; paymentStatus?: string; from?: string; to?: string }, enabled = true) =>
  useList<SaleListItem, { summary: { total: number; paid: number; due: number } }>(["sales", "list"], "/sales", { ...params, q: params.q?.trim() || undefined }, enabled);

export const useSale = (id: string) => useQuery({ queryKey: ["sales", "detail", id], queryFn: ({ signal }) => api.request<Sale>(`/sales/${id}`, { signal }) });
