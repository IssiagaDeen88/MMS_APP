import { formatGnf } from "@micka/shared";
import { useRouter } from "expo-router";
import { Plus, Wallet } from "lucide-react-native";
import { useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Badge, Chips, ListRow, ListState, SearchBar } from "@/components/lists";
import { Text } from "@/components/text";
import { Button, Card, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { STATUS_TONE, useExpenses, type ExpenseFilter } from "@/features/expenses/api";
import { formatDay } from "@/features/services/api";
import { colors, space } from "@/lib/theme";
import { useDebouncedValue } from "@/lib/use-debounced-value";

/**
 * Dépenses : nouvelle dépense, recherche, filtres par état. Sans « Consulter les finances »,
 * le serveur ne renvoie que les dépenses de l'utilisateur.
 */
export default function ExpensesScreen() {
  const router = useRouter();
  const { hasPermission } = useAuth();
  const validator = hasPermission("finance.expense_validate");
  const [q, setQ] = useState("");
  // Un responsable arrive d'abord sur ce qu'il a à valider.
  const [status, setStatus] = useState<ExpenseFilter>(validator ? "PENDING_APPROVAL" : "");
  const list = useExpenses({ q: useDebouncedValue(q), status });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const summary = list.data?.pages[0]?.summary;
  const [refreshing, setRefreshing] = useState(false);
  const ownOnly = !hasPermission("finance.view");

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <FlatList
        data={items}
        keyExtractor={(e) => e.id}
        contentContainerStyle={[styles.content, { gap: space(2.5) }]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: space(3) }}>
            {hasPermission("finance.expense_create") && <Button label="Nouvelle dépense" icon={Plus} onPress={() => router.push("/depenses/nouvelle")} />}
            {summary && summary.pendingCount > 0 && (
              <Card style={{ backgroundColor: "#fff4e0", borderColor: "#f5d9a8" }}>
                <Text style={{ color: "#92400e" }}>
                  {summary.pendingCount} dépense{summary.pendingCount > 1 ? "s" : ""} à valider · {formatGnf(summary.pendingTotal)}
                </Text>
              </Card>
            )}
            <SearchBar value={q} onChange={setQ} placeholder="N°, description, catégorie" />
            <Chips
              value={status}
              onChange={setStatus}
              options={[
                ["", "Toutes"],
                ["PENDING_APPROVAL", "À valider"],
                ["APPROVED", "Payées"],
                ["REJECTED", "Rejetées"],
              ]}
            />
            {ownOnly && <Text style={styles.hint}>Vous voyez uniquement vos propres dépenses.</Text>}
          </View>
        }
        renderItem={({ item: e }) => (
          <ListRow
            title={e.description}
            subtitle={[e.number, e.category.name, formatDay(e.expenseDate), ownOnly ? null : e.createdBy].filter(Boolean).join(" · ")}
            right={formatGnf(e.amount)}
            badge={<Badge label={e.statusLabel} tone={STATUS_TONE[e.status]} />}
            onPress={() => router.push({ pathname: "/depenses/[id]", params: { id: e.id } })}
          />
        )}
        ListEmptyComponent={<ListState loading={list.isLoading} error={list.error} icon={Wallet} empty={q ? `Aucune dépense pour « ${q} ».` : "Aucune dépense."} />}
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
