import * as SecureStore from "expo-secure-store";
import { apiBaseUrl } from "./config";

/**
 * Client de l'API pour le mobile (même API que le Web, client « mobile »).
 * - Jeton d'accès : en mémoire seulement.
 * - Jeton de session (refresh) : dans le coffre sécurisé du téléphone (SecureStore, chiffré par Android Keystore).
 * - Jeton expiré : renouvellement automatique puis nouvel essai ; un seul renouvellement à la fois.
 *   Le serveur remplace le jeton de session à chaque renouvellement : le nouveau est enregistré aussitôt.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** false : n'envoie pas le jeton d'accès et ne tente pas de renouvellement (connexion…). */
  auth?: boolean;
  signal?: AbortSignal;
}

export interface TokenResponse {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  mustChangePassword?: boolean;
}

const REFRESH_KEY = "micka.refreshToken";
const NETWORK_ERROR_MESSAGE = "Impossible de joindre le serveur. Vérifiez votre connexion Internet.";

export const sessionStore = {
  get: () => SecureStore.getItemAsync(REFRESH_KEY),
  set: (token: string) => SecureStore.setItemAsync(REFRESH_KEY, token),
  clear: () => SecureStore.deleteItemAsync(REFRESH_KEY),
};

function createApiClient() {
  const baseUrl = apiBaseUrl();
  let accessToken: string | null = null;
  let refreshInFlight: Promise<boolean> | null = null;
  let onSessionExpired: (() => void) | undefined;
  /** Serveur joint (true) ou injoignable (false) : alimente l'indicateur de connexion. */
  let onReachability: ((reachable: boolean) => void) | undefined;

  async function send(path: string, opts: RequestOptions, token: string | null): Promise<Response> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        method: opts.method ?? "GET",
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        signal: opts.signal,
      });
      onReachability?.(true);
      return res;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") throw err;
      onReachability?.(false);
      throw new ApiError(0, "NETWORK_ERROR", NETWORK_ERROR_MESSAGE);
    }
  }

  async function toApiError(res: Response): Promise<ApiError> {
    try {
      const data = (await res.json()) as { error?: { code?: string; message?: string; details?: unknown } };
      if (data.error?.message) return new ApiError(res.status, data.error.code ?? "ERROR", data.error.message, data.error.details);
    } catch {
      // Réponse non JSON : message générique ci-dessous.
    }
    return new ApiError(res.status, "ERROR", "Une erreur inattendue est survenue. Veuillez réessayer.");
  }

  async function parse<T>(res: Response): Promise<T> {
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  /** Enregistre les jetons reçus (connexion ou renouvellement). */
  async function storeTokens(tokens: TokenResponse) {
    accessToken = tokens.accessToken;
    await sessionStore.set(tokens.refreshToken);
  }

  /** Renouvelle le jeton d'accès avec le jeton de session du coffre. Un seul renouvellement à la fois. */
  function refreshSession(): Promise<boolean> {
    refreshInFlight ??= (async () => {
      try {
        const refreshToken = await sessionStore.get();
        if (!refreshToken) return false;
        const res = await send("/auth/refresh", { method: "POST", body: { client: "mobile", refreshToken } }, null);
        if (!res.ok) {
          // Session refusée (expirée, révoquée) : on l'oublie. Une erreur serveur passagère la garde.
          if (res.status === 401) {
            accessToken = null;
            await sessionStore.clear();
          }
          return false;
        }
        await storeTokens(await parse<TokenResponse>(res));
        return true;
      } catch {
        // Erreur réseau : la session n'est pas forcément perdue.
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
    return refreshInFlight;
  }

  async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const useAuth = opts.auth !== false;
    if (useAuth && accessToken === null && !(await refreshSession())) {
      onSessionExpired?.();
      throw new ApiError(401, "INVALID_SESSION", "Votre session a expiré. Veuillez vous reconnecter.");
    }
    const res = await send(path, opts, useAuth ? accessToken : null);
    if (res.ok) return parse<T>(res);

    const error = await toApiError(res);
    if (!useAuth || res.status !== 401) throw error;

    if (error.code === "TOKEN_EXPIRED" && (await refreshSession())) {
      const retry = await send(path, opts, accessToken);
      if (retry.ok) return parse<T>(retry);
      const retryError = await toApiError(retry);
      if (retry.status === 401) onSessionExpired?.();
      throw retryError;
    }
    accessToken = null;
    onSessionExpired?.();
    throw error;
  }

  /**
   * Téléchargement d'un fichier protégé (rapport PDF ou Excel…) : `run` reçoit un jeton d'accès valide et
   * renvoie le statut HTTP obtenu ; un jeton expiré (401) est renouvelé une fois avant de réessayer.
   */
  async function withAccessToken(run: (token: string) => Promise<number>): Promise<void> {
    if (accessToken === null && !(await refreshSession())) {
      onSessionExpired?.();
      throw new ApiError(401, "INVALID_SESSION", "Votre session a expiré. Veuillez vous reconnecter.");
    }
    let status = await run(accessToken!);
    if (status === 401 && (await refreshSession())) status = await run(accessToken!);
    if (status === 401) {
      onSessionExpired?.();
      throw new ApiError(401, "INVALID_SESSION", "Votre session a expiré. Veuillez vous reconnecter.");
    }
    if (status === 403) throw new ApiError(403, "FORBIDDEN", "Vous n'avez pas le droit d'exporter ce document.");
    if (status < 200 || status >= 300) throw new ApiError(status, "ERROR", "Le fichier n'a pas pu être téléchargé. Veuillez réessayer.");
  }

  return {
    baseUrl,
    request,
    withAccessToken,
    refreshSession,
    storeTokens,
    /** Oublie la session sur le téléphone (après la déconnexion côté serveur). */
    async forget() {
      accessToken = null;
      await sessionStore.clear();
    },
    hasAccessToken: () => accessToken !== null,
    setOnSessionExpired: (handler: (() => void) | undefined) => {
      onSessionExpired = handler;
    },
    setOnReachability: (handler: ((reachable: boolean) => void) | undefined) => {
      onReachability = handler;
    },
    /** Le serveur répond-il ? (sans session, sans renouvellement) */
    async ping(): Promise<boolean> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8_000);
      try {
        const res = await send("/health", { signal: controller.signal }, null);
        return res.ok;
      } catch {
        return false;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** Client unique de l'application. */
export const api = createApiClient();
