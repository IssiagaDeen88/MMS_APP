import type { DocumentType, PaymentMethodKind } from "@micka/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/features/auth/auth-context";
import { api } from "@/lib/api-client";

// ---------------------------------------------------------------------------
// Types des réponses de l'API
// ---------------------------------------------------------------------------

export interface Settings {
  id: string;
  name: string;
  legalName: string | null;
  nif: string | null;
  rccm: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  logoUrl: string | null;
  currency: string;
  timezone: string;
  vatEnabled: boolean;
  vatRate: number;
  invoiceFooter: string | null;
  receiptFooter: string | null;
  allowNegativeStock: boolean;
  defaultMaxDiscountPct: number;
  expenseApprovalThreshold: number;
  defaultAlertThreshold: number;
  cashDifferenceAlert: number;
  cancellationAlertCount: number;
  updatedAt: string;
}

export interface NumberingRow {
  type: DocumentType;
  label: string;
  prefix: string;
  padding: number;
  resetYearly: boolean;
  issued: number;
  nextNumber: string;
}

export interface PaymentMethod {
  id: string;
  name: string;
  kind: PaymentMethodKind;
  requiresReference: boolean;
  isActive: boolean;
  sortOrder: number;
  inUse: boolean;
}

export interface BranchInfo {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  isActive: boolean;
}

export interface CashRegister {
  id: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  branch: { id: string; name: string };
  sessionsCount: number;
  /** Employés autorisés à ouvrir la caisse (l'administrateur les ouvre toutes). */
  users: { id: string; fullName: string }[];
}

export interface AssignableUser {
  id: string;
  fullName: string;
  username: string;
}

const keys = {
  settings: ["settings"] as const,
  numbering: ["settings", "numbering"] as const,
  paymentMethods: ["payment-methods"] as const,
  branches: ["branches"] as const,
  registers: ["cash-registers"] as const,
  assignableUsers: ["cash-registers", "assignable-users"] as const,
};

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

export const useSettings = () =>
  useQuery({ queryKey: keys.settings, queryFn: ({ signal }) => api.request<Settings>("/settings", { signal }) });

export const useNumbering = () =>
  useQuery({ queryKey: keys.numbering, queryFn: ({ signal }) => api.request<NumberingRow[]>("/settings/numbering", { signal }) });

export const usePaymentMethods = () =>
  useQuery({ queryKey: keys.paymentMethods, queryFn: ({ signal }) => api.request<PaymentMethod[]>("/payment-methods", { signal }) });

export const useBranchList = () =>
  useQuery({ queryKey: keys.branches, queryFn: ({ signal }) => api.request<BranchInfo[]>("/branches", { signal }) });

export const useCashRegisters = () =>
  useQuery({ queryKey: keys.registers, queryFn: ({ signal }) => api.request<CashRegister[]>("/cash-registers", { signal }) });

/** Employés à qui attribuer une caisse (administrateur). */
export const useAssignableUsers = () =>
  useQuery({ queryKey: keys.assignableUsers, queryFn: ({ signal }) => api.request<AssignableUser[]>("/cash-registers/assignable-users", { signal }) });

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------

/** Après un changement d'identité ou de logo, le menu (via /me) est mis à jour. */
export function useUpdateSettings() {
  const queryClient = useQueryClient();
  const { reloadMe } = useAuth();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.request<Settings>("/settings", { method: "PATCH", body }),
    onSuccess: async (data) => {
      queryClient.setQueryData(keys.settings, data);
      await reloadMe();
    },
  });
}

/** Envoi du logo : le fichier brut est envoyé tel quel (pas de JSON). */
export function useUploadLogo() {
  const queryClient = useQueryClient();
  const { reloadMe } = useAuth();
  return useMutation({
    mutationFn: async (file: File) => {
      const token = api.getAccessToken();
      const send = (bearer: string | null) =>
        fetch("/api/v1/settings/logo", {
          method: "PUT",
          headers: { "Content-Type": file.type || "application/octet-stream", ...(bearer && { Authorization: `Bearer ${bearer}` }) },
          body: file,
          credentials: "include",
        });
      let res = await send(token);
      // Jeton expiré : on le renouvelle une fois, puis on réessaie.
      if (res.status === 401 && (await api.refreshSession())) res = await send(api.getAccessToken());
      const data = (await res.json()) as Settings & { error?: { message: string } };
      if (!res.ok) throw new Error(data.error?.message ?? "Envoi du logo impossible.");
      return data;
    },
    onSuccess: async (data) => {
      queryClient.setQueryData(keys.settings, data);
      await reloadMe();
    },
  });
}

export function useRemoveLogo() {
  const queryClient = useQueryClient();
  const { reloadMe } = useAuth();
  return useMutation({
    mutationFn: () => api.request<Settings>("/settings/logo", { method: "DELETE" }),
    onSuccess: async (data) => {
      queryClient.setQueryData(keys.settings, data);
      await reloadMe();
    },
  });
}

export function useUpdateNumbering() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (formats: { type: DocumentType; prefix: string; padding: number; resetYearly: boolean }[]) =>
      api.request<NumberingRow[]>("/settings/numbering", { method: "PUT", body: { formats } }),
    onSuccess: (data) => queryClient.setQueryData(keys.numbering, data),
  });
}

function useInvalidate(key: readonly string[]) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: key });
}

export function usePaymentMethodMutations() {
  const invalidate = useInvalidate(keys.paymentMethods);
  return {
    create: useMutation({
      mutationFn: (body: { name: string; kind: PaymentMethodKind; requiresReference: boolean }) =>
        api.request<PaymentMethod>("/payment-methods", { method: "POST", body }),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: { id: string } & Partial<Pick<PaymentMethod, "name" | "kind" | "requiresReference" | "isActive">>) =>
        api.request<PaymentMethod>(`/payment-methods/${id}`, { method: "PATCH", body }),
      onSuccess: invalidate,
    }),
    reorder: useMutation({
      mutationFn: (ids: string[]) => api.request<PaymentMethod[]>("/payment-methods/order", { method: "PUT", body: { ids } }),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api.request<void>(`/payment-methods/${id}`, { method: "DELETE" }),
      onSuccess: invalidate,
    }),
  };
}

export function useUpdateBranch() {
  const invalidate = useInvalidate(keys.branches);
  const { reloadMe } = useAuth();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; name?: string; address?: string; phone?: string }) =>
      api.request<BranchInfo>(`/branches/${id}`, { method: "PATCH", body }),
    onSuccess: async () => {
      await invalidate();
      await reloadMe();
    },
  });
}

export function useCashRegisterMutations() {
  const invalidate = useInvalidate(keys.registers);
  return {
    create: useMutation({
      mutationFn: (name: string) => api.request<CashRegister>("/cash-registers", { method: "POST", body: { name } }),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: { id: string; name?: string; isActive?: boolean }) =>
        api.request<CashRegister>(`/cash-registers/${id}`, { method: "PATCH", body }),
      onSuccess: invalidate,
    }),
    setUsers: useMutation({
      mutationFn: ({ id, userIds }: { id: string; userIds: string[] }) =>
        api.request<CashRegister>(`/cash-registers/${id}/users`, { method: "PUT", body: { userIds } }),
      onSuccess: invalidate,
    }),
  };
}
