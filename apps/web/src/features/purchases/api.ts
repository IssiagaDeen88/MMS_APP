import type {
  CreateGoodsReceiptInput,
  CreatePurchaseOrderInput,
  CreateSupplierInvoiceInput,
  PurchaseOrderStatus,
  SupplierInvoiceStatus,
  SupplierPaymentInput,
  SupplierReturnInput,
  UpdatePurchaseOrderInput,
} from "@micka/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Page } from "@/features/users/types";
import { api } from "@/lib/api-client";

// ---------------------------------------------------------------------------
// Types (réponses de l'API /api/v1/purchase-orders, /goods-receipts, /supplier-…)
// ---------------------------------------------------------------------------

export interface PurchaseCompany {
  name: string;
  legalName: string | null;
  nif: string | null;
  rccm: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  logoUrl: string | null;
  invoiceFooter: string | null;
}

export interface SupplierRef {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  contactName: string | null;
}

export interface LineProduct {
  id: string;
  name: string;
  reference: string;
  unit: string | null;
  allowsDecimal: boolean;
}

export interface PurchaseOrder {
  id: string;
  number: string;
  status: PurchaseOrderStatus;
  statusLabel: string;
  supplier: SupplierRef;
  expectedAt: string | null;
  orderedAt: string | null;
  note: string | null;
  total: number;
  createdAt: string;
  createdBy: string;
  orderedBy: string | null;
  closure: { at: string; by: string; reason: string | null } | null;
  cancellation: { at: string; by: string; reason: string | null } | null;
  items: { id: string; product: LineProduct; quantity: number; unitCost: number; lineTotal: number; receivedQuantity: number; remainingQuantity: number }[];
  receipts: { id: string; number: string; receivedAt: string; total: number }[];
  canEdit: boolean;
  canOrder: boolean;
  canReceive: boolean;
  canCancel: boolean;
  canClose: boolean;
  company: PurchaseCompany;
}

export interface PurchaseOrderListItem {
  id: string;
  number: string;
  status: PurchaseOrderStatus;
  statusLabel: string;
  supplier: { id: string; name: string };
  total: number;
  itemsCount: number;
  receiptsCount: number;
  expectedAt: string | null;
  orderedAt: string | null;
  createdAt: string;
}

export interface GoodsReceipt {
  id: string;
  number: string;
  receivedAt: string;
  createdAt: string;
  createdBy: string;
  note: string | null;
  supplier: SupplierRef;
  purchaseOrder: { id: string; number: string } | null;
  items: {
    id: string;
    purchaseOrderItemId: string | null;
    product: LineProduct;
    quantity: number;
    unitCost: number;
    lineTotal: number;
    returnedQuantity: number;
    returnableQuantity: number;
  }[];
  total: number;
  returnedAmount: number;
  netTotal: number;
  invoices: { id: string; number: string; reference: string | null; invoiceDate: string; amount: number; due: number; status: SupplierInvoiceStatus; statusLabel: string }[];
  returns: { id: string; createdAt: string; createdBy: string; reason: string; amount: number; items: { product: string; quantity: number; amount: number }[] }[];
  canReturn: boolean;
  canInvoice: boolean;
  company: PurchaseCompany;
}

export interface GoodsReceiptListItem {
  id: string;
  number: string;
  receivedAt: string;
  supplier: { id: string; name: string };
  purchaseOrder: { id: string; number: string } | null;
  itemsCount: number;
  total: number;
  returnedAmount: number;
  netTotal: number;
  invoiced: boolean;
}

export interface SupplierReturnListItem {
  id: string;
  createdAt: string;
  supplier: { id: string; name: string };
  goodsReceipt: { id: string; number: string };
  reason: string;
  amount: number;
  itemsCount: number;
  createdBy: string;
}

export interface SupplierInvoiceListItem {
  id: string;
  /** Numéro automatique (FF-2026-000001). */
  number: string;
  /** Numéro porté par la facture papier du fournisseur (facultatif). */
  reference: string | null;
  invoiceDate: string;
  dueDate: string | null;
  amount: number;
  returnedAmount: number;
  paidAmount: number;
  due: number;
  status: SupplierInvoiceStatus;
  statusLabel: string;
  overdue: boolean;
  createdAt: string;
  supplier: { id: string; name: string };
  goodsReceipt: { id: string; number: string } | null;
}

