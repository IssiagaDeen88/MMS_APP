import { formatGnf } from "@micka/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Banknote } from "@/components/icons";
import { Badge, Chips, ListRow, ListState } from "@/components/lists";
import { styles } from "@/components/ui";
import { sessionState, useSessionsList, type SessionFilter } from "@/features/admin/cash-api";
import { useMe } from "@/features/auth/auth-context";
import { formatDateTime } from "@/lib/format";
import { colors, space } from "@/lib/theme";

/**
 * Sessions de caisse : ouvertes, à valider (écart ou clôture automatique à compter), validées.
 * L'Administrateur général arrive d'abord sur ce qui l'attend : les sessions clôturées à valider ou compter.
 */
export default function SessionsScreen() {
  const router = useRouter();
  const me = useMe();
  const [status, setStatus] = useState<SessionFilter>(me.isSystemAdmin ? "CLOSED" : "");
  const list = useSessionsList(status);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const [refreshing, setRefreshing] = useState(false);

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <FlatList
        data={items}
        keyExtractor={(s) => s.id}
        contentContainerStyle={[styles.content, { gap: space(2.5) }]}
        ListHeaderComponent={
          <View style={{ gap: space(3) }}>
            <Chips
              value={status}
              onChange={setStatus}
              options={[
                ["", "Toutes"],
                ["OPEN", "Ouvertes"],
                ["CLOSED", "À valider"],
                ["VALIDATED", "Validées"],
              ]}
            />
          </View>
        }
        renderItem={({ item: s }) => {
          const state = sessionState(s);
          return (
            <ListRow
              title={`${s.cashRegister.name} · ${s.openedBy.fullName}`}
              subtitle={`Ouverte ${formatDateTime(s.openedAt)}${s.closedAt ? ` · clôturée ${formatDateTime(s.closedAt)}` : ""} · ${s.salesCount} vente${s.salesCount > 1 ? "s" : ""}`}
              right={formatGnf(s.salesTotal)}
              rightHint={s.differenceTotal ? `écart ${s.differenceTotal > 0 ? "+" : "−"}${formatGnf(Math.abs(s.differenceTotal))}` : undefined}
              badge={<Badge label={state.label} tone={state.tone} />}
              onPress={() => router.push({ pathname: "/admin/caisse/[id]", params: { id: s.id } })}
            />
          );
        }}
        ListEmptyComponent={
          <ListState loading={list.isLoading} error={list.error} icon={Banknote} empty={status === "CLOSED" ? "Aucune session à valider." : status === "OPEN" ? "Aucune caisse ouverte." : "Aucune session."} />
        }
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
