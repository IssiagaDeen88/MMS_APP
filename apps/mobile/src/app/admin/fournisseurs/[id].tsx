import { formatGnf } from "@micka/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Linking, View } from "react-native";
import { Archive, ArchiveRestore, Banknote, Pencil, Phone } from "@/components/icons";
import { Badge, InfoRow, SectionTitle } from "@/components/lists";
import { Text } from "@/components/text";
import { Button, Card, DetailTitle, ErrorBanner, Screen, styles } from "@/components/ui";
import { SupplierPaymentSheet } from "@/features/admin/supplier-payment-sheet";
import { useSupplier, useSupplierActions, useSupplierEntries } from "@/features/admin/suppliers-api";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { colors, space } from "@/lib/theme";

/** Fiche fournisseur : dette, règlement, coordonnées, modification, archivage, historique du solde. */
export default function SupplierScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { hasPermission } = useAuth();
  const supplier = useSupplier(id);
  const entries = useSupplierEntries(id);
  const { archive } = useSupplierActions();
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s = supplier.data;
  const archived = !!s?.archivedAt;

  async function toggleArchive() {
    if (!s) return;
    setError(null);
    try {
      await archive.mutateAsync({ id: s.id, archived: !archived });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Opération impossible.");
    }
  }

  function confirmArchive() {
    if (!s) return;
    if (archived) return void toggleArchive();
    Alert.alert(`Archiver « ${s.name} » ?`, "La fiche n'apparaîtra plus dans les listes ni dans les recherches. Son historique est conservé et elle pourra être restaurée.", [
      { text: "Annuler", style: "cancel" },
      { text: "Archiver", style: "destructive", onPress: () => void toggleArchive() },
    ]);
  }

  return (
    <Screen edges={["bottom"]}>
      <Stack.Screen options={{ title: s?.name ?? "Fournisseur" }} />
      {supplier.isError ? (
        <ErrorBanner message={supplier.error instanceof ApiError ? supplier.error.message : "Fournisseur introuvable."} />
      ) : !s ? (
        <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />
      ) : (
        <>
          <View style={{ gap: space(1.5) }}>
            <DetailTitle>{s.name}</DetailTitle>
            {archived && <Badge label="Archivé" tone="muted" />}
          </View>
          <ErrorBanner message={error} />

          <Card>
            <InfoRow label="Nous devons" value={formatGnf(s.balance)} strong danger={s.balance > 0} />
            {s.paymentTerms && <InfoRow label="Conditions de paiement" value={s.paymentTerms} />}
            {s.balance > 0 && !archived && hasPermission("purchases.pay") && (
              <View style={{ marginTop: space(3) }}>
                <Button label="Régler" icon={Banknote} onPress={() => setPaying(true)} />
              </View>
            )}
          </Card>

          <Card style={{ gap: space(2) }}>
            {s.contactName && <InfoRow label="Contact" value={s.contactName} />}
            {s.phone && <InfoRow label="Téléphone" value={s.phone} />}
            {s.email && <InfoRow label="E-mail" value={s.email} />}
            {s.address && <InfoRow label="Adresse" value={s.address} />}
            {s.notes && <Text style={styles.muted}>{s.notes}</Text>}
            {!s.contactName && !s.phone && !s.email && !s.address && !s.notes && <Text style={styles.muted}>Aucune coordonnée.</Text>}
            {s.phone && <Button label="Appeler" variant="outline" icon={Phone} onPress={() => void Linking.openURL(`tel:${s.phone}`)} />}
          </Card>

          {((hasPermission("suppliers.update") && !archived) || (hasPermission("suppliers.delete") && (archived || s.balance === 0))) && (
            <View style={{ gap: space(2) }}>
              {hasPermission("suppliers.update") && !archived && (
                <Button label="Modifier" icon={Pencil} variant="outline" onPress={() => router.push({ pathname: "/admin/fournisseurs/formulaire", params: { id: s.id } })} />
              )}
              {hasPermission("suppliers.delete") && (archived || s.balance === 0) && (
                <Button label={archived ? "Restaurer" : "Archiver"} icon={archived ? ArchiveRestore : Archive} variant={archived ? "outline" : "ghost"} loading={archive.isPending} onPress={confirmArchive} />
              )}
            </View>
          )}

          <Card style={{ gap: space(1) }}>
            <SectionTitle>Historique du solde</SectionTitle>
            {entries.isLoading ? (
              <ActivityIndicator color={colors.primary} />
            ) : !entries.data?.items.length ? (
              <Text style={styles.muted}>Aucun mouvement.</Text>
            ) : (
              entries.data.items.map((e) => (
                <View key={e.id} style={{ flexDirection: "row", justifyContent: "space-between", gap: space(3), paddingVertical: space(2), borderTopWidth: 1, borderTopColor: colors.border }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, color: colors.foreground }}>{e.typeLabel}</Text>
                    <Text style={styles.hint} numberOfLines={2}>
                      {formatDateTime(e.createdAt)}
                      {e.reason ? ` · ${e.reason}` : ""}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={{ fontSize: 14, fontWeight: "700", color: e.amount > 0 ? colors.destructive : colors.success }}>
                      {e.amount > 0 ? "+" : "−"}
                      {formatGnf(Math.abs(e.amount))}
                    </Text>
                    <Text style={styles.hint}>solde {formatGnf(e.balanceAfter)}</Text>
                  </View>
                </View>
              ))
            )}
          </Card>

          {paying && <SupplierPaymentSheet supplier={s} onClose={() => setPaying(false)} />}
        </>
      )}
    </Screen>
  );
}
