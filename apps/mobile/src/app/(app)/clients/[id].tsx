import { formatGnf } from "@micka/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Banknote, Phone } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Linking, View } from "react-native";
import { Text } from "@/components/text";
import { InfoRow, ListRow, SectionTitle } from "@/components/lists";
import { Button, Card, DetailTitle, ErrorBanner, Screen, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { useBalanceEntries, useCustomer, useCustomerPayment, useSales } from "@/features/data";
import { PaymentSheet } from "@/features/sales/payment-sheet";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { colors, space } from "@/lib/theme";

/** Fiche client : coordonnées, créance et plafond, règlement de la créance, mouvements du solde, dernières ventes. */
export default function CustomerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { hasPermission } = useAuth();
  const customer = useCustomer(id);
  const entries = useBalanceEntries(id);
  const sales = useSales({ customerId: id }, hasPermission("sales.view"));
  const c = customer.data;
  const recent = sales.data?.pages[0]?.items.slice(0, 5) ?? [];
  const pay = useCustomerPayment();
  const [paying, setPaying] = useState(false);

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: c?.name ?? "Client" }} />
      {customer.isError ? (
        <ErrorBanner message={customer.error instanceof ApiError ? customer.error.message : "Client introuvable."} />
      ) : !c ? (
        <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />
      ) : (
        <>
          <DetailTitle>{c.name}</DetailTitle>

          <Card>
            <InfoRow label="Doit" value={formatGnf(c.balance)} strong danger={c.overLimit} />
            <InfoRow label="Plafond de crédit" value={c.creditLimit ? formatGnf(c.creditLimit) : "Pas de crédit"} />
            {c.creditLimit > 0 && <InfoRow label="Crédit disponible" value={formatGnf(c.availableCredit)} />}
            {c.overLimit && <Text style={{ color: colors.destructive, fontSize: 13, marginTop: space(1) }}>Ce client a dépassé son plafond de crédit.</Text>}
            {c.balance > 0 && !c.archivedAt && hasPermission("cash.collect") && (
              <View style={{ marginTop: space(3) }}>
                <Button label="Encaisser un règlement" icon={Banknote} onPress={() => setPaying(true)} />
              </View>
            )}
          </Card>

          <PaymentSheet
            visible={paying}
            title="Règlement du client"
            subtitle={`${c.name} doit ${formatGnf(c.balance)}`}
            due={c.balance}
            amountHint="Tout ou partie de la dette : les factures les plus anciennes sont réglées en premier."
            onClose={() => setPaying(false)}
            onSubmit={(body) => pay.mutateAsync({ customerId: c.id, ...body })}
          />

          {(c.phone || c.email || c.address || c.notes) && (
            <Card style={{ gap: space(2) }}>
              {c.phone && <InfoRow label="Téléphone" value={c.phone} />}
              {c.email && <InfoRow label="E-mail" value={c.email} />}
              {c.address && <InfoRow label="Adresse" value={c.address} />}
              {c.notes && <Text style={styles.muted}>{c.notes}</Text>}
              {c.phone && <Button label="Appeler" variant="outline" icon={Phone} onPress={() => void Linking.openURL(`tel:${c.phone}`)} />}
            </Card>
          )}

          {hasPermission("sales.view") && (
            <View style={{ gap: space(2) }}>
              <SectionTitle>Dernières ventes</SectionTitle>
              {sales.isLoading ? (
                <ActivityIndicator color={colors.primary} />
              ) : recent.length === 0 ? (
                <Text style={styles.muted}>Aucune vente.</Text>
              ) : (
                recent.map((s) => (
                  <ListRow
                    key={s.id}
                    title={`Vente ${s.number}`}
                    subtitle={formatDateTime(s.createdAt)}
                    right={formatGnf(s.total)}
                    rightHint={s.status === "CANCELLED" ? "annulée" : s.due > 0 ? `reste ${formatGnf(s.due)}` : "payée"}
                    onPress={() => router.push({ pathname: "/ventes/[id]", params: { id: s.id } })}
                  />
                ))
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
        </>
      )}
    </Screen>
  );
}
