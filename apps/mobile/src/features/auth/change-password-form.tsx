import { passwordSchema } from "@micka/shared";
import { KeyRound } from "lucide-react-native";
import { useState } from "react";
import { Alert, View } from "react-native";
import { Button, ErrorBanner, Field } from "@/components/ui";
import { ApiError, api } from "@/lib/api-client";
import { space } from "@/lib/theme";
import { useAuth } from "./auth-context";

/** Changement de mot de passe (mêmes règles que le Web : 10 caractères minimum, lettre et chiffre). */
export function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const { reloadMe } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError(null);
    const check = passwordSchema.safeParse(next);
    if (!current) return setError("Saisissez votre mot de passe actuel.");
    if (!check.success) return setError(check.error.issues[0]?.message ?? "Mot de passe invalide.");
    if (next !== confirm) return setError("La confirmation ne correspond pas au nouveau mot de passe.");
    setBusy(true);
    try {
      await api.request("/auth/change-password", { method: "POST", body: { currentPassword: current, newPassword: next } });
      setCurrent("");
      setNext("");
      setConfirm("");
      await reloadMe();
      Alert.alert("Mot de passe modifié", "Utilisez désormais votre nouveau mot de passe, ici comme sur le Web.");
      onDone?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Modification impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: space(4) }}>
      <ErrorBanner message={error} />
      <Field label="Mot de passe actuel" value={current} onChangeText={setCurrent} secureTextEntry autoCapitalize="none" editable={!busy} />
      <Field label="Nouveau mot de passe" value={next} onChangeText={setNext} secureTextEntry autoCapitalize="none" hint="10 caractères minimum, avec au moins une lettre et un chiffre." editable={!busy} />
      <Field label="Confirmer le nouveau mot de passe" value={confirm} onChangeText={setConfirm} secureTextEntry autoCapitalize="none" editable={!busy} />
      <Button label="Enregistrer le mot de passe" icon={KeyRound} loading={busy} onPress={() => void submit()} />
    </View>
  );
}
