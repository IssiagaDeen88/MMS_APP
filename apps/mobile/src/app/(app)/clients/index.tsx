import { formatGnf } from "@micka/shared";
import { useRouter } from "expo-router";
import { Users } from "lucide-react-native";
import { useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { Text } from "@/components/text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Badge, Chips, ListRow, ListState, SearchBar } from "@/components/lists";
import { Card, Title, styles } from "@/components/ui";
import { useCustomers } from "@/features/data";
import { colors, space } from "@/lib/theme";
import { useDebouncedValue } from "@/lib/use-debounced-value";

/** Clients : recherche (nom, téléphone), filtres « doivent de l'argent » et « plafond dépassé ». */
export default function CustomersScreen() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [balance, setBalance] = useState<"" | "due" | "over_limit">("");
  const list = useCustomers(useDebouncedValue(q), balance);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const summary = list.data?.pages[0]?.summary;
  const [refreshing, setRefreshing] = useState(false);

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <FlatList
        data={items}
        keyExtractor={(c) => c.id}
        contentContainerStyle={[styles.content, { gap: space(2.5) }]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: space(3) }}>
            <Title>Clients</Title>
            <SearchBar value={q} onChange={setQ} placeholder="Nom ou téléphone" />
            <Chips
              value={balance}
              onChange={setBalance}
              options={[
                ["", "Tous"],
                ["due", "Doivent de l'argent"],
                ["over_limit", "Plafond dépassé"],
              ]}
            />
            {summary && summary.dueCount > 0 && (
              <Card style={{ flexDirection: "row", justifyContent: "space-between", padding: space(3) }}>
                <Text style={styles.muted}>
                  {summary.dueCount} client{summary.dueCount > 1 ? "s" : ""} nous doi{summary.dueCount > 1 ? "vent" : "t"}
                </Text>
                <Text style={{ fontWeight: "700", color: colors.foreground }}>{formatGnf(summary.totalDue)}</Text>
              </Card>
            )}
          </View>
        }
        renderItem={({ item: c }) => (
          <ListRow
            title={c.name}
            subtitle={c.phone ?? c.address}
            right={c.balance > 0 ? formatGnf(c.balance) : undefined}
            rightHint={c.balance > 0 ? "à payer" : undefined}
            badge={c.overLimit ? <Badge label="Plafond dépassé" tone="danger" /> : undefined}
            onPress={() => router.push({ pathname: "/clients/[id]", params: { id: c.id } })}
          />
        )}
        ListEmptyComponent={<ListState loading={list.isLoading} error={list.error} icon={Users} empty={q ? `Aucun client pour « ${q} ».` : "Aucun client."} />}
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
