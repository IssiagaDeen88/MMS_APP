import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { Page } from "./users-api";

/**
 * Sessions de caisse (Administration) : mêmes routes que la plateforme Web.
 * - consultation : droit « cash.view » ;
 * - clôture : droit « cash.open_close » (sa propre session) ; l'Administrateur général peut clôturer celle d'un employé ;
 * - comptage d'une clôture automatique et validation d'un écart : Administrateur général uniquement (vérifié par le serveur).
 */

export interface SessionMethod {
  paymentMethodId: string;
  name: string;
  received: number;
  openingFloat: number;
  paidOut: number;
  transfers: number;
  expected: number;
  declared: number | null;
  difference: number | null;
}

export interface CashSession {
  id: string;
  status: "OPEN" | "CLOSED" | "VALIDATED";
  openingFloat: number;
  openedAt: string;
  closedAt: string | null;
  validatedAt: string | null;
  closingNote: string | null;
  validationNote: string | null;
  autoClosed: boolean;
  needsCount: boolean;
  cashRegister: { id: string; name: string };
  openedBy: { id: string; fullName: string };
  closedBy: { id: string; fullName: string } | null;
  validatedBy: { id: string; fullName: string } | null;
  methods: SessionMethod[];
  salesCount: number;
  salesTotal: number;
  creditTotal: number;
  receivedTotal: number;
  expectedTotal: number;
  differenceTotal: number | null;
}

export type SessionFilter = "" | "OPEN" | "CLOSED" | "VALIDATED";

/** État affiché d'une session (même libellés que le Web). */
export function sessionState(s: Pick<CashSession, "status" | "needsCount">): { label: string; tone: "success" | "warning" | "muted" } {
  if (s.status === "OPEN") return { label: "Ouverte", tone: "success" };
  if (s.needsCount) return { label: "Clôture auto · à compter", tone: "warning" };
  if (s.status === "CLOSED") return { label: "Écart à valider", tone: "warning" };
  return { label: "Validée", tone: "muted" };
}

export function useSessionsList(status: SessionFilter) {
  return useInfiniteQuery({
    queryKey: ["cash", "sessions", status],
    queryFn: ({ signal, pageParam }) =>
      api.request<Page<CashSession>>(`/cash/sessions?page=${pageParam}&pageSize=20${status ? `&status=${status}` : ""}`, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pageCount ? last.page + 1 : undefined),
  });
}

export function useSessionDetail(id: string) {
  return useQuery({ queryKey: ["cash", "session", id], queryFn: ({ signal }) => api.request<CashSession>(`/cash/sessions/${id}`, { signal }) });
}

type Counts = { id: string; counts: { paymentMethodId: string; declaredAmount: number }[]; note: string | null };

export function useSessionActions() {
  const qc = useQueryClient();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["cash"] }), qc.invalidateQueries({ queryKey: ["dashboard"] })]);
  return {
    close: useMutation({ mutationFn: ({ id, ...body }: Counts) => api.request<CashSession>(`/cash/sessions/${id}/close`, { method: "POST", body }), onSuccess: refresh }),
    count: useMutation({ mutationFn: ({ id, ...body }: Counts) => api.request<CashSession>(`/cash/sessions/${id}/count`, { method: "POST", body }), onSuccess: refresh }),
    validate: useMutation({
      mutationFn: ({ id, note }: { id: string; note: string | null }) => api.request<CashSession>(`/cash/sessions/${id}/validate`, { method: "POST", body: { note } }),
      onSuccess: refresh,
    }),
  };
}
