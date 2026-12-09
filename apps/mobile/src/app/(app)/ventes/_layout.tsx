import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/motion";

/** Liste (sans en-tête), caisse, encaissement, confirmation, puis fiche avec bouton retour. */
export default function SectionStack() {
  return (
    <Stack screenOptions={useStackOptions()}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="caisse" options={{ title: "Caisse" }} />
      <Stack.Screen name="encaissement" options={{ title: "Encaissement" }} />
      <Stack.Screen name="validee" options={{ title: "Vente validée", headerBackVisible: false, gestureEnabled: false }} />
    </Stack>
  );
}
