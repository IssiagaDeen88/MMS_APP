import type { NotificationItem } from "@micka/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

/** Mise à jour automatique (cloche et page) : toutes les 60 secondes, sans recharger la page. */
const REFRESH_MS = 60_000;

export interface NotificationPage {
  items: NotificationItem[];
  total: number;
  unread: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export const useUnreadCount = () =>
  useQuery({
    queryKey: ["notifications", "unread"],
    queryFn: ({ signal }) => api.request<{ unread: number }>("/notifications/unread-count", { signal }),
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: false,
  });

export const useNotifications = (params: { etat?: string; page?: number; pageSize?: number }, enabled = true) =>
  useQuery({
    queryKey: ["notifications", "list", params],
    queryFn: ({ signal }) => {
      const s = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
      return api.request<NotificationPage>(`/notifications?${s}`, { signal });
    },
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
    enabled,
  });

/** Marque comme lues les notifications indiquées (sans liste : toutes). */
export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids?: string[]) => api.request<{ updated: number; unread: number }>("/notifications/read", { method: "POST", body: ids ? { ids } : {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

/** Masque les notifications indiquées (sans liste : toutes celles déjà lues). */
export function useHideNotifications() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids?: string[]) => api.request<{ deleted: number; unread: number }>("/notifications/hide", { method: "POST", body: ids ? { ids } : {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}