export interface SupplierInvoice extends Omit<SupplierInvoiceListItem, "supplier" | "goodsReceipt"> {
  note: string | null;
  createdBy: string;
  supplier: { id: string; name: string; phone: string | null; balance: number };
  goodsReceipt: { id: string; number: string; receivedAt: string; netTotal: number } | null;
  cancellation: { at: string; by: string; reason: string | null } | null;
  payments: { id: string; groupId: string; paidAt: string; amount: number; method: string; reference: string | null; by: string; cancelled: boolean }[];
  canPay: boolean;
  canCancel: boolean;
}

export interface SupplierPayment {
  id: string;
  paidAt: string;
  supplier: { id: string; name: string; phone: string | null; balance: number };
  method: string;
  paymentMethodId: string;
  reference: string | null;
  note: string | null;
  amount: number;
  allocations: { invoiceId: string | null; number: string | null; reference: string | null; amount: number }[];
  cashSession: { id: string; cashRegister: string; open: boolean } | null;
  createdBy: string;
  cancellation: { at: string; by: string; reason: string | null } | null;
  canCancel: boolean;
}

export interface SupplierPaymentListItem {
  id: string;
  paidAt: string;
  supplier: { id: string; name: string };
  method: string;
  reference: string | null;
  amount: number;
  invoices: string[];
  inCashSession: boolean;
  createdBy: string;
  cancelled: boolean;
}

export interface LookupProduct {
  id: string;
  name: string;
  reference: string;
  purchasePrice: number;
  unit: string | null;
  allowsDecimal: boolean;
  stock: number;
}

export type RestockState = "tous" | "rupture" | "faible";

/** Produit en rupture ou sous son seuil d'alerte (bouton « Voir les produits en rupture »). */
export interface RestockItem {
  id: string;
  name: string;
  reference: string;
  unit: string | null;
  allowsDecimal: boolean;
  state: "out" | "low";
  stock: number;
  threshold: number;
  suggestedQuantity: number | null;
  unitCost: number | null;
  lastSupplier: { id: string; name: string } | null;
}

export interface LookupSupplier {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  paymentTerms: string | null;
}

export interface LookupPaymentMethod {
  id: string;
  name: string;
  kind: "CASH" | "MOBILE_MONEY" | "BANK_TRANSFER" | "CHEQUE" | "OTHER";
  requiresReference: boolean;
}

/** Filtres des listes, tels qu'envoyés à l'API. */
export type PurchaseListParams = Record<string, string | number | undefined>;

export function purchaseQueryString(params: PurchaseListParams) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  return s.toString();
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

const list = <T, S>(key: string, path: string) =>
  function useList(params: PurchaseListParams, enabled = true) {
    return useQuery({
      queryKey: ["purchases", key, params],
      queryFn: ({ signal }) => api.request<Page<T> & { summary: S }>(`${path}?${purchaseQueryString(params)}`, { signal }),
      placeholderData: keepPreviousData,
      enabled,
    });
  };

export const usePurchaseOrders = list<PurchaseOrderListItem, { pendingCount: number; pendingTotal: number }>("orders", "/purchase-orders");
export const useGoodsReceipts = list<GoodsReceiptListItem, { total: number; returned: number }>("receipts", "/goods-receipts");
export const useSupplierReturns = list<SupplierReturnListItem, { total: number }>("returns", "/supplier-returns");
export const useSupplierInvoices = list<SupplierInvoiceListItem, { openCount: number; due: number }>("invoices", "/supplier-invoices");
export const useSupplierPayments = list<SupplierPaymentListItem, { total: number }>("payments", "/supplier-payments");

const detail = <T,>(key: string, path: string) =>
  function useDetail(id: string | undefined) {
    return useQuery({
      queryKey: ["purchases", key, "detail", id],
      queryFn: ({ signal }) => api.request<T>(`${path}/${id}`, { signal }),
      enabled: !!id,
    });
  };

export const usePurchaseOrder = detail<PurchaseOrder>("orders", "/purchase-orders");
export const useGoodsReceipt = detail<GoodsReceipt>("receipts", "/goods-receipts");
export const useSupplierInvoice = detail<SupplierInvoice>("invoices", "/supplier-invoices");
export const useSupplierPayment = detail<SupplierPayment>("payments", "/supplier-payments");

