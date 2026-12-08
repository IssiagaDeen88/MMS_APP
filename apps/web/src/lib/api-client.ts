/**
 * Client de l'API.
 * - Le jeton d'accès est gardé uniquement en mémoire (jamais dans localStorage).
 * - Le jeton de session est dans un cookie httpOnly, envoyé automatiquement à /api/v1/auth.
 * - Jeton expiré : renouvellement automatique puis nouvel essai, invisible pour l'utilisateur.
 *   Plusieurs requêtes en échec au même moment ne déclenchent qu'un seul renouvellement.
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

export interface ApiClientOptions {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  /** Appelé quand la session ne peut plus être renouvelée (retour à l'écran de connexion). */
  onSessionExpired?: () => void;
  /** Délai avant le second essai de renouvellement (deux onglets au même moment). */
  refreshRetryDelayMs?: number;
}

interface TokenResponse {
  accessToken: string;
  accessTokenExpiresAt: string;
}

const NETWORK_ERROR_MESSAGE = "Impossible de joindre le serveur. Vérifiez votre connexion Internet.";

export function createApiClient(options: ApiClientOptions = {}) {
  const baseUrl = options.baseUrl ?? "/api/v1";
  const fetchFn = options.fetchFn ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const retryDelay = options.refreshRetryDelayMs ?? 400;
  let onSessionExpired = options.onSessionExpired;

  let accessToken: string | null = null;
  let refreshInFlight: Promise<boolean> | null = null;

  async function send(path: string, opts: RequestOptions, token: string | null): Promise<Response> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    try {
      return await fetchFn(`${baseUrl}${path}`, {
        method: opts.method ?? "GET",
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        credentials: "include",
        signal: opts.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      throw new ApiError(0, "NETWORK_ERROR", NETWORK_ERROR_MESSAGE);
    }
  }

  async function toApiError(res: Response): Promise<ApiError> {
    try {
      const data = (await res.json()) as { error?: { code?: string; message?: string; details?: unknown } };
      if (data.error?.message) {
        return new ApiError(res.status, data.error.code ?? "ERROR", data.error.message, data.error.details);
      }
    } catch {
      // Réponse non JSON : message générique ci-dessous.
    }
    return new ApiError(res.status, "ERROR", "Une erreur inattendue est survenue. Veuillez réessayer.");
  }

  async function parse<T>(res: Response): Promise<T> {
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  async function tryRefresh(): Promise<boolean> {
    const res = await send("/auth/refresh", { method: "POST", body: { client: "web" } }, null);
    if (!res.ok) return false;
    accessToken = (await parse<TokenResponse>(res)).accessToken;
    return true;
  }

  /** Renouvelle le jeton d'accès grâce au cookie. Un seul renouvellement à la fois. */
  function refreshSession(): Promise<boolean> {
    refreshInFlight ??= (async () => {
      try {
        if (await tryRefresh()) return true;
        // Un autre onglet vient peut-être de renouveler la session : le cookie a changé, on réessaie une fois.
        await new Promise((resolve) => setTimeout(resolve, retryDelay));
        if (await tryRefresh()) return true;
        accessToken = null;
        return false;
      } catch {
        // Erreur réseau : la session n'est pas forcément perdue, on garde l'état actuel.
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
    return refreshInFlight;
  }

  async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const useAuth = opts.auth !== false;
    const res = await send(path, opts, useAuth ? accessToken : null);
    if (res.ok) return parse<T>(res);

    const error = await toApiError(res);
    if (!useAuth || res.status !== 401) throw error;

    if (error.code === "TOKEN_EXPIRED" || accessToken === null) {
      if (await refreshSession()) {
        const retry = await send(path, opts, accessToken);
        if (retry.ok) return parse<T>(retry);
        const retryError = await toApiError(retry);
        if (retry.status === 401) onSessionExpired?.();
        throw retryError;
      }
    }
    accessToken = null;
    onSessionExpired?.();
    throw error;
  }

  return {
    request,
    refreshSession,
    getAccessToken: () => accessToken,
    setAccessToken: (token: string | null) => {
      accessToken = token;
    },
    setOnSessionExpired: (handler: (() => void) | undefined) => {
      onSessionExpired = handler;
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** Client unique de l'application. */
export const api = createApiClient();
