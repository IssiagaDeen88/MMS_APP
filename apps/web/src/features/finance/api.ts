import type { CreateExpenseInput, ExpenseStatus, FundTransferInput, MoneyAdjustmentInput, MoneyFlowKind } from "@micka/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Page } from "@/features/users/types";
import { api } from "@/lib/api-client";
import { uploadBinary } from "@/lib/api-files";

// ---------------------------------------------------------------------------
// Types (réponses de /api/v1/finance)
// ---------------------------------------------------------------------------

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
  sourceType: "sale" | "service_order" | "receipt" | "supplier_payment" | "expense" | "fund_transfer" | "money_movement" | "cash_session";
  sourceId: string;
  by: string;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  isActive: boolean;
  expensesCount: number;
}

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
  /** Validation ou rejet (reason : motif du rejet). */
  decision: { by: string; at: string | null; reason: string | null } | null;
  cancellation: { at: string; by: string; reason: string | null } | null;
  attachment: { fileName: string; mimeType: string; size: number } | null;
  canApprove: boolean;
  canCancel: boolean;
  canAttach: boolean;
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

export type FinanceParams = Record<string, string | number | undefined>;

export function financeQueryString(params: FinanceParams) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  return s.toString();
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

export const useTreasury = (period: { from?: string; to?: string }) =>
  useQuery({
    queryKey: ["finance", "treasury", period],
    queryFn: ({ signal }) => api.request<Treasury>(`/finance/treasury?${financeQueryString(period)}`, { signal }),
    placeholderData: keepPreviousData,
  });

export const useJournal = (params: FinanceParams) =>
  useQuery({
    queryKey: ["finance", "journal", params],
    queryFn: ({ signal }) => api.request<Page<JournalEntry> & { summary: { received: number; paid: number } }>(`/finance/journal?${financeQueryString(params)}`, { signal }),
    placeholderData: keepPreviousData,
  });

export const useFinanceMethods = () =>
  useQuery({
    queryKey: ["finance", "methods"],
    queryFn: ({ signal }) => api.request<FinanceMethod[]>("/finance/payment-methods", { signal }),
    staleTime: 60_000,
  });

export const useExpenseCategories = () =>
  useQuery({ queryKey: ["finance", "expense-categories"], queryFn: ({ signal }) => api.request<ExpenseCategory[]>("/finance/expense-categories", { signal }) });

export const useExpenses = (params: FinanceParams, enabled = true) =>
  useQuery({
    queryKey: ["finance", "expenses", params],
    queryFn: ({ signal }) =>
      api.request<Page<Expense> & { summary: { paid: number; pendingCount: number; pendingTotal: number } }>(`/finance/expenses?${financeQueryString(params)}`, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });

export const useExpense = (id: string | null) =>
  useQuery({
    queryKey: ["finance", "expense", id],
    queryFn: ({ signal }) => api.request<Expense>(`/finance/expenses/${id}`, { signal }),
    enabled: !!id,
  });

export const useTransfers = (params: FinanceParams) =>
  useQuery({
    queryKey: ["finance", "transfers", params],
    queryFn: ({ signal }) => api.request<Page<FundTransfer>>(`/finance/transfers?${financeQueryString(params)}`, { signal }),
    placeholderData: keepPreviousData,
  });

// ---------------------------------------------------------------------------
// Écriture : chaque opération rafraîchit les finances et la caisse (attendu de la session).
// ---------------------------------------------------------------------------

function useInvalidate() {
  const qc = useQueryClient();
  return () => Promise.all([["finance"], ["cash"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
}

export function useFinanceActions() {
  const invalidate = useInvalidate();
  const m = <V, R>(fn: (v: V) => Promise<R>) => useMutation({ mutationFn: fn, onSuccess: invalidate });
  return {
    adjust: m((body: MoneyAdjustmentInput) => api.request<unknown>("/finance/adjustments", { method: "POST", body })),
    transfer: m((body: FundTransferInput) => api.request<FundTransfer>("/finance/transfers", { method: "POST", body })),
    cancelTransfer: m(({ id, reason }: { id: string; reason: string }) => api.request<FundTransfer>(`/finance/transfers/${id}/cancel`, { method: "POST", body: { reason } })),
    createExpense: m((body: CreateExpenseInput) => api.request<Expense>("/finance/expenses", { method: "POST", body })),
    approveExpense: m((id: string) => api.request<Expense>(`/finance/expenses/${id}/approve`, { method: "POST" })),
    rejectExpense: m(({ id, reason }: { id: string; reason: string }) => api.request<Expense>(`/finance/expenses/${id}/reject`, { method: "POST", body: { reason } })),
    cancelExpense: m(({ id, reason }: { id: string; reason: string }) => api.request<Expense>(`/finance/expenses/${id}/cancel`, { method: "POST", body: { reason } })),
    attach: m(({ id, file }: { id: string; file: File }) =>
      uploadBinary<Expense>(`/finance/expenses/${id}/attachment`, file, "Envoi du justificatif impossible.", { "X-File-Name": encodeURIComponent(file.name) }),
    ),
    createCategory: m((name: string) => api.request<ExpenseCategory>("/finance/expense-categories", { method: "POST", body: { name } })),
    updateCategory: m(({ id, ...body }: { id: string; name?: string; isActive?: boolean }) => api.request<ExpenseCategory>(`/finance/expense-categories/${id}`, { method: "PATCH", body })),
  };
}
