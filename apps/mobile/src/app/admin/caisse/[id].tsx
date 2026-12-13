import { formatGnf } from "@micka/shared";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { GnfField } from "@/components/gnf-field";
import { Calculator, CircleCheck, Clock, Lock } from "@/components/icons";
import { Badge, InfoRow, SectionTitle } from "@/components/lists";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { Button, Card, DetailTitle, ErrorBanner, Field, Screen, styles } from "@/components/ui";
import { sessionState, useSessionActions, useSessionDetail, type CashSession } from "@/features/admin/cash-api";
import { useAuth, useMe } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { colors, space } from "@/lib/theme";

/**
 * Rapport d'une session de caisse : attendu, constaté et écart par mode de paiement.
 * Actions (mêmes règles que le Web) :
 * - clôturer : sa propre session (droit « Ouvrir / clôturer »), ou celle d'un employé pour l'Administrateur général ;
 * - saisir le comptage d'une clôture automatique (23 h 55) et valider un écart : Administrateur général.
 */

const signed = (v: number) => `${v > 0 ? "+" : "−"} ${formatGnf(Math.abs(v))}`;
const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

/** Saisie des montants constatés par mode : clôture (mode « close ») ou comptage d'une clôture automatique (« count »). */
function CountSheet({ session, mode, onClose }: { session: CashSession; mode: "close" | "count"; onClose: () => void }) {
  const me = useMe();
  const actions = useSessionActions();
  const mutation = mode === "count" ? actions.count : actions.close;
  const [declared, setDeclared] = useState<Record<string, number | null>>({});
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const forEmployee = mode === "close" && session.openedBy.id !== me.user.id;

  const lines = session.methods.map((m) => {
    const value = declared[m.paymentMethodId] ?? null;
    return { ...m, value, diff: value === null ? null : value - m.expected };
  });
  const complete = lines.every((l) => l.value !== null);
  const totalDiff = lines.reduce((s, l) => s + (l.diff ?? 0), 0);

  async function submit() {
    setError(null);
    if (!complete) return setError("Saisissez le montant constaté pour chaque mode (0 s'il n'y a rien).");
    if (totalDiff !== 0 && !note.trim()) return setError(mode === "count" ? "Expliquez l'écart dans la note." : "Expliquez l'écart dans la note : l'administrateur devra le valider.");
    try {
      const result = await mutation.mutateAsync({
        id: session.id,
        counts: lines.map((l) => ({ paymentMethodId: l.paymentMethodId, declaredAmount: l.value! })),
        note: note.trim() || null,
      });
      setDone(
        mode === "count" ? "Comptage enregistré : session validée." : result.status === "VALIDATED" ? "Caisse clôturée, sans écart." : "Caisse clôturée : l'écart doit être validé par l'administrateur.",
      );
    } catch (err) {
      setError(errorText(err, mode === "count" ? "Comptage impossible." : "Clôture impossible."));
    }
  }

  return (
    <Sheet
      visible
      full
      title={mode === "count" ? `Compter « ${session.cashRegister.name} »` : `Clôturer « ${session.cashRegister.name} »`}
      subtitle={`Session de ${session.openedBy.fullName}, ouverte le ${formatDateTime(session.openedAt)}`}
      onClose={onClose}
    >
      {done ? (
        <View style={{ gap: space(3) }}>
          <Card style={{ flexDirection: "row", gap: space(2), alignItems: "center" }}>
            <CircleCheck size={22} color={colors.success} />
            <Text style={{ flex: 1, fontSize: 15, color: colors.foreground }}>{done}</Text>
          </Card>
          <Button label="Fermer" onPress={onClose} />
        </View>
      ) : (
        <View style={{ gap: space(3) }}>
          <Text style={styles.muted}>
            {forEmployee ? "Une fois clôturée, cet employé ne pourra plus encaisser sur cette session et devra en rouvrir une. " : ""}
            Comptez ce qui se trouve réellement dans chaque mode : espèces du tiroir, solde affiché sur le téléphone Orange Money…
          </Text>
          {lines.map((l) => (
            <View key={l.paymentMethodId} style={{ gap: space(1) }}>
              <GnfField label={l.name} value={l.value} onChange={(v) => setDeclared((d) => ({ ...d, [l.paymentMethodId]: v }))} hint={`Attendu ${formatGnf(l.expected)}`} />
              {l.diff !== null && (
                <Text style={{ fontSize: 13, fontWeight: "600", color: l.diff === 0 ? colors.success : colors.destructive }}>{l.diff === 0 ? "Juste" : `Écart ${signed(l.diff)}`}</Text>
              )}
            </View>
          ))}
          {complete && (
            <Card style={{ backgroundColor: totalDiff === 0 ? "#e7f6ec" : colors.destructiveSoft, borderColor: "transparent" }}>
              <Text style={{ color: totalDiff === 0 ? "#166534" : colors.destructive }}>
                {totalDiff === 0
                  ? "Aucun écart : la clôture sera validée directement."
                  : mode === "count"
                    ? `Écart total ${signed(totalDiff)} : justifiez-le ; la session sera validée avec votre nom.`
                    : `Écart total ${signed(totalDiff)} : l'administrateur devra le valider.`}
              </Text>
            </Card>
          )}
          <Field label={totalDiff !== 0 ? "Explication de l'écart (obligatoire)" : "Note (facultative)"} value={note} onChangeText={setNote} />
          <ErrorBanner message={error} />
          <Button label={mode === "count" ? "Enregistrer le comptage" : "Clôturer la caisse"} icon={mode === "count" ? CircleCheck : Lock} loading={mutation.isPending} onPress={() => void submit()} />
        </View>
      )}
    </Sheet>
  );
}

