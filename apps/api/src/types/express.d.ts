import type { DataScope, PermissionCode } from "@micka/shared";

/** Utilisateur connecté, ajouté à la requête par le middleware authenticate. */
export interface AuthContext {
  userId: string;
  companyId: string;
  branchId: string | null;
  sessionId: string;
  mustChangePassword: boolean;
  /** Administrateur général (rôle système) : toutes les permissions. */
  isSystemAdmin: boolean;
  permissions: ReadonlySet<PermissionCode>;
  /** Périmètre des données de chaque permission accordée (section 3.4). */
  scopes: ReadonlyMap<PermissionCode, DataScope>;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
