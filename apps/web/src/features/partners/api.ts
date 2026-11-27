import type { BalanceEntryType, PartnerImportAnalysis, PartnerImportResult } from "@micka/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { postFile } from "@/lib/api-files";
import type { Page } from "@/features/users/types";

export type PartnerKind = "customer" | "supplier";
const PATH: Record<PartnerKind, string> = { customer: "/customers", supplier: "/suppliers" };

interface PartnerBase {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  /** Client : ce qu'il doit ; fournisseur : ce que nous lui devons. */
  balance: number;
  isActive: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Customer extends PartnerBase {
  creditLimit: number;
  availableCredit: number;
  overLimit: boolean;
}

export interface Supplier extends PartnerBase {
  contactName: string | null;
  paymentTerms: string | null;
}

/** Fiche commune aux 2 types (champs propres facultatifs). */
export type Partner = PartnerBase & Partial<Omit<Customer, keyof PartnerBase>> & Partial<Omit<Supplier, keyof PartnerBase>>;

export interface PartnerList extends Page<Partner> {
  summary: { totalDue: number; dueCount: number; overLimitCount?: number };
}

export interface BalanceEntry {
  id: string;
  createdAt: string;
  type: BalanceEntryType;
  typeLabel: string;
  amount: number;
  balanceAfter: number;
  reason: string | null;
  sourceType: string | null;
  sourceId: string | null;
  createdBy: { id: string; fullName: string };
}

export interface PartnerListParams {
  q?: string;
  status?: string;
  balance?: string;
  page?: number;
}

export interface PartnerPayload {
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  creditLimit?: number;
  contactName?: string | null;
  paymentTerms?: string | null;
  openingBalance?: number;
  allowDuplicatePhone?: boolean;
}

export const partnerKeys = {
  all: (kind: PartnerKind) => ["partners", kind] as const,
  list: (kind: PartnerKind, p: PartnerListParams) => ["partners", kind, "list", p] as const,
  detail: (kind: PartnerKind, id: string) => ["partners", kind, "detail", id] as const,
  entries: (kind: PartnerKind, id: string, page: number) => ["partners", kind, "entries", id, page] as const,
};

export function listQueryString(params: PartnerListParams): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== "") search.set(key, String(value));
  return search.toString();
}

export const usePartners = (kind: PartnerKind, params: PartnerListParams) =>
  useQuery({
    queryKey: partnerKeys.list(kind, params),
    queryFn: ({ signal }) => api.request<PartnerList>(`${PATH[kind]}?${listQueryString(params)}`, { signal }),
    placeholderData: keepPreviousData,
  });

export const usePartner = (kind: PartnerKind, id: string) =>
  useQuery({ queryKey: partnerKeys.detail(kind, id), queryFn: ({ signal }) => api.request<Partner>(`${PATH[kind]}/${id}`, { signal }) });

export const useBalanceEntries = (kind: PartnerKind, id: string, page: number) =>
  useQuery({
    queryKey: partnerKeys.entries(kind, id, page),
    queryFn: ({ signal }) => api.request<Page<BalanceEntry>>(`${PATH[kind]}/${id}/balance-entries?page=${page}&pageSize=20`, { signal }),
    placeholderData: keepPreviousData,
  });

export function usePartnerMutations(kind: PartnerKind) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: partnerKeys.all(kind) });
  return {
    create: useMutation({
      mutationFn: (body: PartnerPayload) => api.request<Partner>(PATH[kind], { method: "POST", body }),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ id, ...body }: Partial<PartnerPayload> & { id: string }) => api.request<Partner>(`${PATH[kind]}/${id}`, { method: "PATCH", body }),
      onSuccess: invalidate,
    }),
    archive: useMutation({
      mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
        api.request<Partner>(`${PATH[kind]}/${id}/${archived ? "archive" : "restore"}`, { method: "POST", body: {} }),
      onSuccess: invalidate,
    }),
  };
}

export function usePartnerImport(kind: PartnerKind) {
  const queryClient = useQueryClient();
  return {
    preview: useMutation({
      mutationFn: (file: Blob) => postFile<PartnerImportAnalysis>(`${PATH[kind]}/import/preview`, file, "Analyse du fichier impossible."),
    }),
    run: useMutation({
      mutationFn: (file: Blob) => postFile<PartnerImportResult>(`${PATH[kind]}/import`, file, "Import impossible."),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: partnerKeys.all(kind) }),
    }),
  };
}

export const partnerApiPath = (kind: PartnerKind) => PATH[kind];
