import type { ModuleKey, PermissionCode } from "@micka/shared";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/api-client";
import { setErrorUser } from "@/lib/sentry";
import type { LoginResponse, LogoutReason, Me } from "./types";
import { isInactivityExpired, touchActivity } from "./use-inactivity-logout";

type AuthState =
  | { status: "loading" }
  | { status: "anonymous"; reason?: LogoutReason }
  | { status: "authenticated"; me: Me };

interface AuthContextValue {
  state: AuthState;
  login: (login: string, password: string) => Promise<{ mustChangePassword: boolean }>;
  logout: (reason?: LogoutReason) => Promise<void>;
  reloadMe: () => Promise<void>;
  hasPermission: (code: PermissionCode) => boolean;
  hasModule: (module: ModuleKey) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>({ status: "loading" });

  // Suivi des erreurs : identifiants de l'utilisateur connecté (rien d'autre).
  const me = state.status === "authenticated" ? state.me : null;
  useEffect(() => {
    setErrorUser(me && { userId: me.user.id, companyId: me.company.id });
  }, [me]);

  const fetchMe = useCallback(() => api.request<Me>("/auth/me"), []);

  const reloadMe = useCallback(async () => {
    const me = await fetchMe();
    setState({ status: "authenticated", me });
  }, [fetchMe]);

  // Session expirée côté API : retour à la connexion avec un message.
  useEffect(() => {
    api.setOnSessionExpired(() => {
      queryClient.clear();
      setState({ status: "anonymous", reason: "expired" });
    });
    return () => api.setOnSessionExpired(undefined);
  }, [queryClient]);

  // Au chargement de la page : restauration de la session grâce au cookie.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (await api.refreshSession()) {
          // Navigateur rouvert après une longue inactivité : on ferme la session au lieu de la restaurer.
          if (isInactivityExpired()) {
            await api.request<void>("/auth/logout", { method: "POST", body: {}, auth: false }).catch(() => undefined);
            api.setAccessToken(null);
            if (!cancelled) setState({ status: "anonymous", reason: "inactivity" });
            return;
          }
          touchActivity();
          const me = await fetchMe();
          if (!cancelled) setState({ status: "authenticated", me });
          return;
        }
      } catch {
        // Session non restaurable : écran de connexion.
      }
      if (!cancelled) setState({ status: "anonymous" });
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchMe]);

  const login = useCallback(
    async (loginValue: string, password: string) => {
      const res = await api.request<LoginResponse>("/auth/login", {
        method: "POST",
        body: { login: loginValue, password, client: "web" },
        auth: false,
      });
      api.setAccessToken(res.accessToken);
      touchActivity();
      await reloadMe();
      return { mustChangePassword: res.mustChangePassword };
    },
    [reloadMe],
  );

  const logout = useCallback(
    async (reason: LogoutReason = "manual") => {
      try {
        await api.request<void>("/auth/logout", { method: "POST", body: {}, auth: false });
      } catch {
        // Même si l'API est injoignable, on quitte la session localement.
      }
      api.setAccessToken(null);
      queryClient.clear();
      setState({ status: "anonymous", reason });
    },
    [queryClient],
  );

  const value = useMemo<AuthContextValue>(() => {
    const me = state.status === "authenticated" ? state.me : null;
    return {
      state,
      login,
      logout,
      reloadMe,
      hasPermission: (code) => me?.permissions.includes(code) ?? false,
      hasModule: (module) => me?.modules.includes(module) ?? false,
    };
  }, [state, login, logout, reloadMe]);

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthContextValue {
  const ctx = use(AuthContext);
  if (!ctx) throw new Error("useAuth doit être utilisé dans <AuthProvider>.");
  return ctx;
}

/** Utilisateur connecté (à utiliser dans les écrans protégés). */
export function useMe(): Me {
  const { state } = useAuth();
  if (state.status !== "authenticated") throw new Error("Aucun utilisateur connecté.");
  return state.me;
}
