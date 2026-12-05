import { formatGnf } from "@micka/shared";
import { useRouter } from "expo-router";
import { ReceiptText, ShoppingCart } from "lucide-react-native";
import { useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { Text } from "@/components/text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Badge, Chips, ListRow, ListState, SearchBar } from "@/components/lists";
import { Button, Card, Title, styles } from "@/components/ui";
import { useAuth, useMe } from "@/features/auth/auth-context";
import { useSales } from "@/features/data";
import { formatDateTime } from "@/lib/format";
import { colors, space } from "@/lib/theme";
import { useDebouncedValue } from "@/lib/use-debounced-value";

/** Ventes : accès à la caisse, historique (n° de facture, client), mes ventes, filtres de paiement. */
export default function SalesScreen() {
  const router = useRouter();
  const { hasPermission } = useAuth();
  const me = useMe();
  const [q, setQ] = useState("");
  const [who, setWho] = useState<"" | "me">("");
  const [paymentStatus, setPaymentStatus] = useState<"" | "UNPAID" | "PARTIAL" | "PAID">("");
  const canView = hasPermission("sales.view");
  const list = useSales({ q: useDebouncedValue(q), paymentStatus: paymentStatus || undefined, sellerId: who === "me" ? me.user.id : undefined }, canView);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const summary = list.data?.pages[0]?.summary;
  const [refreshing, setRefreshing] = useState(false);

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <FlatList
        data={canView ? items : []}
        keyExtractor={(s) => s.id}
        contentContainerStyle={[styles.content, { gap: space(2.5) }]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: space(3) }}>
            <Title>Ventes</Title>
            {hasPermission("sales.create") && <Button label="Caisse : nouvelle vente" icon={ShoppingCart} onPress={() => router.push("/ventes/caisse")} />}
            {canView && (
              <>
                <SearchBar value={q} onChange={setQ} placeholder="N° de facture ou client" />
                <Chips
                  value={who}
                  onChange={setWho}
                  options={[
                    ["", "Toutes les ventes"],
                    ["me", "Mes ventes"],
                  ]}
                />
                <Chips
                  value={paymentStatus}
                  onChange={setPaymentStatus}
                  options={[
                    ["", "Toutes"],
                    ["UNPAID", "Non payées"],
                    ["PARTIAL", "Payées en partie"],
                    ["PAID", "Payées"],
                  ]}
                />
                {summary && (
                  <Card style={{ flexDirection: "row", justifyContent: "space-between", padding: space(3) }}>
                    <Text style={styles.muted}>Total · reste dû</Text>
                    <Text style={{ fontWeight: "700", color: colors.foreground }}>
                      {formatGnf(summary.total)} · {formatGnf(summary.due)}
                    </Text>
                  </Card>
                )}
              </>
            )}
          </View>
        }
        renderItem={({ item: s }) => (
          <ListRow
            title={`Vente ${s.number}`}
            subtitle={`${formatDateTime(s.createdAt)} · ${s.customer?.name ?? "Client comptoir"}`}
            right={formatGnf(s.total)}
            badge={
              s.status === "CANCELLED" ? (
                <Badge label="Annulée" tone="muted" />
              ) : s.due > 0 ? (
                <Badge label={`Reste ${formatGnf(s.due)}`} tone={s.paidAmount > 0 ? "warning" : "danger"} />
              ) : (
                <Badge label="Payée" tone="success" />
              )
            }
            onPress={() => router.push({ pathname: "/ventes/[id]", params: { id: s.id } })}
          />
        )}
        ListEmptyComponent={
          canView ? (
            <ListState loading={list.isLoading} error={list.error} icon={ReceiptText} empty={q ? `Aucune vente pour « ${q} ».` : "Aucune vente."} />
          ) : (
            <Text style={styles.muted}>L'historique demande la permission « Consulter les ventes ».</Text>
          )
        }
        onEndReached={() => list.hasNextPage && !list.isFetchingNextPage && void list.fetchNextPage()}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            colors={[colors.primary]}
            onRefresh={async () => {
              setRefreshing(true);
              if (canView) await list.refetch();
              setRefreshing(false);
            }}
          />
        }
      />
    </SafeAreaView>
  );
}
