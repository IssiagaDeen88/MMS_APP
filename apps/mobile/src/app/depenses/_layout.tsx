import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/motion";

/** Dépenses (ouvertes depuis « Compte » ou une notification) : liste, nouvelle dépense, fiche. */
export default function ExpensesStack() {
  return (
    <Stack screenOptions={useStackOptions()}>
      <Stack.Screen name="index" options={{ title: "Dépenses" }} />
      <Stack.Screen name="nouvelle" options={{ title: "Nouvelle dépense" }} />
      <Stack.Screen name="[id]" options={{ title: "Dépense" }} />
    </Stack>
  );
}
