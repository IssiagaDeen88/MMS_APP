import { formatGnf } from "@micka/shared";
import { useRouter } from "expo-router";
import { Plus, Wrench } from "lucide-react-native";
import { useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { Text } from "@/components/text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Badge, Chips, ListRow, ListState, SearchBar } from "@/components/lists";
import { Button, Card, Title, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { STATUS_TONE, formatDay, useServiceOrders, type OrderState } from "@/features/services/api";
import { colors, space } from "@/lib/theme";
import { useDebouncedValue } from "@/lib/use-debounced-value";

/** Prestations : recherche (n°, client, service), filtres (en cours, en retard, non payées, les miennes). */
export default function ServiceOrdersScreen() {
  const router = useRouter();
  const { hasPermission } = useAuth();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<OrderState | "mine">("open");
  const list = useServiceOrders({ q: useDebouncedValue(q), state: filter === "mine" ? "open" : filter, mine: filter === "mine" });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const summary = list.data?.pages[0]?.summary;
  const [refreshing, setRefreshing] = useState(false);

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <FlatList
        data={items}
        keyExtractor={(o) => o.id}
        contentContainerStyle={[styles.content, { gap: space(2.5) }]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: space(3) }}>
            <Title>Prestations</Title>
            {hasPermission("services.create") && <Button label="Nouvelle prestation" icon={Plus} onPress={() => router.push("/prestations/nouvelle")} />}
            {summary && (
              <Card style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-around", rowGap: space(3), padding: space(3) }}>
                <Counter label="En attente" value={summary.pending} />
                <Counter label="En cours" value={summary.inProgress} />
                <Counter label="À livrer" value={summary.done} />
                <Counter label="En retard" value={summary.late} danger={summary.late > 0} />
              </Card>
            )}
            <SearchBar value={q} onChange={setQ} placeholder="N°, client ou service" />
            <Chips
              value={filter}
              onChange={setFilter}
              options={[
                ["open", "En cours"],
                ["mine", "Les miennes"],
                ["late", "En retard"],
                ["unpaid", "Non payées"],
                ["", "Toutes"],
              ]}
            />
          </View>
        }
        renderItem={({ item: o }) => (
          <ListRow
            title={`${o.service.name} · ${o.number}`}
            subtitle={[o.customer?.name ?? "Sans client", o.assignedTo?.fullName, o.dueAt ? `pour le ${formatDay(o.dueAt)}` : null].filter(Boolean).join(" · ")}
            right={formatGnf(o.total)}
            rightHint={o.due > 0 && o.status !== "CANCELLED" ? `Reste ${formatGnf(o.due)}` : undefined}
            badge={
              <View style={{ flexDirection: "row", gap: space(1.5) }}>
                <Badge label={o.statusLabel} tone={STATUS_TONE[o.status]} />
                {o.late && <Badge label="En retard" tone="danger" />}
              </View>
            }
            onPress={() => router.push({ pathname: "/prestations/[id]", params: { id: o.id } })}
          />
        )}
        ListEmptyComponent={<ListState loading={list.isLoading} error={list.error} icon={Wrench} empty={q ? `Aucune prestation pour « ${q} ».` : "Aucune prestation."} />}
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

function Counter({ label, value, danger }: { label: string; value: number; danger?: boolean }) {
  return (
    <View style={{ alignItems: "center", gap: 2, minWidth: 64, flexGrow: 1 }}>
      <Text style={{ fontSize: 20, fontWeight: "700", color: danger ? colors.destructive : colors.foreground }}>{value}</Text>
      <Text style={[styles.hint, { textAlign: "center" }]}>{label}</Text>
    </View>
  );
}
