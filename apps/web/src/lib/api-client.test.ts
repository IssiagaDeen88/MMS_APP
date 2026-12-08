import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient } from "./api-client";

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const expired = () => json(401, { error: { code: "TOKEN_EXPIRED", message: "Votre session a expiré, reconnexion en cours." } });
const invalidSession = () => json(401, { error: { code: "INVALID_SESSION", message: "Votre session a expiré." } });

/** Faux serveur : enregistre les appels et répond selon le handler. */
function fakeFetch(handler: Handler) {
  const calls: { url: string; auth: string | undefined; body: unknown }[] = [];
  const fn = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({ url, auth: headers.Authorization, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return handler(url, init);
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

function makeClient(handler: Handler) {
  const server = fakeFetch(handler);
  const onSessionExpired = vi.fn();
  const client = createApiClient({ fetchFn: server.fn, onSessionExpired, refreshRetryDelayMs: 1 });
  return { client, calls: server.calls, onSessionExpired };
}

describe("createApiClient", () => {
  it("envoie le jeton d'accès et le cookie (credentials: include)", async () => {
    let credentials: RequestCredentials | undefined;
    const { client, calls } = makeClient((_url, init) => {
      credentials = init.credentials;
      return json(200, { ok: true });
    });
    client.setAccessToken("jeton-A");

    await expect(client.request("/ventes")).resolves.toEqual({ ok: true });
    expect(calls[0]).toMatchObject({ url: "/api/v1/ventes", auth: "Bearer jeton-A" });
    expect(credentials).toBe("include");
  });

  it("jeton expiré : renouvelle puis relance la requête, sans que l'appelant le voie", async () => {
    const { client, calls, onSessionExpired } = makeClient((url, init) => {
      const auth = (init.headers as Record<string, string>).Authorization;
      if (url.endsWith("/auth/refresh")) return json(200, { accessToken: "jeton-B", accessTokenExpiresAt: "" });
      return auth === "Bearer jeton-B" ? json(200, { data: 42 }) : expired();
    });
    client.setAccessToken("jeton-A");

    await expect(client.request("/ventes")).resolves.toEqual({ data: 42 });
    expect(calls.map((c) => c.url)).toEqual(["/api/v1/ventes", "/api/v1/auth/refresh", "/api/v1/ventes"]);
    expect(calls[1]?.body).toEqual({ client: "web" });
    expect(client.getAccessToken()).toBe("jeton-B");
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it("plusieurs requêtes expirées en même temps : un seul renouvellement", async () => {
    const { client, calls } = makeClient(async (url, init) => {
      const auth = (init.headers as Record<string, string>).Authorization;
      if (url.endsWith("/auth/refresh")) {
        await new Promise((r) => setTimeout(r, 20));
        return json(200, { accessToken: "jeton-B", accessTokenExpiresAt: "" });
      }
      return auth === "Bearer jeton-B" ? json(200, { url }) : expired();
    });
    client.setAccessToken("jeton-A");

    const results = await Promise.all([client.request("/a"), client.request("/b"), client.request("/c")]);
    expect(results).toEqual([{ url: "/api/v1/a" }, { url: "/api/v1/b" }, { url: "/api/v1/c" }]);
    expect(calls.filter((c) => c.url.endsWith("/auth/refresh"))).toHaveLength(1);
  });

  it("renouvellement impossible : session expirée signalée, erreur transmise", async () => {
    const { client, calls, onSessionExpired } = makeClient((url) =>
      url.endsWith("/auth/refresh") ? invalidSession() : expired(),
    );
    client.setAccessToken("jeton-A");

    await expect(client.request("/ventes")).rejects.toMatchObject({ status: 401, code: "TOKEN_EXPIRED" });
    // Deux essais de renouvellement (cas de deux onglets), puis abandon.
    expect(calls.filter((c) => c.url.endsWith("/auth/refresh"))).toHaveLength(2);
    expect(onSessionExpired).toHaveBeenCalledOnce();
    expect(client.getAccessToken()).toBeNull();
  });

  it("deux onglets : le second essai de renouvellement réussit avec le nouveau cookie", async () => {
    let refreshAttempts = 0;
    const { client, onSessionExpired } = makeClient((url, init) => {
      const auth = (init.headers as Record<string, string>).Authorization;
      if (url.endsWith("/auth/refresh")) {
        refreshAttempts++;
        return refreshAttempts === 1 ? invalidSession() : json(200, { accessToken: "jeton-C", accessTokenExpiresAt: "" });
      }
      return auth === "Bearer jeton-C" ? json(200, { ok: true }) : expired();
    });
    client.setAccessToken("jeton-A");

    await expect(client.request("/ventes")).resolves.toEqual({ ok: true });
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it("session fermée (déconnexion ailleurs, compte révoqué) : pas de renouvellement, session expirée", async () => {
    const { client, calls, onSessionExpired } = makeClient(() =>
      json(401, { error: { code: "UNAUTHENTICATED", message: "Votre session n'est plus valide." } }),
    );
    client.setAccessToken("jeton-A");

    await expect(client.request("/ventes")).rejects.toBeInstanceOf(ApiError);
    expect(calls.filter((c) => c.url.endsWith("/auth/refresh"))).toHaveLength(0);
    expect(onSessionExpired).toHaveBeenCalledOnce();
  });

  it("requête sans authentification (connexion) : jamais de renouvellement, message de l'API conservé", async () => {
    const { client, calls, onSessionExpired } = makeClient(() =>
      json(401, { error: { code: "INVALID_CREDENTIALS", message: "Identifiant ou mot de passe incorrect." } }),
    );

    const error = await client.request("/auth/login", { method: "POST", body: {}, auth: false }).catch((e) => e);
    expect(error).toMatchObject({ status: 401, code: "INVALID_CREDENTIALS", message: "Identifiant ou mot de passe incorrect." });
    expect(calls).toHaveLength(1);
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it("refus de permission (403) : transmis tel quel, la session reste ouverte", async () => {
    const { client, onSessionExpired } = makeClient(() =>
      json(403, { error: { code: "FORBIDDEN", message: "Vous n'avez pas l'autorisation d'effectuer cette action." } }),
    );
    client.setAccessToken("jeton-A");

    await expect(client.request("/ventes")).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(client.getAccessToken()).toBe("jeton-A");
  });

  it("serveur injoignable : message clair en français", async () => {
    const { client } = makeClient(() => {
      throw new TypeError("Failed to fetch");
    });
    await expect(client.request("/ventes")).rejects.toMatchObject({
      status: 0,
      code: "NETWORK_ERROR",
      message: "Impossible de joindre le serveur. Vérifiez votre connexion Internet.",
    });
  });

  it("réponse 204 : renvoie undefined", async () => {
    const { client } = makeClient(() => new Response(null, { status: 204 }));
    await expect(client.request("/auth/logout", { method: "POST", auth: false })).resolves.toBeUndefined();
  });
});
