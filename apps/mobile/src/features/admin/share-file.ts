import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { api } from "@/lib/api-client";

/**
 * Partage d'un document produit par le serveur (rapport PDF ou Excel…) : téléchargé avec la session de
 * l'utilisateur, enregistré dans le cache du téléphone, puis proposé au menu de partage (WhatsApp, e-mail,
 * Drive, impression…). Le fichier du cache est remplacé au partage suivant du même document.
 */

const MIME = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;

export async function shareReportFile(path: string, fileName: string, format: keyof typeof MIME): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error("Le partage de fichiers n'est pas disponible sur ce téléphone.");
  const file = new File(Paths.cache, fileName);
  await api.withAccessToken(async (token) => {
    const res = await fetch(`${api.baseUrl}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) {
      if (file.exists) file.delete();
      await file.write(await res.arrayBuffer());
    }
    return res.status;
  });
  await Sharing.shareAsync(file.uri, { mimeType: MIME[format], dialogTitle: fileName });
}
