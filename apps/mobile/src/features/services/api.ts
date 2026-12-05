import type { CreateServiceOrderInput, ServiceOrderStatus, ServicePaymentInput } from "@micka/shared";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { Page } from "@/features/data";
import type { Receipt } from "@/features/sales/payment-sheet";

/**
 * Prestations (étape 4b) : liste, fiche, création, statut, attribution, acompte ou solde.
 * Mêmes routes et mêmes réponses que le Web ; le serveur indique dans la fiche les actions permises
 * (nextStatuses, canAssign, canPay…) selon les droits et l'état de la prestation.
 */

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

export interface ServiceOrder extends Omit<ServiceOrderListItem, "service" | "customer"> {
  service: { id: string; name: string; category: string | null };
  customer: { id: string; name: string; phone: string | null; balance: number } | null;
  price: number;
  discount: number;
  creditAmount: number;
  deliveredAt: string | null;
  createdBy: string;
  cancellation: { at: string; by: string; reason: string | null } | null;
  history: { id: string; from: ServiceOrderStatus | null; to: ServiceOrderStatus; toLabel: string; note: string | null; by: string; at: string }[];
  payments: { id: string; amount: number; method: string; reference: string | null; receiptNumber: string; type: "payment" | "refund"; by: string; createdAt: string; cancelled: boolean }[];
  nextStatuses: ServiceOrderStatus[];
  canEdit: boolean;
  canAssign: boolean;
  canPay: boolean;
  canCancel: boolean;
  canDeliverOnCredit: boolean;
}

export interface ServiceItem {
  id: string;
  name: string;
  description: string | null;
  price: number;
  isActive: boolean;
  category: { id: string; name: string } | null;
}

export interface Assignee {
  id: string;
  fullName: string;
}

export type OrderState = "" | "open" | "late" | "unpaid";

const qs = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  return s.toString();
};

export const useServiceOrders = (params: { q: string; state: OrderState; mine: boolean }, enabled = true) =>
  useInfiniteQuery({
    queryKey: ["services", "orders", params],
    queryFn: ({ signal, pageParam }) =>
      api.request<Page<ServiceOrderListItem> & { summary: { pending: number; inProgress: number; done: number; late: number } }>(
        `/service-orders?${qs({ q: params.q.trim() || undefined, state: params.state || undefined, assignedToId: params.mine ? "me" : undefined, page: pageParam, pageSize: 20 })}`,
        { signal },
      ),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pageCount ? last.page + 1 : undefined),
    enabled,
  });

export const useServiceOrder = (id: string) =>
  useQuery({ queryKey: ["services", "order", id], queryFn: ({ signal }) => api.request<ServiceOrder>(`/service-orders/${id}`, { signal }) });

export const useServiceCatalog = (q: string) =>
  useQuery({ queryKey: ["services", "catalog", q], queryFn: ({ signal }) => api.request<ServiceItem[]>(`/services?${qs({ q: q.trim() || undefined })}`, { signal }) });

export const useAssignees = (enabled: boolean) =>
  useQuery({ queryKey: ["services", "assignees"], queryFn: ({ signal }) => api.request<Assignee[]>("/service-orders/assignees", { signal }), enabled, staleTime: 5 * 60_000 });

export function useServiceOrderActions() {
  const qc = useQueryClient();
  const refresh = (order?: ServiceOrder) => {
    if (order) qc.setQueryData(["services", "order", order.id], order);
    void qc.invalidateQueries({ queryKey: ["services", "orders"] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  return {
    create: useMutation({
      mutationFn: (body: CreateServiceOrderInput) => api.request<ServiceOrder>("/service-orders", { method: "POST", body }),
      onSuccess: refresh,
    }),
    setStatus: useMutation({
      mutationFn: ({ id, status }: { id: string; status: Exclude<ServiceOrderStatus, "CANCELLED"> }) =>
        api.request<ServiceOrder>(`/service-orders/${id}/status`, { method: "POST", body: { status } }),
      onSuccess: (order) => {
        refresh(order);
        // Livraison à crédit : le solde du client change.
        void qc.invalidateQueries({ queryKey: ["partners"] });
      },
    }),
    assign: useMutation({
      mutationFn: ({ id, assignedToId }: { id: string; assignedToId: string | null }) =>
        api.request<ServiceOrder>(`/service-orders/${id}/assign`, { method: "POST", body: { assignedToId } }),
      onSuccess: refresh,
    }),
    pay: useMutation({
      mutationFn: ({ id, ...body }: ServicePaymentInput & { id: string }) => api.request<Receipt>(`/service-orders/${id}/payments`, { method: "POST", body }),
      onSuccess: (_r, { id }) => {
        for (const queryKey of [["services"], ["cash"], ["partners"], ["dashboard"]]) void qc.invalidateQueries({ queryKey });
        void qc.invalidateQueries({ queryKey: ["services", "order", id] });
      },
    }),
  };
}

/** Date du téléphone au format de l'API (AAAA-MM-JJ), décalée de `days` jours. */
export function isoDate(days = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** « 2026-12-05… » → « 05/12/2026 ». */
export const formatDay = (value: string) => value.slice(0, 10).split("-").reverse().join("/");

export const STATUS_TONE: Record<ServiceOrderStatus, "success" | "warning" | "danger" | "muted"> = {
  PENDING: "warning",
  IN_PROGRESS: "warning",
  DONE: "success",
  DELIVERED: "muted",
  CANCELLED: "danger",
};
