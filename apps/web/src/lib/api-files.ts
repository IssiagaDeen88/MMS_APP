import { api } from "./api-client";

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

export async function uploadBinary<T>(path: string, body: Blob, fallbackError: string): Promise<T> {
  const res = await withAuth((token) =>
    fetch(`/api${path}`, {
      method: "PUT",
      headers: { "Content-Type": body.type || "application/octet-stream", ...(token && { Authorization: `Bearer ${token}` }) },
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
    fetch(`/api${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" }),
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
