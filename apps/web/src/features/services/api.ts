import type { CancelServiceOrderInput, CreateServiceOrderInput, ServiceInput, ServiceOrderStatus, ServicePaymentInput, UpdateServiceOrderInput } from "@micka/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReceiptDoc } from "@/features/sales/api";
import type { Page } from "@/features/users/types";
import { api } from "@/lib/api-client";

// ---------------------------------------------------------------------------
// Types (réponses de /api/v1/service-categories, /api/v1/services, /api/v1/service-orders)
// ---------------------------------------------------------------------------

export interface ServiceCategory {
  id: string;
  name: string;
  isActive: boolean;
  servicesCount: number;
}

export interface Service {
  id: string;
  name: string;
  description: string | null;
  price: number;
  isActive: boolean;
  category: { id: string; name: string } | null;
  ordersCount: number;
}

export interface ServiceOrderListItem {
  id: string;
  number: string;
  status: ServiceOrderStatus;
  statusLabel: string;
  service: { id: string; name: string };
  customer: { id: string; name: string } | null;
  assignedTo: { id: string; fullName: string } | null;
  description: string | null;
  total: number;
  paidAmount: number;
  due: number;
  dueAt: string | null;
  late: boolean;
  createdAt: string;
}

export interface ServiceOrder {
  id: string;
  number: string;
  status: ServiceOrderStatus;
  statusLabel: string;
  service: { id: string; name: string; category: string | null };
  customer: { id: string; name: string; phone: string | null; address: string | null; balance: number } | null;
  assignedTo: { id: string; fullName: string } | null;
  description: string | null;
  price: number;
  discount: number;
  total: number;
  paidAmount: number;
  due: number;
  creditAmount: number;
  dueAt: string | null;
  late: boolean;
  deliveredAt: string | null;
  createdAt: string;
  createdBy: string;
  cancellation: { at: string; by: string; reason: string | null } | null;
  /** Prestation vendue en caisse : facture qui la règle (prix, client et annulation s'y gèrent). */
  sale: { id: string; number: string } | null;
  history: { id: string; from: ServiceOrderStatus | null; to: ServiceOrderStatus; toLabel: string; note: string | null; by: string; at: string }[];
  payments: { id: string; amount: number; method: string; reference: string | null; receiptNumber: string | null; type: "payment" | "refund"; by: string; createdAt: string; cancelled: boolean }[];
  nextStatuses: ServiceOrderStatus[];
  canEdit: boolean;
  /** Prix, remise et client modifiables (non pour une prestation vendue en caisse). */
  canEditPrice: boolean;
  canAssign: boolean;
  canPay: boolean;
  canCancel: boolean;
  canDeliverOnCredit: boolean;
  company: {
    name: string;
    legalName: string | null;
    nif: string | null;
    rccm: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    logoUrl: string | null;
    invoiceFooter: string | null;
    receiptFooter: string | null;
  };
}

export type ServiceListParams = Record<string, string | number | undefined>;

export function serviceQueryString(params: ServiceListParams) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  return s.toString();
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

export const useServiceCategories = () =>
  useQuery({ queryKey: ["services", "categories"], queryFn: ({ signal }) => api.request<ServiceCategory[]>("/service-categories", { signal }) });

export const useServices = (params: { q?: string; categoryId?: string; status?: "active" | "all" } = {}) =>
  useQuery({
    queryKey: ["services", "catalog", params],
    queryFn: ({ signal }) => api.request<Service[]>(`/services?${serviceQueryString(params)}`, { signal }),
    placeholderData: keepPreviousData,
  });

export const useServiceOrders = (params: ServiceListParams, enabled = true) =>
  useQuery({
    queryKey: ["services", "orders", params],
    queryFn: ({ signal }) =>
      api.request<Page<ServiceOrderListItem> & { summary: { pending: number; inProgress: number; done: number; late: number } }>(`/service-orders?${serviceQueryString(params)}`, {
        signal,
      }),
    placeholderData: keepPreviousData,
    enabled,
  });

export const useServiceOrder = (id: string) =>
  useQuery({ queryKey: ["services", "orders", "detail", id], queryFn: ({ signal }) => api.request<ServiceOrder>(`/service-orders/${id}`, { signal }) });

export const useAssignees = () =>
  useQuery({
    queryKey: ["services", "assignees"],
    queryFn: ({ signal }) => api.request<{ id: string; fullName: string }[]>("/service-orders/assignees", { signal }),
    staleTime: 60_000,
  });

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------

function useInvalidate() {
  const qc = useQueryClient();
  return () => Promise.all([["services"], ["cash"], ["partners"], ["sales"], ["receipts"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
}

export function useCatalogActions() {
  const invalidate = useInvalidate();
  return {
    createCategory: useMutation({
      mutationFn: (name: string) => api.request<ServiceCategory>("/service-categories", { method: "POST", body: { name } }),
      onSuccess: invalidate,
    }),
    updateCategory: useMutation({
      mutationFn: ({ id, ...body }: { id: string; name?: string; isActive?: boolean }) => api.request<ServiceCategory>(`/service-categories/${id}`, { method: "PATCH", body }),
      onSuccess: invalidate,
    }),
    createService: useMutation({
      mutationFn: (body: ServiceInput) => api.request<Service>("/services", { method: "POST", body }),
      onSuccess: invalidate,
    }),
    updateService: useMutation({
      mutationFn: ({ id, ...body }: Partial<ServiceInput> & { id: string; isActive?: boolean }) => api.request<Service>(`/services/${id}`, { method: "PATCH", body }),
      onSuccess: invalidate,
    }),
  };
}

export function useServiceOrderActions() {
  const invalidate = useInvalidate();
  const m = <V,>(fn: (v: V) => Promise<ServiceOrder>) => useMutation({ mutationFn: fn, onSuccess: invalidate });
  return {
    create: m((body: CreateServiceOrderInput) => api.request<ServiceOrder>("/service-orders", { method: "POST", body })),
    update: m(({ id, ...body }: UpdateServiceOrderInput & { id: string }) => api.request<ServiceOrder>(`/service-orders/${id}`, { method: "PATCH", body })),
    assign: m(({ id, assignedToId }: { id: string; assignedToId: string | null }) => api.request<ServiceOrder>(`/service-orders/${id}/assign`, { method: "POST", body: { assignedToId } })),
    status: m(({ id, ...body }: { id: string; status: ServiceOrderStatus; note?: string | null }) => api.request<ServiceOrder>(`/service-orders/${id}/status`, { method: "POST", body })),
    cancel: m(({ id, ...body }: CancelServiceOrderInput & { id: string }) => api.request<ServiceOrder>(`/service-orders/${id}/cancel`, { method: "POST", body })),
    pay: useMutation({
      mutationFn: ({ id, ...body }: ServicePaymentInput & { id: string }) => api.request<ReceiptDoc>(`/service-orders/${id}/payments`, { method: "POST", body }),
      onSuccess: invalidate,
    }),
  };
}
