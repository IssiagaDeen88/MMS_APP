import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/motion";

/** Liste (sans en-tête), nouvelle prestation, puis fiche avec bouton retour. */
export default function SectionStack() {
  return (
    <Stack screenOptions={useStackOptions()}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="nouvelle" options={{ title: "Nouvelle prestation" }} />
    </Stack>
  );
}
