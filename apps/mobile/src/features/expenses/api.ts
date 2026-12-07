import type { CreateExpenseInput, ExpenseStatus } from "@micka/shared";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Href } from "expo-router";
import type { Page } from "@/features/data";
import { api } from "@/lib/api-client";

/**
 * Dépenses : mêmes routes et mêmes règles que le Web.
 * - « Enregistrer une dépense » : jusqu'au seuil fixé par l'administrateur, la dépense est payée aussitôt
 *   (l'argent sort de la caisse ouverte de l'auteur) ; au-delà, elle attend la validation d'un responsable.
 * - Sans « Consulter les finances », on ne voit que ses propres dépenses (filtré par le serveur).
 * - Le serveur indique dans chaque dépense les actions permises (canApprove, canCancel).
 */

export interface Expense {
  id: string;
  number: string;
  status: ExpenseStatus;
  statusLabel: string;
  category: { id: string; name: string };
  paymentMethodId: string;
  method: string;
  amount: number;
  description: string;
  expenseDate: string;
  reference: string | null;
  paidAt: string | null;
  cashRegister: string | null;
  createdAt: string;
  createdBy: string;
  decision: { by: string; at: string; reason: string | null } | null;
  cancellation: { at: string; by: string; reason: string | null } | null;
  attachment: { fileName: string; mimeType: string; size: number } | null;
  canApprove: boolean;
  canCancel: boolean;
  canAttach: boolean;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  isActive: boolean;
}

export interface ExpenseMethod {
  id: string;
  name: string;
  kind: "CASH" | "MOBILE_MONEY" | "BANK_TRANSFER" | "CHEQUE" | "OTHER";
  requiresReference: boolean;
}

/** Liste des dépenses. Les types générés par Expo Router ne connaissent que « /depenses/index » pour ce dossier. */
export const EXPENSES_HREF = "/depenses" as Href;

export type ExpenseFilter = "" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED";

export const STATUS_TONE: Record<ExpenseStatus, "success" | "warning" | "danger" | "muted"> = {
  PENDING_APPROVAL: "warning",
  APPROVED: "success",
  REJECTED: "danger",
  CANCELLED: "muted",
};

const qs = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  return s.toString();
};

export const useExpenses = (params: { q: string; status: ExpenseFilter }) =>
  useInfiniteQuery({
    queryKey: ["expenses", "list", params],
    queryFn: ({ signal, pageParam }) =>
      api.request<Page<Expense> & { summary: { paid: number; pendingCount: number; pendingTotal: number } }>(
        `/finance/expenses?${qs({ q: params.q.trim() || undefined, status: params.status || undefined, page: pageParam, pageSize: 20 })}`,
        { signal },
      ),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pageCount ? last.page + 1 : undefined),
  });

export const useExpense = (id: string) => useQuery({ queryKey: ["expenses", "detail", id], queryFn: ({ signal }) => api.request<Expense>(`/finance/expenses/${id}`, { signal }) });

export const useExpenseCategories = () =>
  useQuery({
    queryKey: ["expenses", "categories"],
    queryFn: ({ signal }) => api.request<ExpenseCategory[]>("/finance/expense-categories", { signal }),
    select: (rows) => rows.filter((c) => c.isActive),
    staleTime: 5 * 60_000,
  });

export const useExpenseMethods = () =>
  useQuery({ queryKey: ["expenses", "methods"], queryFn: ({ signal }) => api.request<ExpenseMethod[]>("/finance/payment-methods", { signal }), staleTime: 5 * 60_000 });

export function useExpenseActions() {
  const qc = useQueryClient();
  const refresh = (expense: Expense) => {
    qc.setQueryData(["expenses", "detail", expense.id], expense);
    // L'argent sorti change les soldes, la caisse et le tableau de bord.
    for (const queryKey of [["expenses", "list"], ["cash"], ["dashboard"], ["notifications"]]) void qc.invalidateQueries({ queryKey });
  };
  return {
    create: useMutation({ mutationFn: (body: CreateExpenseInput) => api.request<Expense>("/finance/expenses", { method: "POST", body }), onSuccess: refresh }),
    approve: useMutation({ mutationFn: (id: string) => api.request<Expense>(`/finance/expenses/${id}/approve`, { method: "POST" }), onSuccess: refresh }),
    reject: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) => api.request<Expense>(`/finance/expenses/${id}/reject`, { method: "POST", body: { reason } }),
      onSuccess: refresh,
    }),
    cancel: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) => api.request<Expense>(`/finance/expenses/${id}/cancel`, { method: "POST", body: { reason } }),
      onSuccess: refresh,
    }),
  };
}
