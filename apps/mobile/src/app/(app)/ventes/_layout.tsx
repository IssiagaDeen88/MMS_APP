import { Stack } from "expo-router";
import { colors } from "@/lib/theme";

/** Liste (sans en-tête) puis fiche avec bouton retour. */
export default function SectionStack() {
  return (
    <Stack screenOptions={{ headerTintColor: colors.primary, headerTitleStyle: { color: colors.foreground }, contentStyle: { backgroundColor: colors.background }, headerBackTitle: "Retour" }}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
    </Stack>
  );
}
