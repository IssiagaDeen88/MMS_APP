import { formatGnf } from "@micka/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { GnfField } from "@/components/gnf-field";
import { ArrowLeftRight, ChevronRight, ReceiptText, ScrollText, Wallet } from "@/components/icons";
import { Chips, InfoRow, SectionTitle } from "@/components/lists";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { Button, Card, ErrorBanner, Field, styles } from "@/components/ui";
import { periodPresets, useFinanceActions, useFinanceMethods, useTreasury, type TreasuryLine } from "@/features/admin/finance-api";
import { useAuth } from "@/features/auth/auth-context";
import { EXPENSES_HREF } from "@/features/expenses/api";
import { ApiError } from "@/lib/api-client";
import { colors, space } from "@/lib/theme";

/**
 * Trésorerie : solde de chaque mode de paiement (espèces, Orange Money…), reçu et sorti sur la période,
 * détail par type de mouvement. Accès au journal, aux transferts et aux dépenses ; transfert entre modes.
 */

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

function MethodCard({ line, hasPeriod, onJournal }: { line: TreasuryLine; hasPeriod: boolean; onJournal: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Card style={{ gap: space(1) }}>
      <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ gap: space(1) }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space(2) }}>
          <Text style={{ flex: 1, fontSize: 16, fontWeight: "600", color: colors.foreground }}>
            {line.name}
            {!line.isActive ? " (désactivé)" : ""}
          </Text>
          <Text style={{ fontSize: 18, fontWeight: "700", color: line.balance < 0 ? colors.destructive : colors.foreground }}>{formatGnf(line.balance)}</Text>
        </View>
        {hasPeriod && <InfoRow label="Solde au début" value={formatGnf(line.opening)} />}
        <InfoRow label="Reçu" value={`+ ${formatGnf(line.received)}`} />
        <InfoRow label="Sorti" value={`− ${formatGnf(line.paid)}`} />
        <Text style={[styles.hint, { color: colors.primary }]}>{open ? "Masquer le détail" : "Voir le détail"}</Text>
      </Pressable>
      {open && (
        <View style={{ gap: space(1), borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space(2) }}>
          {line.detail.length === 0 ? (
            <Text style={styles.muted}>Aucun mouvement.</Text>
          ) : (
            line.detail.map((d) => (
              <InfoRow
                key={d.kind}
                label={`${d.label} (${d.count})`}
                value={[d.received ? `+ ${formatGnf(d.received)}` : null, d.paid ? `− ${formatGnf(d.paid)}` : null].filter(Boolean).join(" / ") || "—"}
              />
            ))
          )}
          <Button label="Mouvements de ce mode" variant="ghost" icon={ScrollText} onPress={onJournal} />
        </View>
      )}
    </Card>
  );
}

function TransferSheet({ lines, onClose }: { lines: TreasuryLine[]; onClose: () => void }) {
  const methods = useFinanceMethods();
  const { transfer } = useFinanceActions();
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const list = methods.data ?? [];
  const from = list.find((m) => m.id === fromId);
  const to = list.find((m) => m.id === toId);
  const fromBalance = lines.find((l) => l.paymentMethodId === fromId)?.balance;
  const needsRef = !!(from?.requiresReference || to?.requiresReference);

  async function submit() {
    setError(null);
    if (!from || !to) return setError("Choisissez le mode de départ et le mode d'arrivée.");
    if (from.id === to.id) return setError("Choisissez deux modes de paiement différents.");
    if (amount === null || amount <= 0) return setError("Saisissez le montant transféré.");
    if (fromBalance !== undefined && amount > fromBalance) return setError(`Solde insuffisant : « ${from.name} » ne contient que ${formatGnf(Math.max(0, fromBalance))}.`);
    if (needsRef && !reference.trim()) return setError(`Indiquez la référence de l'opération ${from.requiresReference ? from.name : to.name}.`);
    try {
      await transfer.mutateAsync({ fromPaymentMethodId: from.id, toPaymentMethodId: to.id, amount, reference: reference.trim() || null, note: note.trim() || null });
      onClose();
    } catch (err) {
      setError(errorText(err, "Transfert impossible."));
    }
  }

  return (
    <Sheet visible full title="Transfert entre modes" subtitle="Ex. retrait Orange Money converti en espèces : un mode baisse, l'autre monte, le total ne change pas." onClose={onClose}>
      {methods.isLoading ? (
        <ActivityIndicator color={colors.primary} />
      ) : (
        <View style={{ gap: space(3) }}>
          <Text style={styles.label}>Depuis</Text>
          <Chips value={fromId} onChange={setFromId} options={list.map((m) => [m.id, m.name] as [string, string])} />
          {fromBalance !== undefined && <Text style={styles.hint}>Solde : {formatGnf(fromBalance)}</Text>}
          <Text style={styles.label}>Vers</Text>
          <Chips value={toId} onChange={setToId} options={list.filter((m) => m.id !== fromId).map((m) => [m.id, m.name] as [string, string])} />
          <GnfField label="Montant" value={amount} onChange={setAmount} />
          <Field label={needsRef ? "Référence de l'opération" : "Référence (facultatif)"} value={reference} onChangeText={setReference} maxLength={100} />
          <Field label="Note (facultatif)" value={note} onChangeText={setNote} maxLength={500} />
          <ErrorBanner message={error} />
          <Button label="Transférer" icon={ArrowLeftRight} loading={transfer.isPending} onPress={() => void submit()} />
        </View>
      )}
    </Sheet>
  );
}

