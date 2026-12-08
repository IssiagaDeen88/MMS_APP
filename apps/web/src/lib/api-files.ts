import { api, ApiError } from "./api-client";

/**
 * Échanges de fichiers avec l'API (hors JSON) : envoi d'une image brute,
 * téléchargement d'un export. Le jeton est renouvelé une fois s'il a expiré.
 */
async function withAuth(run: (token: string | null) => Promise<Response>): Promise<Response> {
  let res = await run(api.getAccessToken());
  if (res.status === 401 && (await api.refreshSession())) res = await run(api.getAccessToken());
  return res;
}

async function errorFrom(res: Response, fallback: string): Promise<Error> {
  try {
    const data = (await res.json()) as { error?: { message?: string } };
    return new Error(data.error?.message ?? fallback);
  } catch {
    return new Error(fallback);
  }
}

export async function uploadBinary<T>(path: string, body: Blob, fallbackError: string, headers: Record<string, string> = {}): Promise<T> {
  const res = await withAuth((token) =>
    fetch(`/api/v1${path}`, {
      method: "PUT",
      headers: { "Content-Type": body.type || "application/octet-stream", ...headers, ...(token && { Authorization: `Bearer ${token}` }) },
      body,
      credentials: "include",
    }),
  );
  if (!res.ok) throw await errorFrom(res, fallbackError);
  return (await res.json()) as T;
}

/** Télécharge un fichier (ex. export CSV) et le propose à l'enregistrement. */
export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const res = await withAuth((token) =>
    fetch(`/api/v1${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" }),
  );
  if (!res.ok) throw await errorFrom(res, "Téléchargement impossible.");
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Ouvre un fichier protégé (ex. justificatif) dans un nouvel onglet. L'onglet est ouvert tout de
 * suite (sinon le navigateur le bloque), puis rempli quand le fichier est arrivé.
 */
export async function openFile(path: string): Promise<void> {
  const tab = window.open("", "_blank");
  try {
    const res = await withAuth((token) =>
      fetch(`/api/v1${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" }),
    );
    if (!res.ok) throw await errorFrom(res, "Ouverture du fichier impossible.");
    const url = URL.createObjectURL(await res.blob());
    if (tab) tab.location.href = url;
    else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    tab?.close();
    throw err;
  }
}

/**
 * Envoie un fichier brut (ex. CSV à importer) et renvoie la réponse JSON.
 * En cas de refus, l'erreur garde le code et le détail renvoyés par l'API (ex. erreurs ligne par ligne).
 */
export async function postFile<T>(path: string, body: Blob, fallbackError: string): Promise<T> {
  const res = await withAuth((token) =>
    fetch(`/api/v1${path}`, {
      method: "POST",
      headers: { "Content-Type": body.type || "text/csv", ...(token && { Authorization: `Bearer ${token}` }) },
      body,
      credentials: "include",
    }),
  );
  if (!res.ok) {
    let error: { code?: string; message?: string; details?: unknown } = {};
    try {
      error = ((await res.json()) as { error?: typeof error }).error ?? {};
    } catch {
      // Réponse non JSON : message par défaut.
    }
    throw new ApiError(res.status, error.code ?? "ERROR", error.message ?? fallbackError, error.details);
  }
  return (await res.json()) as T;
}
