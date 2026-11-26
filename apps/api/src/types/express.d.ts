import type { PermissionCode } from "@micka/shared";

/** Utilisateur connecté, ajouté à la requête par le middleware authenticate. */
export interface AuthContext {
  userId: string;
  companyId: string;
  branchId: string | null;
  sessionId: string;
  mustChangePassword: boolean;
  permissions: ReadonlySet<PermissionCode>;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
