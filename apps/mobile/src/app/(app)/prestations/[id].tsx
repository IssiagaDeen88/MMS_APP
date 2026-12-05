import { formatGnf, type ServiceOrderStatus } from "@micka/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Banknote, UserCog } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { Text } from "@/components/text";
import { Badge, InfoRow, ListRow, SectionTitle } from "@/components/lists";
import { Sheet } from "@/components/sheet";
import { Button, Card, DetailTitle, ErrorBanner, Screen, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { PaymentSheet } from "@/features/sales/payment-sheet";
import { STATUS_TONE, formatDay, useAssignees, useServiceOrder, useServiceOrderActions, type ServiceOrder } from "@/features/services/api";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { colors, space } from "@/lib/theme";

/** Fiche d'une prestation : suivi, montants, paiements, historique ; statut, attribution, encaissement. */

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

/** Libellé du bouton selon le changement de statut (retour en arrière : bouton secondaire). */
function transitionLabel(from: ServiceOrderStatus, to: ServiceOrderStatus): { label: string; back: boolean } {
  if (to === "IN_PROGRESS") return from === "DONE" ? { label: "Reprendre le travail", back: true } : { label: "Commencer le travail", back: false };
  if (to === "PENDING") return { label: "Remettre en attente", back: true };
  if (to === "DONE") return { label: "Marquer comme terminée", back: false };
  return { label: "Livrer au client", back: false };
}

export default function ServiceOrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { hasPermission } = useAuth();
  const query = useServiceOrder(id);
  const actions = useServiceOrderActions();
  const [sheet, setSheet] = useState<"pay" | "assign" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const o = query.data;

  async function changeStatus(order: ServiceOrder, to: Exclude<ServiceOrderStatus, "CANCELLED">) {
    setError(null);
    try {
      await actions.setStatus.mutateAsync({ id: order.id, status: to });
    } catch (err) {
      setError(errorText(err, "Changement de statut impossible."));
    }
  }

  function onTransition(order: ServiceOrder, to: ServiceOrderStatus) {
    if (to === "CANCELLED") return;
    if (to === "DELIVERED" && order.due > 0) {
      Alert.alert(
        "Livrer à crédit ?",
        `Il reste ${formatGnf(order.due)} à payer. Ce montant sera ajouté au compte de ${order.customer?.name ?? "ce client"}.`,
        [
          { text: "Annuler", style: "cancel" },
          { text: "Livrer", onPress: () => void changeStatus(order, to) },
        ],
      );
      return;
    }
    void changeStatus(order, to);
  }

  return (
    <Screen edges={["bottom"]}>
      <Stack.Screen options={{ title: o ? o.number : "Prestation" }} />
      {query.isError ? (
        <ErrorBanner message={errorText(query.error, "Prestation introuvable.")} />
      ) : !o ? (
        <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />
      ) : (
        <>
          <View style={{ gap: space(1.5) }}>
            <DetailTitle>{o.service.name}</DetailTitle>
            <Text style={styles.muted}>
              {o.number} · {formatDateTime(o.createdAt)} · {o.createdBy}
            </Text>
            <View style={{ flexDirection: "row", gap: space(1.5) }}>
              <Badge label={o.statusLabel} tone={STATUS_TONE[o.status]} />
              {o.late && <Badge label="En retard" tone="danger" />}
            </View>
          </View>

          <ErrorBanner message={error} />

          {o.cancellation && (
            <Card style={{ backgroundColor: colors.destructiveSoft, borderColor: colors.destructive }}>
              <Text style={{ color: colors.destructive }}>
                Annulée le {formatDateTime(o.cancellation.at)} par {o.cancellation.by}
                {o.cancellation.reason ? ` : ${o.cancellation.reason}` : ""}
              </Text>
            </Card>
          )}

          {/* Actions */}
          {(o.nextStatuses.length > 0 || o.canPay || o.canAssign) && (
            <View style={{ gap: space(2) }}>
              {o.nextStatuses.map((to) => {
                const t = transitionLabel(o.status, to);
                const blocked = to === "DELIVERED" && o.due > 0 && !o.canDeliverOnCredit;
                return (
                  <View key={to} style={{ gap: space(1) }}>
                    <Button label={t.label} variant={t.back ? "outline" : "primary"} onPress={() => onTransition(o, to)} loading={actions.setStatus.isPending && actions.setStatus.variables?.status === to} disabled={blocked || actions.setStatus.isPending} />
                    {blocked && <Text style={styles.hint}>Reste à payer {formatGnf(o.due)} : encaissez le solde avant la livraison{o.customer ? " (vous n'avez pas le droit de livrer à crédit)" : " (client non identifié)"}.</Text>}
                  </View>
                );
              })}
              {o.canPay && <Button label={`Encaisser (reste ${formatGnf(o.due)})`} variant="outline" icon={Banknote} onPress={() => setSheet("pay")} />}
              {o.canAssign && <Button label={o.assignedTo ? "Changer l'employé" : "Attribuer à un employé"} variant="ghost" icon={UserCog} onPress={() => setSheet("assign")} />}
            </View>
          )}

          <Card>
            <InfoRow label="Client" value={o.customer?.name ?? "Sans client"} />
            {o.customer?.phone && <InfoRow label="Téléphone" value={o.customer.phone} />}
            <InfoRow label="Employé" value={o.assignedTo?.fullName ?? "Non attribuée"} />
            {o.dueAt && <InfoRow label="Date promise" value={formatDay(o.dueAt)} danger={o.late} />}
            {o.deliveredAt && <InfoRow label="Livrée le" value={formatDateTime(o.deliveredAt)} />}
            {o.description ? <Text style={[styles.muted, { marginTop: space(2) }]}>{o.description}</Text> : null}
            {o.customer && hasPermission("customers.view") && <Button label="Voir la fiche du client" variant="ghost" onPress={() => router.push({ pathname: "/clients/[id]", params: { id: o.customer!.id } })} />}
          </Card>

          <Card>
            <InfoRow label="Prix" value={formatGnf(o.price)} />
            {o.discount > 0 && <InfoRow label="Remise" value={`− ${formatGnf(o.discount)}`} />}
            <InfoRow label="Total" value={formatGnf(o.total)} strong />
            <InfoRow label="Payé" value={formatGnf(o.paidAmount)} />
            {o.creditAmount > 0 && <InfoRow label="Livrée à crédit" value={formatGnf(o.creditAmount)} />}
            {o.due > 0 && <InfoRow label="Reste à payer" value={formatGnf(o.due)} strong danger />}
          </Card>

          {o.payments.length > 0 && (
            <Card style={{ gap: space(1) }}>
              <SectionTitle>Paiements</SectionTitle>
              {o.payments.map((p) => (
                <View key={p.id} style={{ flexDirection: "row", justifyContent: "space-between", gap: space(3), paddingVertical: space(1.5), borderTopWidth: 1, borderTopColor: colors.border, opacity: p.cancelled ? 0.5 : 1 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, color: colors.foreground }}>
                      {p.receiptNumber} · {p.method}
                      {p.type === "refund" ? " · remboursement" : ""}
                      {p.cancelled ? " (annulé)" : ""}
                    </Text>
                    <Text style={styles.hint}>
                      {formatDateTime(p.createdAt)} · {p.by}
                      {p.reference ? ` · réf. ${p.reference}` : ""}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 14, fontWeight: "600", color: p.amount < 0 ? colors.destructive : colors.foreground }}>{formatGnf(p.amount)}</Text>
                </View>
              ))}
            </Card>
          )}

          {o.history.length > 0 && (
            <Card style={{ gap: space(1) }}>
              <SectionTitle>Historique</SectionTitle>
              {o.history.map((h) => (
                <View key={h.id} style={{ paddingVertical: space(1.5), borderTopWidth: 1, borderTopColor: colors.border }}>
                  <Text style={{ fontSize: 14, color: colors.foreground }}>{h.toLabel}</Text>
                  <Text style={styles.hint}>
                    {formatDateTime(h.at)} · {h.by}
                    {h.note ? ` · ${h.note}` : ""}
                  </Text>
                </View>
              ))}
            </Card>
          )}

          <PaymentSheet
            visible={sheet === "pay"}
            title="Encaisser"
            subtitle={`${o.number} · reste à payer ${formatGnf(o.due)}`}
            due={o.due}
            amountHint="Acompte ou solde : au plus le reste à payer."
            onClose={() => setSheet(null)}
            onSubmit={(body) => actions.pay.mutateAsync({ id: o.id, ...body })}
          />
          <AssignSheet order={o} visible={sheet === "assign"} onClose={() => setSheet(null)} />
        </>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Attribution à un employé
// ---------------------------------------------------------------------------

function AssignSheet({ order: o, visible, onClose }: { order: ServiceOrder; visible: boolean; onClose: () => void }) {
  const { me } = useAuth();
  const { assign } = useServiceOrderActions();
  const assignees = useAssignees(visible);
  const [error, setError] = useState<string | null>(null);

  async function pick(assignedToId: string | null) {
    setError(null);
    try {
      await assign.mutateAsync({ id: o.id, assignedToId });
      onClose();
    } catch (err) {
      setError(errorText(err, "Attribution impossible."));
    }
  }

  return (
    <Sheet visible={visible} title="Attribuer la prestation" subtitle={o.assignedTo ? `Actuellement : ${o.assignedTo.fullName}` : "Non attribuée"} onClose={onClose}>
      <ErrorBanner message={error} />
      {assignees.isLoading ? (
        <ActivityIndicator color={colors.primary} />
      ) : (
        <View style={{ gap: space(2) }}>
          {o.assignedTo && <ListRow title="Personne" subtitle="Retirer l'attribution" onPress={assign.isPending ? undefined : () => void pick(null)} />}
          {(assignees.data ?? []).map((a) => (
            <ListRow
              key={a.id}
              title={a.id === me?.user.id ? `${a.fullName} (moi)` : a.fullName}
              badge={a.id === o.assignedTo?.id ? <Badge label="Actuel" tone="success" /> : undefined}
              onPress={assign.isPending || a.id === o.assignedTo?.id ? undefined : () => void pick(a.id)}
            />
          ))}
        </View>
      )}
    </Sheet>
  );
}
