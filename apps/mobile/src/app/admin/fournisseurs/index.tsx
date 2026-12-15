import { formatGnf } from "@micka/shared";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Plus, Truck } from "@/components/icons";
import { Badge, Chips, ListRow, ListState, SearchBar } from "@/components/lists";
import { Text } from "@/components/text";
import { Button, Card, styles } from "@/components/ui";
import { useSuppliersList, type SupplierStatus } from "@/features/admin/suppliers-api";
import { useAuth } from "@/features/auth/auth-context";
import { colors, space } from "@/lib/theme";
import { useDebouncedValue } from "@/lib/use-debounced-value";

/** Fournisseurs : recherche (nom, contact, téléphone, e-mail), filtres, total de nos dettes, nouveau fournisseur. */
export default function SuppliersScreen() {
  const router = useRouter();
  const { hasPermission } = useAuth();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<SupplierStatus>("active");
  const list = useSuppliersList(useDebouncedValue(q), filter);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const summary = list.data?.pages[0]?.summary;
  const [refreshing, setRefreshing] = useState(false);

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <FlatList
        data={items}
        keyExtractor={(s) => s.id}
        contentContainerStyle={[styles.content, { gap: space(2.5) }]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: space(3), marginBottom: space(1) }}>
            {summary && (
              <Card style={{ gap: space(1), padding: space(3) }}>
                <Text style={{ fontSize: 13, color: colors.mutedForeground }}>Nous devons aux fournisseurs</Text>
                <Text style={{ fontSize: 20, fontWeight: "700", color: summary.totalDue > 0 ? colors.destructive : colors.foreground }}>{formatGnf(summary.totalDue)}</Text>
                <Text style={styles.hint}>
                  {summary.dueCount} fournisseur{summary.dueCount > 1 ? "s" : ""} à régler
                </Text>
              </Card>
            )}
            {hasPermission("suppliers.create") && <Button label="Nouveau fournisseur" icon={Plus} variant="outline" onPress={() => router.push("/admin/fournisseurs/formulaire" as Href)} />}
            <SearchBar value={q} onChange={setQ} placeholder="Nom, contact, téléphone ou e-mail" />
            <Chips
              value={filter}
              onChange={setFilter}
              options={[
                ["active", "Actifs"],
                ["due", "À régler"],
                ["archived", "Archivés"],
              ]}
            />
          </View>
        }
        renderItem={({ item: s }) => (
          <ListRow
            title={s.name}
            subtitle={[s.contactName, s.phone].filter(Boolean).join(" · ") || null}
            right={s.balance > 0 ? formatGnf(s.balance) : undefined}
            rightHint={s.balance > 0 ? "à régler" : undefined}
            badge={s.archivedAt ? <Badge label="Archivé" tone="muted" /> : undefined}
            onPress={() => router.push({ pathname: "/admin/fournisseurs/[id]", params: { id: s.id } })}
          />
        )}
        ListEmptyComponent={<ListState loading={list.isLoading} error={list.error} icon={Truck} empty={q ? `Aucun fournisseur pour « ${q} ».` : "Aucun fournisseur."} />}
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
