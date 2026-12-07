import { formatGnf } from "@micka/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { Text } from "@/components/text";
import { Badge, InfoRow, SectionTitle } from "@/components/lists";
import { Button, Card, DetailTitle, ErrorBanner, Screen, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { useSale } from "@/features/data";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { colors, space } from "@/lib/theme";

/** Détail d'une vente : articles, totaux, paiements, retours, annulation. */

const qty = (q: number) => q.toLocaleString("fr-FR", { maximumFractionDigits: 3 });

export default function SaleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { hasPermission } = useAuth();
  const sale = useSale(id);
  const s = sale.data;

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: s ? `Vente ${s.number}` : "Vente" }} />
      {sale.isError ? (
        <ErrorBanner message={sale.error instanceof ApiError ? sale.error.message : "Vente introuvable."} />
      ) : !s ? (
        <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />
      ) : (
        <>
          <View style={{ gap: space(1.5) }}>
            <DetailTitle>Vente {s.number}</DetailTitle>
            <Text style={styles.muted}>
              {formatDateTime(s.createdAt)} · {s.seller.fullName}
              {s.cashRegister ? ` · ${s.cashRegister}` : ""}
            </Text>
            {s.status === "CANCELLED" ? <Badge label="Annulée" tone="muted" /> : <Badge label={s.paymentStatusLabel} tone={s.due > 0 ? "warning" : "success"} />}
          </View>

          {s.cancellation && (
            <Card style={{ backgroundColor: colors.destructiveSoft, borderColor: colors.destructive }}>
              <Text style={{ color: colors.destructive }}>
                Annulée le {formatDateTime(s.cancellation.at)} par {s.cancellation.by}
                {s.cancellation.reason ? ` : ${s.cancellation.reason}` : ""}
              </Text>
            </Card>
          )}

          <Card>
            <InfoRow label="Client" value={s.customer?.name ?? "Client comptoir"} />
            {s.customer?.phone && <InfoRow label="Téléphone" value={s.customer.phone} />}
            {s.customer && hasPermission("customers.view") && <Button label="Voir la fiche du client" variant="ghost" onPress={() => router.push({ pathname: "/clients/[id]", params: { id: s.customer!.id } })} />}
          </Card>

          <Card style={{ gap: space(1) }}>
            <SectionTitle>Articles</SectionTitle>
            {s.items.map((i) => (
              <View key={i.id} style={{ flexDirection: "row", justifyContent: "space-between", gap: space(3), paddingVertical: space(2), borderTopWidth: 1, borderTopColor: colors.border }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, color: colors.foreground }}>{i.description}</Text>
                  {i.serviceOrder && (
                    <Text
                      style={[styles.hint, { color: colors.primary, fontWeight: "600" }]}
                      onPress={hasPermission("services.view") ? () => router.push({ pathname: "/prestations/[id]", params: { id: i.serviceOrder!.id } }) : undefined}
                    >
                      Prestation {i.serviceOrder.number}
                    </Text>
                  )}
                  <Text style={styles.hint}>
                    {qty(i.quantity)}
                    {i.unit ? ` ${i.unit}` : ""} × {formatGnf(i.unitPrice)}
                    {i.discountAmount ? ` · remise ${formatGnf(i.discountAmount)}` : ""}
                    {i.returnedQuantity ? ` · ${qty(i.returnedQuantity)} retourné` : ""}
                  </Text>
                </View>
                <Text style={{ fontSize: 14, fontWeight: "600", color: colors.foreground, maxWidth: "40%", textAlign: "right" }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{formatGnf(i.lineTotal)}</Text>
              </View>
            ))}
          </Card>

          <Card>
            <InfoRow label="Sous-total" value={formatGnf(s.subtotal)} />
            {s.discountTotal > 0 && <InfoRow label="Remises" value={`− ${formatGnf(s.discountTotal)}`} />}
            {s.vatTotal > 0 && <InfoRow label="TVA" value={formatGnf(s.vatTotal)} />}
            <InfoRow label="Total" value={formatGnf(s.total)} strong />
            {s.returnedAmount > 0 && <InfoRow label="Retourné" value={`− ${formatGnf(s.returnedAmount)}`} />}
            <InfoRow label="Encaissé" value={formatGnf(s.paidAmount)} />
            {s.due > 0 && s.status !== "CANCELLED" && <InfoRow label="Reste dû" value={formatGnf(s.due)} strong danger />}
          </Card>

          {s.payments.length > 0 && (
            <Card style={{ gap: space(1) }}>
              <SectionTitle>Paiements</SectionTitle>
              {s.payments.map((p) => (
                <View key={p.id} style={{ flexDirection: "row", justifyContent: "space-between", gap: space(3), paddingVertical: space(1.5), borderTopWidth: 1, borderTopColor: colors.border, opacity: p.cancelled ? 0.5 : 1 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, color: colors.foreground }}>
                      {p.method}
                      {p.type === "receipt" ? " · règlement ultérieur" : p.type === "refund" ? " · remboursement" : ""}
                      {p.cancelled ? " (annulé)" : ""}
                    </Text>
                    <Text style={styles.hint}>
                      {formatDateTime(p.createdAt)}
                      {p.reference ? ` · réf. ${p.reference}` : ""}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 14, fontWeight: "600", color: p.amount < 0 ? colors.destructive : colors.foreground }}>{formatGnf(p.amount)}</Text>
                </View>
              ))}
            </Card>
          )}

          {s.returns.length > 0 && (
            <Card style={{ gap: space(1) }}>
              <SectionTitle>Retours</SectionTitle>
              {s.returns.map((r) => (
                <InfoRow key={r.id} label={`${r.number} · ${formatDateTime(r.createdAt)}`} value={formatGnf(r.total)} />
              ))}
            </Card>
          )}
          {s.note ? <Text style={styles.muted}>Note : {s.note}</Text> : null}
        </>
      )}
    </Screen>
  );
}
