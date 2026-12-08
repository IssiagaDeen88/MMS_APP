import type { DataScope, ModuleKey, PermissionCode } from "@micka/shared";

/** Réponse de GET /api/v1/auth/me. */
export interface Me {
  user: {
    id: string;
    fullName: string;
    username: string;
    email: string | null;
    phone: string | null;
    mustChangePassword: boolean;
    lastLoginAt: string | null;
  };
  company: { id: string; name: string; logoUrl: string | null; currency: string };
  branch: { id: string; name: string } | null;
  roles: { id: string; name: string; isSystem: boolean }[];
  isSystemAdmin: boolean;
  permissions: PermissionCode[];
  /** Périmètre de chaque permission accordée. */
  scopes: Partial<Record<PermissionCode, DataScope>>;
  modules: ModuleKey[];
}

export interface LoginResponse {
  accessToken: string;
  accessTokenExpiresAt: string;
  mustChangePassword: boolean;
}

/** Raison d'un retour à l'écran de connexion (message affiché). */
export type LogoutReason = "expired" | "inactivity" | "manual";
