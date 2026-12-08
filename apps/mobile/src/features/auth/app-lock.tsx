import * as LocalAuthentication from "expo-local-authentication";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, KeyboardAvoidingView, Platform, View } from "react-native";
import { Lock, LogOut } from "@/components/icons";
import { Text } from "@/components/text";
import { Button, ErrorBanner, Field, styles } from "@/components/ui";
import { ApiError } from "@/lib/api-client";
import { deleteKv, getKv, setKv } from "@/lib/local-db";
import { colors, space } from "@/lib/theme";
import { useAuth } from "./auth-context";

/**
 * Verrouillage après inactivité (cahier des charges 3.6), sans fermer la session :
 * - après 30 minutes sans toucher l'écran (application ouverte ou en arrière-plan, y compris si le
 *   téléphone a fermé l'application entre-temps), l'écran est masqué ;
 * - déverrouillage par le téléphone (empreinte, visage, ou code / schéma du téléphone), ce qui
 *   fonctionne hors connexion : les ventes hors ligne restent possibles ;
 * - téléphone sans aucun verrouillage : mot de passe de l'application (réseau nécessaire).
 * Les envois en attente continuent pendant le verrouillage.
 */
export const LOCK_AFTER_MS = 30 * 60_000;
const LAST_ACTIVE_KEY = "auth.lastActive";
/** Enregistrement de la dernière activité au plus une fois par minute (le téléphone peut fermer l'application). */
const SAVE_EVERY_MS = 60_000;

const saveLastActive = (at: number) => void setKv(LAST_ACTIVE_KEY, at).catch(() => undefined);

export function AppLockGate({ children }: { children: ReactNode }) {
  const { status, me } = useAuth();
  const active = status === "signedIn" && !!me && !me.user.mustChangePassword;
  const [locked, setLocked] = useState(false);
  /** Dernière activité relue au démarrage : rien n'est affiché avant (pas d'aperçu de l'application). */
  const [checked, setChecked] = useState(false);
  const lastActive = useRef(Date.now());
  const lastSaved = useRef(0);

  const markActive = useCallback(() => {
    const now = Date.now();
    lastActive.current = now;
    if (now - lastSaved.current > SAVE_EVERY_MS) {
      lastSaved.current = now;
      saveLastActive(now);
    }
  }, []);

  const lockIfIdle = useCallback(() => {
    if (Date.now() - lastActive.current > LOCK_AFTER_MS) setLocked(true);
  }, []);

  // Connexion / déconnexion : au démarrage, la dernière activité enregistrée décide du verrouillage.
  useEffect(() => {
    if (!active) {
      setLocked(false);
      setChecked(false);
      if (status === "signedOut") void deleteKv(LAST_ACTIVE_KEY).catch(() => undefined);
      return;
    }
    let cancelled = false;
    void getKv<number>(LAST_ACTIVE_KEY)
      .catch(() => null)
      .then((saved) => {
        if (cancelled) return;
        if (saved !== null) lastActive.current = saved;
        lockIfIdle();
        if (saved === null) markActive();
        setChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [active, status, lockIfIdle, markActive]);

  // Arrière-plan : on enregistre l'heure ; retour : on vérifie le délai. Écran resté allumé : contrôle chaque minute.
  useEffect(() => {
    if (!active) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") lockIfIdle();
      else saveLastActive(lastActive.current);
    });
    const timer = setInterval(lockIfIdle, 60_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [active, lockIfIdle]);

  const unlock = useCallback(() => {
    lastSaved.current = 0;
    markActive();
    setLocked(false);
  }, [markActive]);

  return (
    // Tout toucher de l'écran compte comme une activité (sans intercepter le geste).
    <View style={{ flex: 1 }} onStartShouldSetResponderCapture={() => (markActive(), false)}>
      {children}
      {active && !checked ? <View style={[styles.screen, { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 100 }]} /> : null}
      {active && checked && locked ? <LockScreen onUnlock={unlock} /> : null}
    </View>
  );
}

type Mode = "device" | "password";

function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const { me, login, logout } = useAuth();
  const [mode, setMode] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const prompting = useRef(false);

  const askDevice = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    setError(null);
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: "Déverrouiller Micka",
        promptSubtitle: me ? me.user.fullName : undefined,
        cancelLabel: "Annuler",
      });
      if (result.success) onUnlock();
      else if (result.error === "not_enrolled" || result.error === "passcode_not_set" || result.error === "not_available") setMode("password");
      else if (result.error === "lockout") setError("Trop d'essais : réessayez dans quelques instants, ou utilisez le code du téléphone.");
    } catch {
      setMode("password");
    } finally {
      prompting.current = false;
    }
  }, [me, onUnlock]);

  // Choix du mode : le téléphone a-t-il un verrouillage (empreinte, visage, code, schéma) ?
  useEffect(() => {
    let cancelled = false;
    void LocalAuthentication.getEnrolledLevelAsync()
      .then((level) => level !== LocalAuthentication.SecurityLevel.NONE)
      .catch(() => false)
      .then((secured) => {
        if (cancelled) return;
        setMode(secured ? "device" : "password");
        if (secured) void askDevice();
      });
    return () => {
      cancelled = true;
    };
  }, [askDevice]);

  // Retour dans l'application alors qu'elle est verrouillée : nouvelle demande au téléphone.
  useEffect(() => {
    if (mode !== "device") return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void askDevice();
    });
    return () => sub.remove();
  }, [mode, askDevice]);

  const submitPassword = async () => {
    if (!me || !password) return;
    setBusy(true);
    setError(null);
    try {
      await login(me.user.email ?? me.user.username, password);
      setPassword("");
      onUnlock();
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 0
          ? "Pas de connexion : le mot de passe ne peut pas être vérifié. Activez un verrouillage sur le téléphone (code, empreinte) pour déverrouiller hors connexion."
          : err instanceof ApiError
            ? err.message
            : "Déverrouillage impossible. Veuillez réessayer.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={[styles.screen, { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 100, justifyContent: "center", padding: space(6), gap: space(4) }]}
    >
      <View style={{ alignItems: "center", gap: space(3) }}>
        <Lock size={40} color={colors.primary} />
        <Text style={[styles.title, { textAlign: "center", fontSize: 20 }]}>Application verrouillée</Text>
        <Text style={[styles.muted, { textAlign: "center" }]}>
          {me ? `${me.user.fullName}, ` : ""}l'application s'est verrouillée après 30 minutes d'inactivité. Votre session et vos opérations en attente sont conservées.
        </Text>
      </View>
      <ErrorBanner message={error} />
      {mode === "password" ? (
        <>
          <Field
            label="Mot de passe"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={() => void submitPassword()}
          />
          <Button label="Déverrouiller" icon={Lock} loading={busy} disabled={!password} onPress={() => void submitPassword()} />
        </>
      ) : mode === "device" ? (
        <Button label="Déverrouiller" icon={Lock} onPress={() => void askDevice()} />
      ) : null}
      <Button label="Se déconnecter" icon={LogOut} variant="ghost" onPress={() => void logout()} />
    </KeyboardAvoidingView>
  );
}
