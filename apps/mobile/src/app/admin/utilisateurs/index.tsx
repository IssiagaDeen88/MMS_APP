import type { UserStatus } from "@micka/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { UserPlus, Users } from "@/components/icons";
import { Badge, Chips, ListRow, ListState, SearchBar } from "@/components/lists";
import { Button, styles } from "@/components/ui";
import { STATUS_LABELS, STATUS_TONE, useUsersList } from "@/features/admin/users-api";
import { useAuth } from "@/features/auth/auth-context";
import { formatRelative } from "@/lib/format";
import { colors, space } from "@/lib/theme";
import { useDebouncedValue } from "@/lib/use-debounced-value";

/** Utilisateurs : recherche (nom, identifiant, téléphone), filtre par état, création d'un compte. */
export default function UsersScreen() {
  const router = useRouter();
  const { hasPermission } = useAuth();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"" | UserStatus>("");
  const list = useUsersList({ q: useDebouncedValue(q), status });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const [refreshing, setRefreshing] = useState(false);

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <FlatList
        data={items}
        keyExtractor={(u) => u.id}
        contentContainerStyle={[styles.content, { gap: space(2.5) }]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: space(3) }}>
            {hasPermission("users.create") && <Button label="Nouvel utilisateur" icon={UserPlus} onPress={() => router.push("/admin/utilisateurs/nouveau")} />}
            <SearchBar value={q} onChange={setQ} placeholder="Nom, identifiant ou téléphone" />
            <Chips
              value={status}
              onChange={setStatus}
              options={[
                ["", "Tous"],
                ["ACTIVE", "Actifs"],
                ["DISABLED", "Désactivés"],
                ["ARCHIVED", "Archivés"],
              ]}
            />
          </View>
        }
        renderItem={({ item: u }) => (
          <ListRow
            title={u.fullName}
            subtitle={[u.username, u.roles.map((r) => r.name).join(", ") || "Aucun rôle"].join(" · ")}
            rightHint={u.lastLoginAt ? `vu ${formatRelative(u.lastLoginAt)}` : "jamais connecté"}
            badge={
              <View style={{ flexDirection: "row", gap: space(1.5) }}>
                <Badge label={STATUS_LABELS[u.status]} tone={STATUS_TONE[u.status]} />
                {u.locked && <Badge label="Bloqué" tone="danger" />}
              </View>
            }
            onPress={() => router.push({ pathname: "/admin/utilisateurs/[id]", params: { id: u.id } })}
          />
        )}
        ListEmptyComponent={<ListState loading={list.isLoading} error={list.error} icon={Users} empty={q ? `Aucun utilisateur pour « ${q} ».` : "Aucun utilisateur."} />}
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
