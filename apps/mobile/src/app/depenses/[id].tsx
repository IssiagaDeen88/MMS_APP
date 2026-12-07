import { formatGnf } from "@micka/shared";
import { Stack, useLocalSearchParams } from "expo-router";
import { CircleCheck, CircleX, Paperclip, Undo2 } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { Badge, InfoRow } from "@/components/lists";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { Button, Card, DetailTitle, ErrorBanner, Field, Screen, styles } from "@/components/ui";
import { STATUS_TONE, useExpense, useExpenseActions, type Expense } from "@/features/expenses/api";
import { formatDay } from "@/features/services/api";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { colors, space } from "@/lib/theme";

/** Fiche d'une dépense : état, détails, décision ; validation, rejet ou annulation selon les droits. */

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

export default function ExpenseScreen() {
  const { id, created } = useLocalSearchParams<{ id: string; created?: string }>();
  const query = useExpense(id);
  const actions = useExpenseActions();
  const [reasonFor, setReasonFor] = useState<"reject" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const e = query.data;

  function confirmApprove(expense: Expense) {
    Alert.alert("Valider la dépense ?", `${formatGnf(expense.amount)} sortiront de « ${expense.method} ».`, [
      { text: "Annuler", style: "cancel" },
      {
        text: "Valider",
        onPress: async () => {
          setError(null);
          try {
            await actions.approve.mutateAsync(expense.id);
          } catch (err) {
            setError(errorText(err, "Validation impossible."));
          }
        },
      },
    ]);
  }

  return (
    <Screen edges={["bottom"]}>
      <Stack.Screen options={{ title: e ? e.number : "Dépense" }} />
      {query.isError ? (
        <ErrorBanner message={errorText(query.error, "Dépense introuvable.")} />
      ) : !e ? (
        <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />
      ) : (
        <>
          {created === "1" && (
            <Card style={{ backgroundColor: e.status === "APPROVED" ? colors.secondary : "#fff4e0", borderColor: e.status === "APPROVED" ? colors.secondary : "#f5d9a8" }}>
              <Text style={{ color: e.status === "APPROVED" ? colors.secondaryForeground : "#92400e" }}>
                {e.status === "APPROVED"
                  ? `Dépense enregistrée et payée${e.cashRegister ? ` (caisse ${e.cashRegister})` : ""}.`
                  : "Dépense enregistrée : elle dépasse le seuil, un responsable doit la valider. Il a été prévenu."}
              </Text>
            </Card>
          )}

          <View style={{ gap: space(1.5) }}>
            <DetailTitle>{e.description}</DetailTitle>
            <Badge label={e.statusLabel} tone={STATUS_TONE[e.status]} />
          </View>
          <ErrorBanner message={error} />

          <Card>
            <InfoRow label="Montant" value={formatGnf(e.amount)} strong />
            <InfoRow label="Catégorie" value={e.category.name} />
            <InfoRow label="Mode de paiement" value={e.method} />
            {e.reference && <InfoRow label="Référence" value={e.reference} />}
            <InfoRow label="Date" value={formatDay(e.expenseDate)} />
            {e.cashRegister && <InfoRow label="Sortie de la caisse" value={e.cashRegister} />}
            <InfoRow label="Saisie par" value={`${e.createdBy}, le ${formatDateTime(e.createdAt)}`} />
            {e.attachment && <InfoRow label="Justificatif" value={e.attachment.fileName} />}
          </Card>

          {e.decision && (
            <Card>
              <Text style={styles.muted}>
                {e.status === "REJECTED" ? "Rejetée" : "Validée"} par {e.decision.by}
                {e.decision.at ? ` le ${formatDateTime(e.decision.at)}` : ""}
                {e.decision.reason ? ` : ${e.decision.reason}` : ""}
              </Text>
            </Card>
          )}
          {e.cancellation && (
            <Card style={{ backgroundColor: colors.destructiveSoft, borderColor: colors.destructive }}>
              <Text style={{ color: colors.destructive }}>
                Annulée le {formatDateTime(e.cancellation.at)} par {e.cancellation.by}
                {e.cancellation.reason ? ` : ${e.cancellation.reason}` : ""}
              </Text>
            </Card>
          )}

          {(e.canApprove || e.canCancel) && (
            <View style={{ gap: space(2) }}>
              {e.canApprove && <Button label="Valider et payer" icon={CircleCheck} onPress={() => confirmApprove(e)} loading={actions.approve.isPending} />}
              {e.canApprove && <Button label="Rejeter" variant="outline" icon={CircleX} onPress={() => setReasonFor("reject")} />}
              {e.canCancel && <Button label="Annuler la dépense" variant="ghost" icon={Undo2} onPress={() => setReasonFor("cancel")} />}
            </View>
          )}
          {e.canAttach && !e.attachment && (
            <View style={{ flexDirection: "row", gap: space(2), alignItems: "center" }}>
              <Paperclip size={14} color={colors.mutedForeground} />
              <Text style={[styles.hint, { flex: 1 }]}>Justificatif : à joindre depuis le Web pour l'instant.</Text>
            </View>
          )}

          <ReasonSheet
            expense={e}
            kind={reasonFor}
            onClose={() => setReasonFor(null)}
            onSubmit={async (reason) => {
              if (reasonFor === "reject") await actions.reject.mutateAsync({ id: e.id, reason });
              else await actions.cancel.mutateAsync({ id: e.id, reason });
            }}
          />
        </>
      )}
    </Screen>
  );
}

function ReasonSheet({ expense, kind, onClose, onSubmit }: { expense: Expense; kind: "reject" | "cancel" | null; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reject = kind === "reject";

  async function submit() {
    setError(null);
    if (reason.trim().length < 3) return setError("Indiquez le motif (3 caractères au moins).");
    setBusy(true);
    try {
      await onSubmit(reason.trim());
      setReason("");
      onClose();
    } catch (err) {
      setError(errorText(err, reject ? "Rejet impossible." : "Annulation impossible."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet visible={kind !== null} title={reject ? "Rejeter la dépense" : "Annuler la dépense"} subtitle={`${expense.number} · ${formatGnf(expense.amount)}`} onClose={onClose}>
      <ErrorBanner message={error} />
      {!reject && expense.status === "APPROVED" && <Text style={styles.hint}>L'argent revient dans « {expense.method} ».</Text>}
      <Field label="Motif" value={reason} onChangeText={setReason} placeholder={reject ? "Ex. Pas de justificatif" : "Ex. Saisie en double"} multiline maxLength={500} />
      <Button label={reject ? "Rejeter" : "Annuler la dépense"} variant="danger" onPress={() => void submit()} loading={busy} />
    </Sheet>
  );
}
