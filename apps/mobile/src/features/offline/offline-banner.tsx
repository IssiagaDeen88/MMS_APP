import { useRouter } from "expo-router";
import { ChevronRight, CloudUpload, RefreshCw, TriangleAlert, WifiOff } from "lucide-react-native";
import { Pressable } from "react-native";
import { Text } from "@/components/text";
import { formatRelative } from "@/lib/format";
import { colors, space } from "@/lib/theme";
import { useOffline } from "./offline-context";

/**
 * Indicateur au-dessus des onglets : hors connexion (âge de la copie locale), opérations refusées ou en attente
 * d'envoi (un appui ouvre la liste), ou copie en cours de préparation. Rien quand tout est normal.
 */
export function OfflineBanner() {
  const router = useRouter();
  const { online, copy, refreshingCopy, queue } = useOffline();

  const ops = [queue.refused > 0 && `${queue.refused} refusée${queue.refused > 1 ? "s" : ""}`, queue.pending > 0 && `${queue.pending} à envoyer`].filter(Boolean).join(" · ");
  const offline = !online;
  const warn = offline || queue.refused > 0;

  let text: string;
  let Icon = WifiOff;
  if (offline) {
    text = `Hors connexion · ${copy ? `catalogue du ${formatRelative(copy.generatedAt)}` : "aucune copie du catalogue sur ce téléphone"}${ops ? ` · ${ops}` : ""}`;
  } else if (ops) {
    text = `Opérations hors ligne : ${ops}`;
    Icon = queue.refused > 0 ? TriangleAlert : CloudUpload;
  } else if (refreshingCopy && !copy) {
    text = "Préparation du travail hors connexion…";
    Icon = RefreshCw;
  } else {
    return null;
  }

  const tone = warn ? "#92400e" : colors.secondaryForeground;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={ops ? () => router.push("/operations") : undefined}
      disabled={!ops}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: space(2),
        paddingHorizontal: space(4),
        paddingVertical: space(2),
        backgroundColor: pressed ? colors.muted : warn ? "#fff4e0" : colors.secondary,
        borderTopWidth: 1,
        borderTopColor: warn ? "#f5d9a8" : colors.border,
      })}
    >
      <Icon size={16} color={warn ? "#92400e" : colors.primary} />
      <Text style={{ flex: 1, fontSize: 13, fontWeight: "600", color: tone }} numberOfLines={2}>
        {text}
      </Text>
      {ops && <ChevronRight size={16} color={tone} />}
    </Pressable>
  );
}
