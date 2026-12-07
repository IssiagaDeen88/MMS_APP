import { RefreshCw, WifiOff } from "lucide-react-native";
import { View } from "react-native";
import { Text } from "@/components/text";
import { formatRelative } from "@/lib/format";
import { colors, space } from "@/lib/theme";
import { useOffline } from "./offline-context";

/**
 * Indicateur de connexion, au-dessus des onglets : hors connexion (avec l'âge de la copie locale),
 * ou copie en cours de mise à jour. Rien quand tout est normal.
 */
export function OfflineBanner() {
  const { online, copy, refreshingCopy } = useOffline();
  if (online && !(refreshingCopy && !copy)) return null;

  const offline = !online;
  const text = offline
    ? `Hors connexion · ${copy ? `catalogue du ${formatRelative(copy.generatedAt)}` : "aucune copie du catalogue sur ce téléphone"}`
    : "Préparation du travail hors connexion…";
  const Icon = offline ? WifiOff : RefreshCw;
  return (
    <View
      accessibilityRole="alert"
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: space(2),
        paddingHorizontal: space(4),
        paddingVertical: space(2),
        backgroundColor: offline ? "#fff4e0" : colors.secondary,
        borderTopWidth: 1,
        borderTopColor: offline ? "#f5d9a8" : colors.border,
      }}
    >
      <Icon size={16} color={offline ? "#92400e" : colors.primary} />
      <Text style={{ flex: 1, fontSize: 13, fontWeight: "600", color: offline ? "#92400e" : colors.secondaryForeground }} numberOfLines={2}>
        {text}
      </Text>
    </View>
  );
}
