import type { NotificationItem } from "@micka/shared";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

/** Notifications de l'utilisateur (mêmes que la cloche du Web), mises à jour toutes les 60 secondes. */
const REFRESH_MS = 60_000;

interface NotificationPage {
  items: NotificationItem[];
  total: number;
  unread: number;
  page: number;
  pageCount: number;
}

export const useUnreadCount = () =>
  useQuery({
    queryKey: ["notifications", "unread"],
    queryFn: ({ signal }) => api.request<{ unread: number }>("/notifications/unread-count", { signal }),
    refetchInterval: REFRESH_MS,
  });

export const useNotificationList = (etat: "toutes" | "non_lues") =>
  useInfiniteQuery({
    queryKey: ["notifications", "list", etat],
    queryFn: ({ signal, pageParam }) => api.request<NotificationPage>(`/notifications?etat=${etat}&page=${pageParam}&pageSize=20`, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pageCount ? last.page + 1 : undefined),
    refetchInterval: REFRESH_MS,
  });

/** Marque comme lues les notifications indiquées (sans liste : toutes). */
export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids?: string[]) => api.request<{ unread: number }>("/notifications/read", { method: "POST", body: ids ? { ids } : {} }),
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
