import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { WifiOff } from "@/components/icons";
import { useEffect, useState } from "react";
import { ActivityIndicator, AppState, Image, View } from "react-native";
import { Text } from "@/components/text";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Button, styles } from "@/components/ui";
import { AppLockGate } from "@/features/auth/app-lock";
import { AuthProvider, useAuth } from "@/features/auth/auth-context";
import { OfflineProvider } from "@/features/offline/offline-context";
import { ApiError } from "@/lib/api-client";
import { useReduceMotion } from "@/lib/motion";
import { initSentry, wrapRoot } from "@/lib/sentry";
import { colors, space } from "@/lib/theme";

/** Racine : session, requêtes, et routes protégées (connexion / changement de mot de passe / application). */

// Avant tout le reste : les erreurs du démarrage sont aussi suivies.
initSentry();

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Pas de nouvel essai sur une erreur de droits ou de saisie ; un seul sur une coupure réseau.
        retry: (count, err) => (err instanceof ApiError && err.status !== 0 ? false : count < 1),
      },
      // Une action (vente, paiement…) n'est jamais mise de côté pour être rejouée plus tard sans le savoir :
      // hors ligne, elle échoue tout de suite (les ventes hors ligne passent par leur propre file d'attente).
      mutations: { networkMode: "always" },
    },
  });
}

/** Retour dans l'application (depuis l'arrière-plan) : les données affichées sont rafraîchies. */
function useRefetchOnForeground() {
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => focusManager.setFocused(state === "active"));
    return () => sub.remove();
  }, []);
}

function Splash() {
  return (
    <View style={[styles.screen, { alignItems: "center", justifyContent: "center", gap: space(6) }]}>
      <Image source={require("../../assets/images/logo-mms.png")} style={{ width: 220, height: 106 }} resizeMode="contain" />
      <ActivityIndicator color={colors.primary} size="large" />
    </View>
  );
}

function Offline() {
  const { retry, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  return (
    <View style={[styles.screen, { alignItems: "center", justifyContent: "center", padding: space(6), gap: space(4) }]}>
      <WifiOff size={40} color={colors.mutedForeground} />
      <Text style={[styles.title, { textAlign: "center", fontSize: 20 }]}>Serveur injoignable</Text>
      <Text style={[styles.muted, { textAlign: "center" }]}>Vérifiez votre connexion Internet puis réessayez. Votre session est conservée.</Text>
      <View style={{ alignSelf: "stretch", gap: space(2) }}>
        <Button
          label="Réessayer"
          loading={busy}
          onPress={async () => {
            setBusy(true);
            await retry();
            setBusy(false);
          }}
        />
        <Button label="Se déconnecter" variant="ghost" onPress={() => void logout()} />
      </View>
    </View>
  );
}

function RootNavigator() {
  const { status, me } = useAuth();
  const reduceMotion = useReduceMotion();
  if (status === "loading") return <Splash />;
  if (status === "offline") return <Offline />;
  const signedIn = status === "signedIn" && !!me;
  const mustChange = signedIn && me.user.mustChangePassword;
  return (
    // Connexion ↔ application : fondu ; écrans ouverts par-dessus (notifications, dépenses…) : glissement.
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: reduceMotion ? "none" : "slide_from_right" }}>
      <Stack.Protected guard={signedIn && !mustChange}>
        <Stack.Screen name="(app)" options={{ animation: reduceMotion ? "none" : "fade" }} />
        <Stack.Screen name="notifications" options={{ headerShown: true, title: "Notifications", headerTintColor: colors.primary, headerBackTitle: "Retour" }} />
        <Stack.Screen name="depenses" />
        <Stack.Screen name="admin" />
        <Stack.Screen name="operations" options={{ headerShown: true, title: "Opérations hors ligne", headerTintColor: colors.primary, headerBackTitle: "Retour" }} />
      </Stack.Protected>
      <Stack.Protected guard={mustChange}>
        <Stack.Screen name="changer-mot-de-passe" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="connexion" options={{ animation: reduceMotion ? "none" : "fade" }} />
      </Stack.Protected>
    </Stack>
  );
}

function RootLayout() {
  const [queryClient] = useState(makeQueryClient);
  useRefetchOnForeground();
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <OfflineProvider>
            <StatusBar style="dark" />
            <AppLockGate>
              <RootNavigator />
            </AppLockGate>
          </OfflineProvider>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

export default wrapRoot(RootLayout);