export const useProductLookup = (q: string, enabled = true) =>
  useQuery({
    queryKey: ["purchases", "lookup", "products", q],
    queryFn: ({ signal }) => api.request<LookupProduct[]>(`/purchases/lookup/products?q=${encodeURIComponent(q)}`, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });

export const useRestockSuggestions = (etat: RestockState, supplierId: string | null, enabled = true) =>
  useQuery({
    queryKey: ["purchases", "lookup", "restock", etat, supplierId],
    queryFn: ({ signal }) =>
      api.request<{ items: RestockItem[]; truncated: boolean }>(
        `/purchases/lookup/restock?etat=${etat}${supplierId ? `&supplierId=${encodeURIComponent(supplierId)}` : ""}`,
        { signal },
      ),
    placeholderData: keepPreviousData,
    enabled,
  });

export const useSupplierLookup =(q: string, enabled = true) =>
  useQuery({
    queryKey: ["purchases", "lookup", "suppliers", q],
    queryFn: ({ signal }) => api.request<LookupSupplier[]>(`/purchases/lookup/suppliers?q=${encodeURIComponent(q)}`, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });

export const usePaymentMethodLookup = () =>
  useQuery({
    queryKey: ["purchases", "lookup", "payment-methods"],
    queryFn: ({ signal }) => api.request<LookupPaymentMethod[]>("/purchases/lookup/payment-methods", { signal }),
    staleTime: 60_000,
  });

// ---------------------------------------------------------------------------
// Écriture : chaque opération rafraîchit les achats, le stock, les fiches fournisseurs et la caisse.
// ---------------------------------------------------------------------------

function useInvalidate() {
  const qc = useQueryClient();
  return () => Promise.all([["purchases"], ["products"], ["stock"], ["partners"], ["cash"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
}

export function usePurchaseOrderActions() {
  const invalidate = useInvalidate();
  const m = <V,>(fn: (v: V) => Promise<PurchaseOrder>) => useMutation({ mutationFn: fn, onSuccess: invalidate });
  return {
    create: m((body: CreatePurchaseOrderInput) => api.request<PurchaseOrder>("/purchase-orders", { method: "POST", body })),
    update: m(({ id, ...body }: UpdatePurchaseOrderInput & { id: string }) => api.request<PurchaseOrder>(`/purchase-orders/${id}`, { method: "PATCH", body })),
    place: m((id: string) => api.request<PurchaseOrder>(`/purchase-orders/${id}/order`, { method: "POST" })),
    cancel: m(({ id, reason }: { id: string; reason: string }) => api.request<PurchaseOrder>(`/purchase-orders/${id}/cancel`, { method: "POST", body: { reason } })),
    close: m(({ id, reason }: { id: string; reason: string }) => api.request<PurchaseOrder>(`/purchase-orders/${id}/close`, { method: "POST", body: { reason } })),
  };
}

export function useGoodsReceiptActions() {
  const invalidate = useInvalidate();
  return {
    create: useMutation({
      mutationFn: (body: CreateGoodsReceiptInput) => api.request<GoodsReceipt>("/goods-receipts", { method: "POST", body }),
      onSuccess: invalidate,
    }),
    createReturn: useMutation({
      mutationFn: ({ id, ...body }: SupplierReturnInput & { id: string }) => api.request<GoodsReceipt>(`/goods-receipts/${id}/returns`, { method: "POST", body }),
      onSuccess: invalidate,
    }),
  };
}

export function useSupplierInvoiceActions() {
  const invalidate = useInvalidate();
  return {
    create: useMutation({
      mutationFn: (body: CreateSupplierInvoiceInput) => api.request<SupplierInvoice>("/supplier-invoices", { method: "POST", body }),
      onSuccess: invalidate,
    }),
    cancel: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) => api.request<SupplierInvoice>(`/supplier-invoices/${id}/cancel`, { method: "POST", body: { reason } }),
      onSuccess: invalidate,
    }),
  };
}

export function useSupplierPaymentActions() {
  const invalidate = useInvalidate();
  return {
    pay: useMutation({
      mutationFn: (body: SupplierPaymentInput) => api.request<SupplierPayment>("/supplier-payments", { method: "POST", body }),
      onSuccess: invalidate,
    }),
    cancel: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) => api.request<SupplierPayment>(`/supplier-payments/${id}/cancel`, { method: "POST", body: { reason } }),
      onSuccess: invalidate,
    }),
  };
}
