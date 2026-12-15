import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/motion";

/**
 * Administration (ouverte depuis l'onglet « Compte ») : écrans de gestion réservés aux responsables.
 * Chaque section a ses routes : /admin/utilisateurs, /admin/utilisateurs/[id]…
 */
export default function AdminStack() {
  return (
    <Stack screenOptions={useStackOptions()}>
      <Stack.Screen name="utilisateurs/index" options={{ title: "Utilisateurs" }} />
      <Stack.Screen name="utilisateurs/nouveau" options={{ title: "Nouvel utilisateur" }} />
      <Stack.Screen name="utilisateurs/[id]" options={{ title: "Utilisateur" }} />
      <Stack.Screen name="caisse/index" options={{ title: "Sessions de caisse" }} />
      <Stack.Screen name="caisse/[id]" options={{ title: "Session de caisse" }} />
      <Stack.Screen name="finances/index" options={{ title: "Trésorerie" }} />
      <Stack.Screen name="finances/journal" options={{ title: "Journal des mouvements" }} />
      <Stack.Screen name="finances/transferts" options={{ title: "Transferts entre modes" }} />
      <Stack.Screen name="stock/index" options={{ title: "Stock" }} />
      <Stack.Screen name="stock/mouvements" options={{ title: "Mouvements de stock" }} />
      <Stack.Screen name="fournisseurs/index" options={{ title: "Fournisseurs" }} />
      <Stack.Screen name="fournisseurs/formulaire" options={{ title: "Fournisseur" }} />
      <Stack.Screen name="fournisseurs/[id]" options={{ title: "Fournisseur" }} />
      <Stack.Screen name="rapports/index" options={{ title: "Rapports" }} />
      <Stack.Screen name="rapports/[key]" options={{ title: "Rapport" }} />
    </Stack>
  );
}
