import type { DataScope, PermissionCode, ScopedPermission } from "@micka/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type {
  ActivityEntry,
  Branch,
  Page,
  RoleDetail,
  RoleSummary,
  RoleTemplate,
  UserDetail,
  UserSummary,
} from "./types";

/** Clés de cache : invalider « users » ou « roles » rafraîchit tout ce qui en dépend. */
export const keys = {
  users: ["users"] as const,
  usersList: (params: UsersListParams) => ["users", "list", params] as const,
  user: (id: string) => ["users", "detail", id] as const,
  activity: (id: string, page: number) => ["users", "activity", id, page] as const,
  roles: ["roles"] as const,
  role: (id: string) => ["roles", "detail", id] as const,
  templates: ["roles", "templates"] as const,
  branches: ["branches"] as const,
};

export interface UsersListParams {
  q?: string;
  status?: string;
  roleId?: string;
  includeArchived?: boolean;
  page: number;
}

function toQueryString(params: Record<string, string | number | boolean | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "" && value !== false) search.set(key, String(value));
  }
  const s = search.toString();
  return s ? `?${s}` : "";
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

export function useUsers(params: UsersListParams) {
  return useQuery({
    queryKey: keys.usersList(params),
    queryFn: ({ signal }) =>
      api.request<Page<UserSummary>>(`/users${toQueryString({ ...params, pageSize: 20 })}`, { signal }),
    placeholderData: keepPreviousData,
  });
}

export function useUser(id: string) {
  return useQuery({ queryKey: keys.user(id), queryFn: ({ signal }) => api.request<UserDetail>(`/users/${id}`, { signal }) });
}

export function useUserActivity(id: string, page: number, enabled: boolean) {
  return useQuery({
    queryKey: keys.activity(id, page),
    queryFn: ({ signal }) => api.request<Page<ActivityEntry>>(`/users/${id}/activity?page=${page}&pageSize=20`, { signal }),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useRoles(enabled = true) {
  return useQuery({ queryKey: keys.roles, queryFn: ({ signal }) => api.request<RoleSummary[]>("/roles", { signal }), enabled });
}

export function useRole(id: string | undefined) {
  return useQuery({
    queryKey: keys.role(id ?? ""),
    queryFn: ({ signal }) => api.request<RoleDetail>(`/roles/${id}`, { signal }),
    enabled: !!id,
  });
}

export function useRoleTemplates() {
  return useQuery({
    queryKey: keys.templates,
    queryFn: ({ signal }) => api.request<RoleTemplate[]>("/roles/templates", { signal }),
    staleTime: Infinity,
  });
}

export function useBranches() {
  return useQuery({ queryKey: keys.branches, queryFn: ({ signal }) => api.request<Branch[]>("/branches", { signal }) });
}

// ---------------------------------------------------------------------------
// Écriture : après chaque changement, les listes et fiches concernées sont rechargées.
// ---------------------------------------------------------------------------

function useInvalidate() {
  const queryClient = useQueryClient();
  return () => Promise.all([queryClient.invalidateQueries({ queryKey: keys.users }), queryClient.invalidateQueries({ queryKey: keys.roles })]);
}

export interface UserFormValues {
  fullName: string;
  username: string;
  email: string;
  phone: string;
  branchId: string;
}

export function useCreateUser() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: UserFormValues & { roleIds: string[] }) =>
      api.request<{ user: UserDetail; temporaryPassword: string }>("/users", { method: "POST", body }),
    onSuccess: invalidate,
  });
}

export function useUpdateUser(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: Partial<UserFormValues>) => api.request<UserDetail>(`/users/${id}`, { method: "PATCH", body }),
    onSuccess: invalidate,
  });
}

export function useSetUserRoles(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (roleIds: string[]) => api.request<UserDetail>(`/users/${id}/roles`, { method: "PUT", body: { roleIds } }),
    onSuccess: invalidate,
  });
}

export function useSetUserOverrides(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (overrides: { code: PermissionCode; granted: boolean; scope: DataScope | null }[]) =>
      api.request<UserDetail>(`/users/${id}/permissions`, { method: "PUT", body: { overrides } }),
    onSuccess: invalidate,
  });
}

export function useResetPassword() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) =>
      api.request<{ temporaryPassword: string }>(`/users/${id}/reset-password`, { method: "POST", body: {} }),
    onSuccess: invalidate,
  });
}

export type StatusAction = "disable" | "enable" | "archive";

export function useChangeStatus() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: StatusAction }) =>
      api.request<UserDetail>(`/users/${id}/${action}`, { method: "POST", body: {} }),
    onSuccess: invalidate,
  });
}

export interface RoleFormValues {
  name: string;
  description: string;
  permissions: ScopedPermission[];
}

export function useCreateRole() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: RoleFormValues) => api.request<RoleDetail>("/roles", { method: "POST", body }),
    onSuccess: invalidate,
  });
}

export function useSaveRole(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ name, description, permissions, isSystem }: RoleFormValues & { isSystem: boolean }) => {
      await api.request<RoleDetail>(`/roles/${id}`, {
        method: "PATCH",
        body: isSystem ? { description } : { name, description },
      });
      if (!isSystem) await api.request<RoleDetail>(`/roles/${id}/permissions`, { method: "PUT", body: { permissions } });
    },
    onSuccess: invalidate,
  });
}

export function useToggleRole() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api.request<RoleDetail>(`/roles/${id}`, { method: "PATCH", body: { isActive } }),
    onSuccess: invalidate,
  });
}

export function useDeleteRole() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api.request<void>(`/roles/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
}