function ValidateSheet({ session, onClose }: { session: CashSession; onClose: () => void }) {
  const { validate } = useSessionActions();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet visible title="Valider l'écart de caisse" subtitle={`Écart de ${signed(session.differenceTotal ?? 0)}. Votre nom et votre note seront enregistrés.`} onClose={onClose}>
      <View style={{ gap: space(3) }}>
        <Field label="Note (ex. décision prise)" value={note} onChangeText={setNote} />
        <ErrorBanner message={error} />
        <Button
          label="Valider"
          icon={CircleCheck}
          loading={validate.isPending}
          onPress={async () => {
            setError(null);
            try {
              await validate.mutateAsync({ id: session.id, note: note.trim() || null });
              onClose();
            } catch (err) {
              setError(errorText(err, "Validation impossible."));
            }
          }}
        />
      </View>
    </Sheet>
  );
}

export default function SessionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMe();
  const { hasPermission } = useAuth();
  const session = useSessionDetail(id);
  const [sheet, setSheet] = useState<"close" | "count" | "validate" | null>(null);
  const s = session.data;

  if (session.isError) return <Screen edges={["bottom"]}><ErrorBanner message={errorText(session.error, "Session introuvable.")} /></Screen>;
  if (!s) return <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />;

  const isAdmin = me.isSystemAdmin;
  const own = s.openedBy.id === me.user.id;
  const state = sessionState(s);
  const canClose = s.status === "OPEN" && ((own && hasPermission("cash.open_close")) || (isAdmin && !own));
  const canCount = s.needsCount && isAdmin;
  const canValidate = s.status === "CLOSED" && !s.needsCount && isAdmin;

  return (
    <Screen edges={["bottom"]}>
      <Stack.Screen options={{ title: s.cashRegister.name }} />
      <DetailTitle>{s.cashRegister.name}</DetailTitle>
      <Badge label={state.label} tone={state.tone} />
      <Text style={styles.muted}>
        Ouverte par {s.openedBy.fullName} le {formatDateTime(s.openedAt)}
        {s.closedBy && s.closedAt ? ` · clôturée par ${s.closedBy.fullName} le ${formatDateTime(s.closedAt)}` : ""}
        {s.autoClosed && s.closedAt ? ` · clôturée automatiquement le ${formatDateTime(s.closedAt)}` : ""}
      </Text>

      {canClose && <Button label={own ? "Clôturer ma caisse" : "Clôturer la caisse"} icon={Lock} onPress={() => setSheet("close")} />}
      {canCount && <Button label="Saisir le comptage" icon={Calculator} onPress={() => setSheet("count")} />}
      {canValidate && <Button label="Valider l'écart" icon={CircleCheck} onPress={() => setSheet("validate")} />}

      {s.needsCount && (
        <Card style={{ flexDirection: "row", gap: space(2), backgroundColor: "#fff4e0", borderColor: "#f5d9a8" }}>
          <Clock size={18} color="#92400e" />
          <Text style={{ flex: 1, color: "#92400e" }}>
            Caisse clôturée automatiquement à 23 h 55 sans comptage. L'administrateur compte le tiroir et les soldes, puis saisit les montants réels : l'écart éventuel est justifié et la
            session validée.
          </Text>
        </Card>
      )}

      <Card>
        <InfoRow label="Ventes" value={String(s.salesCount)} />
        <InfoRow label="Chiffre d'affaires" value={formatGnf(s.salesTotal)} strong />
        <InfoRow label="Laissé à crédit" value={formatGnf(s.creditTotal)} />
        <InfoRow label="Écart total" value={s.differenceTotal === null ? "—" : s.differenceTotal === 0 ? "Aucun" : signed(s.differenceTotal)} danger={!!s.differenceTotal} strong={!!s.differenceTotal} />
      </Card>

      <SectionTitle>Par mode de paiement</SectionTitle>
      {s.methods.map((m) => (
        <Card key={m.paymentMethodId} style={{ gap: space(0.5) }}>
          <Text style={{ fontSize: 15, fontWeight: "600", color: colors.foreground }}>{m.name}</Text>
          {m.openingFloat > 0 && <InfoRow label="Fond de caisse" value={formatGnf(m.openingFloat)} />}
          <InfoRow label="Encaissé" value={formatGnf(m.received)} />
          {m.paidOut > 0 && <InfoRow label="Sorties" value={`− ${formatGnf(m.paidOut)}`} />}
          {m.transfers !== 0 && <InfoRow label="Transferts" value={signed(m.transfers)} />}
          <InfoRow label="Attendu" value={formatGnf(m.expected)} strong />
          <InfoRow label="Constaté" value={m.declared === null ? "—" : formatGnf(m.declared)} />
          <InfoRow label="Écart" value={m.difference === null ? "—" : m.difference === 0 ? "Juste" : signed(m.difference)} danger={!!m.difference} />
        </Card>
      ))}
      {s.status === "OPEN" && <Text style={styles.hint}>Session en cours : les montants constatés seront saisis à la clôture.</Text>}

      {(s.closingNote || s.validationNote) && (
        <Card style={{ gap: space(2) }}>
          {s.closingNote && <InfoRow label="Note de clôture" value={s.closingNote} />}
          {s.validationNote && (
            <InfoRow label={`Validation par ${s.validatedBy?.fullName ?? "—"}${s.validatedAt ? ` le ${formatDateTime(s.validatedAt)}` : ""}`} value={s.validationNote} />
          )}
        </Card>
      )}

      {(sheet === "close" || sheet === "count") && <CountSheet session={s} mode={sheet} onClose={() => setSheet(null)} />}
      {sheet === "validate" && <ValidateSheet session={s} onClose={() => setSheet(null)} />}
    </Screen>
  );
}
