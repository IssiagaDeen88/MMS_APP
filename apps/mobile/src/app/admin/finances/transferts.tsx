import { formatGnf } from "@micka/shared";
import { useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ArrowLeftRight, Undo2 } from "@/components/icons";
import { Badge, Chips, ListState } from "@/components/lists";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { Button, ErrorBanner, Field, styles } from "@/components/ui";
import { periodPresets, useFinanceActions, useTransfers, type FundTransfer } from "@/features/admin/finance-api";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { colors, space } from "@/lib/theme";

/** Transferts entre modes de paiement : historique et annulation (motif obligatoire, droit « Transférer »). */

function CancelSheet({ transfer, onClose }: { transfer: FundTransfer; onClose: () => void }) {
  const { cancelTransfer } = useFinanceActions();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet visible title="Annuler le transfert" subtitle={`${formatGnf(transfer.amount)} de ${transfer.from.name} vers ${transfer.to.name} : les deux soldes sont rétablis.`} onClose={onClose}>
      <View style={{ gap: space(3) }}>
        <Field label="Motif de l'annulation" value={reason} onChangeText={setReason} placeholder="Ex. erreur de montant" />
        <ErrorBanner message={error} />
        <Button
          label="Annuler le transfert"
          variant="danger"
          icon={Undo2}
          loading={cancelTransfer.isPending}
          onPress={async () => {
            setError(null);
            if (!reason.trim()) return setError("Indiquez le motif de l'annulation.");
            try {
              await cancelTransfer.mutateAsync({ id: transfer.id, reason: reason.trim() });
              onClose();
            } catch (err) {
              setError(err instanceof ApiError ? err.message : "Annulation impossible.");
            }
          }}
        />
      </View>
    </Sheet>
  );
}

export default function TransfersScreen() {
  const presets = periodPresets();
  const [key, setKey] = useState("tout");
  const list = useTransfers(presets.find((p) => p.key === key)!.period);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const [cancelling, setCancelling] = useState<FundTransfer | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <FlatList
        data={items}
        keyExtractor={(t) => t.id}
        contentContainerStyle={[styles.content, { gap: space(2.5) }]}
        ListHeaderComponent={<Chips value={key} onChange={setKey} options={presets.map((p) => [p.key, p.label] as [string, string])} />}
        renderItem={({ item: t }) => (
          <View style={{ gap: space(1.5), padding: space(3), borderRadius: 10, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, opacity: t.cancellation ? 0.7 : 1 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space(2) }}>
              <Text style={{ flex: 1, fontSize: 15, fontWeight: "600", color: colors.foreground }}>
                {t.from.name} → {t.to.name}
              </Text>
              <Text style={{ fontSize: 15, fontWeight: "700", color: colors.foreground, textDecorationLine: t.cancellation ? "line-through" : "none" }}>{formatGnf(t.amount)}</Text>
            </View>
            <Text style={styles.hint}>
              {[formatDateTime(t.createdAt), t.createdBy, t.cashRegister ? `caisse « ${t.cashRegister} »` : null, t.reference].filter(Boolean).join(" · ")}
            </Text>
            {t.note && <Text style={styles.muted}>{t.note}</Text>}
            {t.cancellation ? (
              <View style={{ gap: space(1) }}>
                <Badge label="Annulé" tone="muted" />
                <Text style={styles.hint}>
                  Par {t.cancellation.by} le {formatDateTime(t.cancellation.at)}
                  {t.cancellation.reason ? ` : ${t.cancellation.reason}` : ""}
                </Text>
              </View>
            ) : (
              t.canCancel && <Button label="Annuler ce transfert" variant="ghost" icon={Undo2} onPress={() => setCancelling(t)} />
            )}
          </View>
        )}
        ListEmptyComponent={<ListState loading={list.isLoading} error={list.error} icon={ArrowLeftRight} empty="Aucun transfert sur cette période." />}
        onEndReached={() => list.hasNextPage && !list.isFetchingNextPage && void list.fetchNextPage()}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            colors={[colors.primary]}
            onRefresh={async () => {
              setRefreshing(true);
              await list.refetch();
              setRefreshing(false);
            }}
          />
        }
      />
      {cancelling && <CancelSheet transfer={cancelling} onClose={() => setCancelling(null)} />}
    </SafeAreaView>
  );
}
