import type { DataScope, PermissionCode, RoleTemplate, ScopedPermission, UserStatus } from "@micka/shared";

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

export interface UserOverride {
  code: PermissionCode;
  granted: boolean;
  scope: DataScope | null;
}

export interface UserDetail extends UserSummary {
  failedLoginCount: number;
  updatedAt: string;
  createdBy: { id: string; fullName: string } | null;
  activeSessions: number;
  isSystemAdmin: boolean;
  overrides: UserOverride[];
  effectivePermissions: ScopedPermission[];
}

export interface ActivityEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface RoleSummary {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  createdAt: string;
  usersCount: number;
  permissionsCount: number;
}

export interface RoleDetail extends Omit<RoleSummary, "usersCount" | "permissionsCount"> {
  updatedAt: string;
  permissions: ScopedPermission[];
  users: { id: string; fullName: string; username: string; status: UserStatus }[];
}

export interface Branch {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  isActive: boolean;
}

export type { RoleTemplate };
