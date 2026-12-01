import type { AuditEntryItem, AuditModule } from "@micka/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

export interface AuditParams {
  from?: string;
  to?: string;
  userId?: string;
  module?: string;
  action?: string;
  q?: string;
  page?: number;
}

export function auditQueryString(params: AuditParams) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  return s.toString();
}

export const useAuditLog = (params: AuditParams) =>
  useQuery({
    queryKey: ["audit", "list", params],
    queryFn: ({ signal }) =>
      api.request<{ items: AuditEntryItem[]; total: number; page: number; pageSize: number; pageCount: number }>(`/audit?${auditQueryString(params)}`, { signal }),
    placeholderData: keepPreviousData,
  });

export const useAuditFilters = () =>
  useQuery({
    queryKey: ["audit", "filters"],
    queryFn: ({ signal }) =>
      api.request<{ actions: { action: string; label: string; module: AuditModule | null; count: number }[]; users: { id: string; fullName: string }[] }>("/audit/filters", { signal }),
    staleTime: 60_000,
  });
