import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Share, View } from "react-native";
import { Badge, InfoRow, SectionTitle } from "@/components/lists";
import { KeyRound, Lock, Share2, ShieldCheck, UserX, Users } from "@/components/icons";
import { Text } from "@/components/text";
import { Button, Card, DetailTitle, ErrorBanner, Screen, styles } from "@/components/ui";
import { RoleChecklist } from "@/features/admin/role-checklist";
import { STATUS_LABELS, STATUS_TONE, useRolesList, useUser, useUserActions, type StatusAction, type UserDetail } from "@/features/admin/users-api";
import { useAuth, useMe } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { formatDateTime, formatRelative } from "@/lib/format";
import { colors, space } from "@/lib/theme";

/**
 * Fiche d'un utilisateur : état, rôles, connexions ; désactiver ou réactiver (déconnexion immédiate partout),
 * archiver, réinitialiser le mot de passe (mot de passe provisoire à transmettre), changer les rôles.
 * Mêmes règles que le Web : on ne se désactive pas soi-même ; le compte d'un Administrateur général
 * n'est modifiable que par un Administrateur général.
 */

const CONFIRM: Record<StatusAction, { title: string; text: string; button: string }> = {
  disable: {
    title: "Désactiver ce compte ?",
    text: "L'utilisateur est déconnecté immédiatement de tous ses appareils et ne peut plus se connecter. Vous pourrez le réactiver.",
    button: "Désactiver",
  },
  enable: { title: "Réactiver ce compte ?", text: "L'utilisateur pourra de nouveau se connecter avec son mot de passe.", button: "Réactiver" },
  archive: {
    title: "Archiver ce compte ?",
    text: "Le compte est fermé définitivement et n'apparaît plus dans la liste. Son historique reste dans le journal d'audit.",
    button: "Archiver",
  },
};

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

function TemporaryPassword({ user, password, onDone }: { user: UserDetail; password: string; onDone: () => void }) {
  return (
    <Card style={{ gap: space(2), borderColor: colors.primary }}>
      <SectionTitle>Mot de passe provisoire</SectionTitle>
      <Text style={{ fontSize: 22, fontWeight: "700", letterSpacing: 1, color: colors.foreground }} selectable>
        {password}
      </Text>
      <Text style={styles.hint}>
        Transmettez-le à {user.fullName}. Il devra le changer à sa première connexion. Il ne sera plus affiché après avoir quitté cet écran.
      </Text>
      <Button
        label="Envoyer (WhatsApp, SMS…)"
        icon={Share2}
        onPress={() =>
          void Share.share({ message: `Micka : votre identifiant est ${user.username} et votre mot de passe provisoire ${password}. Vous devrez le changer à la connexion.` })
        }
      />
      <Button label="C'est transmis" variant="ghost" onPress={onDone} />
    </Card>
  );
}