export default function TreasuryScreen() {
  const router = useRouter();
  const { hasPermission } = useAuth();
  const presets = periodPresets();
  const [key, setKey] = useState("tout");
  const period = presets.find((p) => p.key === key)!.period;
  const hasPeriod = !!(period.from || period.to);
  const treasury = useTreasury(period);
  const [transferring, setTransferring] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const t = treasury.data;

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.content, { gap: space(3) }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            colors={[colors.primary]}
            onRefresh={async () => {
              setRefreshing(true);
              await treasury.refetch();
              setRefreshing(false);
            }}
          />
        }
      >
        <Chips value={key} onChange={setKey} options={presets.map((p) => [p.key, p.label] as [string, string])} />

        {treasury.isError ? (
          <ErrorBanner message={errorText(treasury.error, "Impossible de charger la trésorerie.")} />
        ) : !t ? (
          <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(8) }} />
        ) : (
          <>
            <Card style={{ gap: space(1) }}>
              <Text style={styles.muted}>{hasPeriod ? "Solde à la fin de la période" : "Solde total disponible"}</Text>
              <Text style={{ fontSize: 26, fontWeight: "700", color: t.totals.balance < 0 ? colors.destructive : colors.foreground }}>{formatGnf(t.totals.balance)}</Text>
              {hasPeriod && <InfoRow label="Solde au début" value={formatGnf(t.totals.opening)} />}
              <InfoRow label={hasPeriod ? "Reçu sur la période" : "Total reçu"} value={`+ ${formatGnf(t.totals.received)}`} />
              <InfoRow label={hasPeriod ? "Sorti sur la période" : "Total sorti"} value={`− ${formatGnf(t.totals.paid)}`} />
              <Text style={styles.hint}>Les transferts entre modes ne changent pas le total.</Text>
            </Card>

            {hasPermission("finance.transfer") && <Button label="Transfert entre modes" icon={ArrowLeftRight} onPress={() => setTransferring(true)} />}

            <View style={{ gap: space(1) }}>
              {[
                { label: "Journal des mouvements", icon: ScrollText, onPress: () => router.push({ pathname: "/admin/finances/journal", params: { from: period.from, to: period.to } }) },
                { label: "Transferts entre modes", icon: ArrowLeftRight, onPress: () => router.push("/admin/finances/transferts") },
                { label: "Dépenses", icon: ReceiptText, onPress: () => router.push(EXPENSES_HREF) },
              ].map(({ label, icon: Icon, onPress }) => (
                <Pressable
                  key={label}
                  onPress={onPress}
                  accessibilityRole="button"
                  style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: space(3), minHeight: 52, paddingHorizontal: space(3), borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: pressed ? colors.muted : colors.card })}
                >
                  <Icon size={18} color={colors.primary} />
                  <Text style={{ flex: 1, fontSize: 15, fontWeight: "600", color: colors.foreground }}>{label}</Text>
                  <ChevronRight size={18} color={colors.mutedForeground} />
                </Pressable>
              ))}
            </View>

            <SectionTitle>Par mode de paiement</SectionTitle>
            {t.methods.length === 0 ? (
              <Card style={{ alignItems: "center", gap: space(2) }}>
                <Wallet size={28} color={colors.mutedForeground} />
                <Text style={styles.muted}>Aucun mode de paiement.</Text>
              </Card>
            ) : (
              t.methods.map((line) => (
                <MethodCard
                  key={line.paymentMethodId}
                  line={line}
                  hasPeriod={hasPeriod}
                  onJournal={() => router.push({ pathname: "/admin/finances/journal", params: { ...period, paymentMethodId: line.paymentMethodId, method: line.name } })}
                />
              ))
            )}
          </>
        )}
      </ScrollView>
      {transferring && t && <TransferSheet lines={t.methods} onClose={() => setTransferring(false)} />}
    </SafeAreaView>
  );
}
