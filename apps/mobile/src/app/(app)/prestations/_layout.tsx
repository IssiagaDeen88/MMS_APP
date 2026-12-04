import { Stack } from "expo-router";
import { colors } from "@/lib/theme";

/** Liste (sans en-tête), nouvelle prestation, puis fiche avec bouton retour. */
export default function SectionStack() {
  return (
    <Stack screenOptions={{ headerTintColor: colors.primary, headerTitleStyle: { color: colors.foreground }, contentStyle: { backgroundColor: colors.background }, headerBackTitle: "Retour" }}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="nouvelle" options={{ title: "Nouvelle prestation" }} />
    </Stack>
  );
}
