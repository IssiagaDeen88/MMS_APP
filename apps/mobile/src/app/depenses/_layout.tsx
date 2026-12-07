import { Stack } from "expo-router";
import { colors } from "@/lib/theme";

/** Dépenses (ouvertes depuis « Compte » ou une notification) : liste, nouvelle dépense, fiche. */
export default function ExpensesStack() {
  return (
    <Stack screenOptions={{ headerTintColor: colors.primary, headerTitleStyle: { color: colors.foreground }, contentStyle: { backgroundColor: colors.background }, headerBackTitle: "Retour" }}>
      <Stack.Screen name="index" options={{ title: "Dépenses" }} />
      <Stack.Screen name="nouvelle" options={{ title: "Nouvelle dépense" }} />
      <Stack.Screen name="[id]" options={{ title: "Dépense" }} />
    </Stack>
  );
}
