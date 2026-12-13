import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator } from "react-native";
import { UserPlus } from "@/components/icons";
import { SectionTitle } from "@/components/lists";
import { Text } from "@/components/text";
import { Button, Card, ErrorBanner, Field, Screen, styles } from "@/components/ui";
import { RoleChecklist } from "@/features/admin/role-checklist";
import { useRolesList, useUserActions } from "@/features/admin/users-api";
import { useMe } from "@/features/auth/auth-context";
import { useOffline } from "@/features/offline/offline-context";
import { ApiError } from "@/lib/api-client";
import { colors, space } from "@/lib/theme";

/**
 * Nouvel utilisateur : nom, identifiant, e-mail et téléphone facultatifs, au moins un rôle.
 * Le serveur crée un mot de passe provisoire, affiché sur la fiche qui s'ouvre ensuite.
 */
export default function NewUserScreen() {
  const router = useRouter();
  const me = useMe();
  const { online } = useOffline();
  const roles = useRolesList();
  const { create } = useUserActions();
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    if (!online) return setError("Hors connexion : un compte se crée avec le réseau.");
    if (!fullName.trim()) return setError("Indiquez le nom complet.");
    if (!username.trim()) return setError("Indiquez l'identifiant de connexion.");
    if (roleIds.length === 0) return setError("Attribuez au moins un rôle.");
    try {
      const res = await create.mutateAsync({
        fullName: fullName.trim(),
        username: username.trim(),
        email: email.trim() || null,
        phone: phone.trim() || null,
        roleIds,
      });
      router.replace({ pathname: "/admin/utilisateurs/[id]", params: { id: res.user.id, temporaryPassword: res.temporaryPassword } });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Le compte n'a pas pu être créé.");
    }
  }

  return (
    <Screen edges={["bottom"]}>
      <Field label="Nom complet" value={fullName} onChangeText={setFullName} placeholder="Ex. Aïssatou Sylla" autoCapitalize="words" />
      <Field label="Identifiant de connexion" value={username} onChangeText={setUsername} placeholder="Ex. aissatou" autoCapitalize="none" autoCorrect={false} hint="Lettres, chiffres, point, tiret : c'est ce que l'employé saisit pour se connecter." />
      <Field label="E-mail (facultatif)" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
      <Field label="Téléphone (facultatif)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="Ex. 620 00 00 00" />

      <Card style={{ gap: space(2) }}>
        <SectionTitle>Rôles</SectionTitle>
        {roles.isLoading ? (
          <ActivityIndicator color={colors.primary} />
        ) : roles.data ? (
          <RoleChecklist roles={roles.data} value={roleIds} onChange={setRoleIds} canAssignSystem={me.isSystemAdmin} />
        ) : (
          <Text style={styles.muted}>Rôles indisponibles.</Text>
        )}
      </Card>

      <ErrorBanner message={error} />
      <Button label="Créer le compte" icon={UserPlus} loading={create.isPending} onPress={() => void submit()} />
      <Text style={[styles.hint, { textAlign: "center" }]}>Un mot de passe provisoire sera affiché : à transmettre à l'employé.</Text>
    </Screen>
  );
}
