import { formatGnf, STOCK_MOVEMENT_LABELS, STOCK_MOVEMENT_TYPES, type StockMovementType } from "@micka/shared";
import { useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { History } from "@/components/icons";
import { Chips, ListState } from "@/components/lists";
import { Text } from "@/components/text";
import { styles } from "@/components/ui";
import { periodPresets } from "@/features/admin/finance-api";
import { useStockMovements } from "@/features/admin/stock-api";
import { formatQty } from "@/features/admin/stock-operation-sheet";
import { formatDateTime } from "@/lib/format";
import { colors, space } from "@/lib/theme";

/** Historique des mouvements de stock (tous produits), filtré par période et par type. */
export default function StockMovementsScreen() {
  const presets = periodPresets();
  const [key, setKey] = useState("7j");
  const [type, setType] = useState<StockMovementType | "">("");
  const period = presets.find((p) => p.key === key)!.period;
  const list = useStockMovements({ ...period, type });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total;
  const [refreshing, setRefreshing] = useState(false);

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <FlatList
        data={items}
        keyExtractor={(m) => m.id}
        contentContainerStyle={[styles.content, { gap: space(2) }]}
        ListHeaderComponent={
          <View style={{ gap: space(3), marginBottom: space(1) }}>
            <Chips value={key} onChange={setKey} options={presets.map((p) => [p.key, p.label] as [string, string])} />
            <Chips value={type} onChange={setType} options={[["", "Tous les types"] as [StockMovementType | "", string], ...STOCK_MOVEMENT_TYPES.map((t) => [t, STOCK_MOVEMENT_LABELS[t]] as [StockMovementType, string])]} />
            {total !== undefined && (
              <Text style={styles.hint}>
                {total} mouvement{total > 1 ? "s" : ""}
              </Text>
            )}
          </View>
        }
        renderItem={({ item: m }) => (
          <View style={{ flexDirection: "row", gap: space(3), paddingVertical: space(2.5), paddingHorizontal: space(3), borderRadius: 10, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 14, fontWeight: "600", color: colors.foreground }} numberOfLines={1}>
                {m.product.name}
              </Text>
              <Text style={styles.hint} numberOfLines={2}>
                {[m.typeLabel, m.reason, formatDateTime(m.createdAt), m.createdBy.fullName].filter(Boolean).join(" · ")}
              </Text>
            </View>
            <View style={{ alignItems: "flex-end", gap: 2 }}>
              <Text style={{ fontSize: 15, fontWeight: "700", color: m.quantity < 0 ? colors.destructive : colors.success }}>
                {m.quantity > 0 ? "+" : ""}
                {formatQty(m.quantity, m.product.unit)}
              </Text>
              <Text style={styles.hint}>reste {formatQty(m.balanceAfter)}</Text>
              {m.value !== 0 && <Text style={styles.hint}>{formatGnf(Math.abs(m.value))}</Text>}
            </View>
          </View>
        )}
        ListEmptyComponent={<ListState loading={list.isLoading} error={list.error} icon={History} empty="Aucun mouvement sur cette période." />}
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
    </SafeAreaView>
  );
}
