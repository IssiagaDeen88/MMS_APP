import Constants from "expo-constants";
import { KeyRound, LogOut } from "lucide-react-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";
import { Button, Card, Screen, Title, styles } from "@/components/ui";
import { useAuth, useMe } from "@/features/auth/auth-context";
import { ChangePasswordForm } from "@/features/auth/change-password-form";
import { api } from "@/lib/api-client";
import { colors, space } from "@/lib/theme";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space(3), paddingVertical: space(1.5) }}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={{ fontSize: 14, color: colors.foreground, flexShrink: 1, textAlign: "right" }}>{value}</Text>
    </View>
  );
}

/** Mon compte : identité, rôles, mot de passe, déconnexion. */
export default function AccountScreen() {
  const me = useMe();
  const { logout } = useAuth();
  const [changing, setChanging] = useState(false);

  function confirmLogout() {
    Alert.alert("Se déconnecter ?", "Vous devrez saisir à nouveau votre identifiant et votre mot de passe.", [
      { text: "Annuler", style: "cancel" },
      { text: "Se déconnecter", style: "destructive", onPress: () => void logout() },
    ]);
  }

  return (
    <Screen>
      <Title subtitle={me.user.email ?? me.user.username}>{me.user.fullName}</Title>
      <Card>
        <Row label="Identifiant" value={me.user.username} />
        <Row label="Entreprise" value={me.company.name} />
        {me.branch && <Row label="Agence" value={me.branch.name} />}
        <Row label="Rôle" value={me.roles.map((r) => r.name).join(", ") || "—"} />
      </Card>

      <Card style={{ gap: space(3) }}>
        {changing ? (
          <>
            <Text style={{ fontSize: 16, fontWeight: "600", color: colors.foreground }}>Changer mon mot de passe</Text>
            <ChangePasswordForm onDone={() => setChanging(false)} />
            <Button label="Annuler" variant="ghost" onPress={() => setChanging(false)} />
          </>
        ) : (
          <Button label="Changer mon mot de passe" variant="outline" icon={KeyRound} onPress={() => setChanging(true)} />
        )}
      </Card>

      <Button label="Se déconnecter" variant="danger" icon={LogOut} onPress={confirmLogout} />
      <Text style={[styles.hint, { textAlign: "center" }]}>
        Version {Constants.expoConfig?.version ?? "—"}
        {__DEV__ ? ` · ${api.baseUrl}` : ""}
      </Text>
    </Screen>
  );
}
