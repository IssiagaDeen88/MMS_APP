import type { UserStatus } from "@micka/shared";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

/**
 * Utilisateurs et rôles (Administration) : mêmes routes et mêmes réponses que la plateforme Web.
 * Le serveur vérifie chaque droit (users.view, users.create, users.update, users.disable) et la règle
 * « seul un Administrateur général modifie le compte d'un Administrateur général ».
 */

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export interface RoleRef {
  id: string;
  name: string;
  isSystem: boolean;
  isActive: boolean;
}

export interface UserSummary {
  id: string;
  fullName: string;
  username: string;
  email: string | null;
  phone: string | null;
  status: UserStatus;
  mustChangePassword: boolean;
  locked: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  branch: { id: string; name: string } | null;
  roles: RoleRef[];
}

export interface UserDetail extends UserSummary {
  failedLoginCount: number;
  createdBy: { id: string; fullName: string } | null;
  activeSessions: number;
  isSystemAdmin: boolean;
}

export interface RoleSummary {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  usersCount: number;
}

export const STATUS_LABELS: Record<UserStatus, string> = { ACTIVE: "Actif", DISABLED: "Désactivé", ARCHIVED: "Archivé" };
export const STATUS_TONE: Record<UserStatus, "success" | "warning" | "muted"> = { ACTIVE: "success", DISABLED: "warning", ARCHIVED: "muted" };

const KEY = ["admin", "users"] as const;

export function useUsersList(params: { q: string; status: "" | UserStatus }) {
  return useInfiniteQuery({
    queryKey: [...KEY, "list", params],
    queryFn: ({ signal, pageParam }) => {
      const s = new URLSearchParams({ page: String(pageParam), pageSize: "20" });
      if (params.q) s.set("q", params.q);
      if (params.status) s.set("status", params.status);
      // Le filtre « Archivés » doit inclure les comptes archivés, masqués par défaut.
      if (params.status === "ARCHIVED") s.set("includeArchived", "true");
      return api.request<Page<UserSummary>>(`/users?${s}`, { signal });
    },
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pageCount ? last.page + 1 : undefined),
  });
}

export function useUser(id: string) {
  return useQuery({ queryKey: [...KEY, "detail", id], queryFn: ({ signal }) => api.request<UserDetail>(`/users/${id}`, { signal }) });
}

export function useRolesList(enabled = true) {
  return useQuery({ queryKey: ["admin", "roles"], queryFn: ({ signal }) => api.request<RoleSummary[]>("/roles", { signal }), enabled });
}

export type StatusAction = "disable" | "enable" | "archive";

export function useUserActions() {
  const qc = useQueryClient();
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: KEY }), qc.invalidateQueries({ queryKey: ["admin", "roles"] })]);
  return {
    changeStatus: useMutation({
      mutationFn: ({ id, action }: { id: string; action: StatusAction }) => api.request<UserDetail>(`/users/${id}/${action}`, { method: "POST", body: {} }),
      onSuccess: refresh,
    }),
    resetPassword: useMutation({
      mutationFn: (id: string) => api.request<{ temporaryPassword: string }>(`/users/${id}/reset-password`, { method: "POST", body: {} }),
      onSuccess: refresh,
    }),
    setRoles: useMutation({
      mutationFn: ({ id, roleIds }: { id: string; roleIds: string[] }) => api.request<UserDetail>(`/users/${id}/roles`, { method: "PUT", body: { roleIds } }),
      onSuccess: refresh,
    }),
    create: useMutation({
      mutationFn: (body: { fullName: string; username: string; email: string | null; phone: string | null; roleIds: string[] }) =>
        api.request<{ user: UserDetail; temporaryPassword: string }>("/users", { method: "POST", body }),
      onSuccess: refresh,
    }),
  };
}
