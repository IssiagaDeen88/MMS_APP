import { Eye, EyeOff, LogIn } from "lucide-react-native";
import { useRef, useState } from "react";
import { Image, KeyboardAvoidingView, Platform, Pressable, View, type TextInputInstance } from "react-native";
import { Text } from "@/components/text";
import { Button, Card, ErrorBanner, Field, Screen, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError, api } from "@/lib/api-client";
import { colors, space } from "@/lib/theme";

/** Connexion avec les mêmes comptes que la plateforme Web (e-mail ou identifiant). */
export default function LoginScreen() {
  const { login, signOutReason } = useAuth();
  const [loginValue, setLoginValue] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(signOutReason === "expired" ? "Votre session a expiré. Veuillez vous reconnecter." : null);
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<TextInputInstance>(null);

  async function submit() {
    if (!loginValue.trim() || !password) {
      setError("Saisissez votre identifiant et votre mot de passe.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await login(loginValue.trim(), password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Connexion impossible. Veuillez réessayer.");
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen edges={["top", "bottom"]} style={{ flexGrow: 1, justifyContent: "center", gap: space(6) }}>
        <View style={{ alignItems: "center", gap: space(2) }}>
          <Image source={require("../../assets/images/logo-mms.png")} style={{ width: 220, height: 106 }} resizeMode="contain" />
          <Text style={[styles.muted, { textAlign: "center" }]}>Connectez-vous avec votre compte de la plateforme.</Text>
        </View>
        <Card style={{ gap: space(4) }}>
          <ErrorBanner message={error} />
          <Field
            label="E-mail ou identifiant"
            value={loginValue}
            onChangeText={setLoginValue}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            editable={!busy}
          />
          <View>
            <Field
              ref={passwordRef}
              label="Mot de passe"
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!visible}
              autoCapitalize="none"
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={() => void submit()}
              editable={!busy}
              style={{ paddingRight: 48 }}
            />
            <Pressable
              onPress={() => setVisible((v) => !v)}
              accessibilityLabel={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
              style={{ position: "absolute", right: 4, bottom: 4, height: 40, width: 40, alignItems: "center", justifyContent: "center" }}
            >
              {visible ? <EyeOff size={20} color={colors.mutedForeground} /> : <Eye size={20} color={colors.mutedForeground} />}
            </Pressable>
          </View>
          <Button label="Se connecter" icon={LogIn} loading={busy} onPress={() => void submit()} />
        </Card>
        {__DEV__ && <Text style={[styles.hint, { textAlign: "center" }]}>Serveur : {api.baseUrl}</Text>}
      </Screen>
    </KeyboardAvoidingView>
  );
}