export default function UserScreen() {
  const { id, temporaryPassword } = useLocalSearchParams<{ id: string; temporaryPassword?: string }>();
  const me = useMe();
  const { hasPermission } = useAuth();
  const user = useUser(id);
  const roles = useRolesList(hasPermission("users.update"));
  const { changeStatus, resetPassword, setRoles } = useUserActions();
  const [password, setPassword] = useState<string | null>(temporaryPassword ?? null);
  const [roleIds, setRoleIds] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const u = user.data;

  // Rôles cochés : ceux de l'utilisateur, tant que rien n'a été modifié.
  useEffect(() => {
    if (u && roleIds === null) setRoleIds(u.roles.map((r) => r.id));
  }, [u, roleIds]);

  if (user.isError) return <Screen edges={["bottom"]}><ErrorBanner message={errorText(user.error, "Utilisateur introuvable.")} /></Screen>;
  if (!u) return <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />;

  const isSelf = me.user.id === u.id;
  const canTouch = !(u.isSystemAdmin && !me.isSystemAdmin);
  const notArchived = u.status !== "ARCHIVED";
  const canUpdate = hasPermission("users.update") && notArchived && canTouch;
  const canStatus = hasPermission("users.disable") && !isSelf && canTouch;
  const current = u.roles.map((r) => r.id).sort().join();
  const rolesChanged = roleIds !== null && [...roleIds].sort().join() !== current;

  function confirmStatus(action: StatusAction) {
    const c = CONFIRM[action];
    Alert.alert(c.title, `${u!.fullName} : ${c.text}`, [
      { text: "Annuler", style: "cancel" },
      {
        text: c.button,
        style: action === "enable" ? "default" : "destructive",
        onPress: () => {
          setError(null);
          changeStatus.mutate({ id: u!.id, action }, { onError: (err) => setError(errorText(err, "L'opération a échoué.")) });
        },
      },
    ]);
  }

  function confirmReset() {
    Alert.alert("Réinitialiser le mot de passe ?", `Un mot de passe provisoire va être créé pour ${u!.fullName}. Ses connexions en cours sont fermées.`, [
      { text: "Annuler", style: "cancel" },
      {
        text: "Réinitialiser",
        onPress: () => {
          setError(null);
          resetPassword.mutate(u!.id, {
            onSuccess: (res) => setPassword(res.temporaryPassword),
            onError: (err) => setError(errorText(err, "La réinitialisation a échoué.")),
          });
        },
      },
    ]);
  }

  async function saveRoles() {
    if (!roleIds) return;
    setError(null);
    try {
      await setRoles.mutateAsync({ id: u!.id, roleIds });
    } catch (err) {
      setError(errorText(err, "Les rôles n'ont pas pu être enregistrés."));
    }
  }

  return (
    <Screen edges={["bottom"]}>
      <Stack.Screen options={{ title: u.fullName }} />
      <DetailTitle>{u.fullName}</DetailTitle>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space(1.5) }}>
        <Badge label={STATUS_LABELS[u.status]} tone={STATUS_TONE[u.status]} />
        {u.locked && <Badge label="Bloqué" tone="danger" />}
        {isSelf && <Badge label="Votre compte" tone="muted" />}
      </View>

      <ErrorBanner message={error} />
      {password && <TemporaryPassword user={u} password={password} onDone={() => setPassword(null)} />}

      <Card>
        <InfoRow label="Identifiant" value={u.username} />
        {u.email && <InfoRow label="E-mail" value={u.email} />}
        {u.phone && <InfoRow label="Téléphone" value={u.phone} />}
        {u.branch && <InfoRow label="Agence" value={u.branch.name} />}
        <InfoRow label="Dernière connexion" value={u.lastLoginAt ? formatRelative(u.lastLoginAt) : "Jamais"} />
        <InfoRow label="Appareils connectés" value={String(u.activeSessions)} />
        <InfoRow label="Créé le" value={`${formatDateTime(u.createdAt)}${u.createdBy ? ` par ${u.createdBy.fullName}` : ""}`} />
        {u.mustChangePassword && (
          <View style={{ flexDirection: "row", gap: space(2), marginTop: space(2) }}>
            <KeyRound size={16} color="#92400e" />
            <Text style={{ flex: 1, fontSize: 13, color: "#92400e" }}>Mot de passe provisoire : à changer à la prochaine connexion.</Text>
          </View>
        )}
        {u.locked && (
          <View style={{ flexDirection: "row", gap: space(2), marginTop: space(2) }}>
            <Lock size={16} color={colors.destructive} />
            <Text style={{ flex: 1, fontSize: 13, color: colors.destructive }}>
              Bloqué jusqu'à {u.lockedUntil ? formatDateTime(u.lockedUntil) : "—"} (trop de tentatives). Une réinitialisation le débloque.
            </Text>
          </View>
        )}
      </Card>

      {!canTouch && (
        <Card style={{ flexDirection: "row", gap: space(2) }}>
          <ShieldCheck size={18} color={colors.primary} />
          <Text style={[styles.muted, { flex: 1 }]}>Ce compte est celui d'un Administrateur général : seul un autre administrateur peut le modifier.</Text>
        </Card>
      )}

      {(canStatus || (canUpdate && !isSelf)) && (
        <View style={{ gap: space(2) }}>
          {canUpdate && !isSelf && <Button label="Réinitialiser le mot de passe" variant="outline" icon={KeyRound} loading={resetPassword.isPending} onPress={confirmReset} />}
          {canStatus &&
            (u.status === "ACTIVE" ? (
              <Button label="Désactiver le compte" variant="danger" icon={UserX} loading={changeStatus.isPending} onPress={() => confirmStatus("disable")} />
            ) : (
              <Button label="Réactiver le compte" variant="outline" icon={Users} loading={changeStatus.isPending} onPress={() => confirmStatus("enable")} />
            ))}
          {canStatus && notArchived && <Button label="Archiver le compte" variant="ghost" onPress={() => confirmStatus("archive")} />}
        </View>
      )}

      <Card style={{ gap: space(2) }}>
        <SectionTitle>Rôles</SectionTitle>
        {canUpdate && roles.data && roleIds ? (
          <>
            <RoleChecklist roles={roles.data} value={roleIds} onChange={setRoleIds} canAssignSystem={me.isSystemAdmin} />
            {rolesChanged && <Button label="Enregistrer les rôles" loading={setRoles.isPending} disabled={roleIds.length === 0} onPress={() => void saveRoles()} />}
            {roleIds.length === 0 && <Text style={styles.error}>Attribuez au moins un rôle.</Text>}
          </>
        ) : canUpdate && roles.isLoading ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <Text style={styles.muted}>{u.roles.map((r) => r.name).join(", ") || "Aucun rôle"}</Text>
        )}
      </Card>
    </Screen>
  );
}
