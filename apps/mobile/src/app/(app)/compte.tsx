import { formatGnf } from "@micka/shared";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { CloudUpload, KeyRound, LogOut, Wallet } from "@/components/icons";
import { useState } from "react";
import { Alert, View } from "react-native";
import { Text } from "@/components/text";
import { Button, Card, Screen, Title, styles } from "@/components/ui";
import { AdminLinks } from "@/features/admin/admin-links";
import { useAuth, useMe } from "@/features/auth/auth-context";
import { ChangePasswordForm } from "@/features/auth/change-password-form";
import { EXPENSES_HREF } from "@/features/expenses/api";
import { useOffline } from "@/features/offline/offline-context";
import { useSales } from "@/features/data";
import { useServiceOrders } from "@/features/services/api";
import { api } from "@/lib/api-client";
import { colors, space } from "@/lib/theme";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space(3), paddingVertical: space(1.5) }}>
      <Text style={[styles.muted, { flexShrink: 1 }]}>{label}</Text>
      <Text style={{ fontSize: 14, color: colors.foreground, flexShrink: 1, maxWidth: "65%", textAlign: "right" }}>{value}</Text>
    </View>
  );
}

/** Date du jour (Conakry = UTC), au format attendu par l'API. */
const today = () => new Date().toISOString().slice(0, 10);

/** Historique personnel : mes ventes du jour et mes prestations en cours (selon les droits). */
function MyDay() {
  const me = useMe();
  const router = useRouter();
  const { hasPermission } = useAuth();
  const canSales = hasPermission("sales.view");
  const canServices = hasPermission("services.view");
  const day = today();
  const sales = useSales({ sellerId: me.user.id, from: day, to: day }, canSales);
  const orders = useServiceOrders({ q: "", state: "open", mine: true }, canServices);
  if (!canSales && !canServices) return null;
  const s = sales.data?.pages[0];
  const o = orders.data?.pages[0];
  return (
    <Card style={{ gap: space(1) }}>
      <Text style={{ fontSize: 16, fontWeight: "600", color: colors.foreground }}>Mon activité du jour</Text>
      {canSales && (
        <>
          <Row label="Mes ventes" value={s ? String(s.total) : "…"} />
          <Row label="Montant vendu" value={s ? formatGnf(s.summary.total) : "…"} />
          <Row label="Encaissé" value={s ? formatGnf(s.summary.paid) : "…"} />
        </>
      )}
      {canServices && <Row label="Mes prestations en cours" value={o ? String(o.total) : "…"} />}
      <View style={{ gap: space(2), marginTop: space(2) }}>
        {canSales && <Button label="Voir mes ventes" variant="outline" onPress={() => router.push("/ventes")} />}
        {canServices && <Button label="Voir mes prestations" variant="outline" onPress={() => router.push("/prestations")} />}
      </View>
    </Card>
  );
}

/** Dépenses : saisie (droit « Enregistrer une dépense »), suivi et validation selon les droits. */
function MyExpenses() {
  const router = useRouter();
  const { hasPermission } = useAuth();
  const canCreate = hasPermission("finance.expense_create");
  const canValidate = hasPermission("finance.expense_validate");
  if (!canCreate && !canValidate && !hasPermission("finance.view")) return null;
  return (
    <Card style={{ gap: space(2) }}>
      <Text style={{ fontSize: 16, fontWeight: "600", color: colors.foreground }}>Dépenses</Text>
      {canCreate && <Button label="Nouvelle dépense" icon={Wallet} onPress={() => router.push("/depenses/nouvelle")} />}
      <Button label={canValidate ? "Voir et valider les dépenses" : canCreate ? "Voir mes dépenses" : "Voir les dépenses"} variant="outline" onPress={() => router.push(EXPENSES_HREF)} />
    </Card>
  );
}

/** Mon compte : identité, rôles, activité du jour, mot de passe, déconnexion. */
export default function AccountScreen() {
  const me = useMe();
  const { logout, hasPermission } = useAuth();
  const router = useRouter();
  const { queue } = useOffline();
  const waiting = queue.pending + queue.refused;
  const [changing, setChanging] = useState(false);

  function confirmLogout() {
    const ops = waiting > 0 ? ` ${waiting} opération${waiting > 1 ? "s" : ""} faite${waiting > 1 ? "s" : ""} hors connexion reste${waiting > 1 ? "nt" : ""} sur ce téléphone : elle${waiting > 1 ? "s" : ""} partira${waiting > 1 ? "ont" : ""} à votre prochaine connexion.` : "";
    Alert.alert("Se déconnecter ?", `Vous devrez saisir à nouveau votre identifiant et votre mot de passe.${ops}`, [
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

      <MyDay />
      <MyExpenses />
      <AdminLinks />
      {(hasPermission("sales.create") || hasPermission("services.create") || waiting > 0) && (
        <Button label={waiting > 0 ? `Opérations hors ligne (${waiting})` : "Opérations hors ligne"} variant="outline" icon={CloudUpload} onPress={() => router.push("/operations")} />
      )}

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
