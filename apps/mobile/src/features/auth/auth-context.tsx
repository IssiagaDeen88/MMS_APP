import type { DataScope, ModuleKey, PermissionCode } from "@micka/shared";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { clearLocalCopy } from "@/features/offline/local-copy";
import { api, ApiError, sessionStore, type TokenResponse } from "@/lib/api-client";
import { getKv, setKv } from "@/lib/local-db";
import { setErrorUser } from "@/lib/sentry";

/** Utilisateur connecté (même réponse que /api/v1/auth/me pour le Web). */
export interface Me {
  user: { id: string; fullName: string; username: string; email: string | null; phone: string | null; mustChangePassword: boolean; lastLoginAt: string | null };
  company: { id: string; name: string; logoUrl: string | null; currency: string };
  branch: { id: string; name: string } | null;
  roles: { id: string; name: string; isSystem: boolean }[];
  isSystemAdmin: boolean;
  permissions: PermissionCode[];
  scopes: Partial<Record<PermissionCode, DataScope>>;
  modules: ModuleKey[];
}

/**
 * - loading : lecture de la session enregistrée au démarrage ;
 * - offline : une session existe, le serveur est injoignable et le téléphone n'a pas encore le profil
 *   (première utilisation) : bouton « Réessayer » ;
 * - signedOut / signedIn. Sans réseau, avec le profil gardé sur le téléphone, l'application démarre
 *   connectée en mode hors ligne (startedOffline) : le profil est relu au retour du réseau.
 */
type Status = "loading" | "offline" | "signedOut" | "signedIn";
export type SignOutReason = "expired" | "manual" | null;

interface AuthValue {
  status: Status;
  me: Me | null;
  signOutReason: SignOutReason;
  /** Démarrage sans réseau avec le profil gardé sur le téléphone. */
  startedOffline: boolean;
  login: (login: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  retry: () => Promise<void>;
  reloadMe: () => Promise<void>;
  hasPermission: (code: PermissionCode) => boolean;
  hasModule: (module: ModuleKey) => boolean;
}

const AuthContext = createContext<AuthValue | null>(null);

/** Profil gardé sur le téléphone pour démarrer sans réseau. */
const ME_KEY = "auth.me";
const keepProfile = (profile: Me) => void setKv(ME_KEY, profile).catch(() => undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Status>("loading");
  const [me, setMe] = useState<Me | null>(null);
  const [signOutReason, setSignOutReason] = useState<SignOutReason>(null);
  const [startedOffline, setStartedOffline] = useState(false);

  const signOutLocally = useCallback(
    (reason: SignOutReason) => {
      setMe(null);
      setStatus("signedOut");
      setSignOutReason(reason);
      queryClient.clear();
    },
    [queryClient],
  );

  /** Démarrage : session enregistrée → renouvellement puis profil ; sinon écran de connexion. */
  const restore = useCallback(async () => {
    setStatus("loading");
    try {
      const profile = await api.request<Me>("/auth/me");
      keepProfile(profile);
      setMe(profile);
      setStartedOffline(false);
      setStatus("signedIn");
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        // Sans réseau : on démarre avec le profil gardé, si une session existe sur ce téléphone.
        const [kept, token] = await Promise.all([getKv<Me>(ME_KEY).catch(() => null), sessionStore.get()]);
        if (kept && token) {
          setMe(kept);
          setStartedOffline(true);
          setStatus("signedIn");
        } else setStatus("offline");
      } else signOutLocally(null);
    }
  }, [signOutLocally]);

  useEffect(() => {
    api.setOnSessionExpired(() => signOutLocally("expired"));
    void restore();
    return () => api.setOnSessionExpired(undefined);
  }, [restore, signOutLocally]);

  const login = useCallback(async (loginValue: string, password: string) => {
    const tokens = await api.request<TokenResponse>("/auth/login", { method: "POST", auth: false, body: { login: loginValue, password, client: "mobile" } });
    await api.storeTokens(tokens);
    const profile = await api.request<Me>("/auth/me");
    keepProfile(profile);
    setMe(profile);
    setStartedOffline(false);
    setSignOutReason(null);
    setStatus("signedIn");
  }, []);

  const logout = useCallback(async () => {
    const refreshToken = await sessionStore.get();
    try {
      // Ferme la session côté serveur (même si le téléphone est ensuite perdu, elle ne sert plus).
      await api.request("/auth/logout", { method: "POST", auth: false, body: refreshToken ? { refreshToken } : {} });
    } catch {
      // Hors connexion : la session est tout de même oubliée sur le téléphone.
    }
    await api.forget();
    // La copie locale et le profil gardé sont effacés (les opérations en attente, elles, sont conservées).
    await clearLocalCopy().catch(() => undefined);
    signOutLocally("manual");
  }, [signOutLocally]);

  const reloadMe = useCallback(async () => {
    const profile = await api.request<Me>("/auth/me");
    keepProfile(profile);
    setMe(profile);
    setStartedOffline(false);
  }, []);

  // Suivi des erreurs : identifiants de l'utilisateur connecté (rien d'autre).
  useEffect(() => {
    setErrorUser(me && { userId: me.user.id, companyId: me.company.id });
  }, [me]);

  const value = useMemo<AuthValue>(
    () => ({
      status,
      me,
      signOutReason,
      startedOffline,
      login,
      logout,
      retry: restore,
      reloadMe,
      hasPermission: (code) => me?.permissions.includes(code) ?? false,
      hasModule: (module) => me?.modules.includes(module) ?? false,
    }),
    [status, me, signOutReason, startedOffline, login, logout, restore, reloadMe],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth doit être utilisé dans AuthProvider.");
  return value;
}

/** Utilisateur connecté (écrans protégés uniquement). */
export function useMe(): Me {
  const { me } = useAuth();
  if (!me) throw new Error("Aucun utilisateur connecté.");
  return me;
}
