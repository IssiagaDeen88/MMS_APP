import { formatGnf } from "@micka/shared";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScrollText } from "@/components/icons";
import { Chips, ListState } from "@/components/lists";
import { Text } from "@/components/text";
import { Card, styles } from "@/components/ui";
import { periodPresets, useJournal } from "@/features/admin/finance-api";
import { formatDateTime } from "@/lib/format";
import { colors, space } from "@/lib/theme";

/**
 * Journal des mouvements d'argent : chaque entrée et sortie (ventes, règlements, dépenses, transferts…),
 * filtrée par période, sens et, depuis la trésorerie, par mode de paiement.
 */
export default function JournalScreen() {
  const params = useLocalSearchParams<{ from?: string; to?: string; paymentMethodId?: string; method?: string }>();
  const presets = periodPresets();
  // Période reçue de la trésorerie, sinon « Tout ».
  const initial = presets.find((p) => p.period.from === (params.from ?? "") && p.period.to === (params.to ?? ""))?.key ?? "tout";
  const [key, setKey] = useState(initial);
  const [direction, setDirection] = useState<"" | "in" | "out">("");
  const period = presets.find((p) => p.key === key)!.period;
  const list = useJournal({ ...period, paymentMethodId: params.paymentMethodId, direction });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const summary = list.data?.pages[0]?.summary;
  const [refreshing, setRefreshing] = useState(false);

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <Stack.Screen options={{ title: params.method ? `Journal · ${params.method}` : "Journal des mouvements" }} />
      <FlatList
        data={items}
        keyExtractor={(e, i) => `${e.sourceId}-${e.kind}-${e.paymentMethodId}-${i}`}
        contentContainerStyle={[styles.content, { gap: space(2) }]}
        ListHeaderComponent={
          <View style={{ gap: space(3), marginBottom: space(1) }}>
            <Chips value={key} onChange={setKey} options={presets.map((p) => [p.key, p.label] as [string, string])} />
            <Chips
              value={direction}
              onChange={setDirection}
              options={[
                ["", "Tout"],
                ["in", "Entrées"],
                ["out", "Sorties"],
              ]}
            />
            {summary && (
              <Card style={{ flexDirection: "row", justifyContent: "space-between", padding: space(3) }}>
                <Text style={{ color: colors.success, fontWeight: "600" }}>+ {formatGnf(summary.received)}</Text>
                <Text style={{ color: colors.destructive, fontWeight: "600" }}>− {formatGnf(summary.paid)}</Text>
              </Card>
            )}
          </View>
        }
        renderItem={({ item: e }) => (
          <View style={{ flexDirection: "row", gap: space(3), paddingVertical: space(2.5), paddingHorizontal: space(3), borderRadius: 10, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 14, fontWeight: "600", color: colors.foreground }} numberOfLines={1}>
                {e.label ?? e.kindLabel}
              </Text>
              <Text style={styles.hint} numberOfLines={2}>
                {[e.kindLabel, params.paymentMethodId ? null : e.method, formatDateTime(e.at), e.by, e.reference].filter(Boolean).join(" · ")}
              </Text>
            </View>
            <Text style={{ fontSize: 15, fontWeight: "700", color: e.amount >= 0 ? colors.success : colors.destructive }}>
              {e.amount >= 0 ? "+" : "−"} {formatGnf(Math.abs(e.amount))}
            </Text>
          </View>
        )}
        ListEmptyComponent={<ListState loading={list.isLoading} error={list.error} icon={ScrollText} empty="Aucun mouvement sur cette période." />}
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
