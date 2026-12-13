import { URGENT_NOTIFICATION_TYPES, type NotificationItem } from "@micka/shared";
import { Stack } from "expo-router";
import { Bell, CheckCheck, EyeOff, X } from "@/components/icons";
import { useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, View } from "react-native";
import { Text } from "@/components/text";
import { SafeAreaView } from "react-native-safe-area-context";
import { ErrorBanner, styles } from "@/components/ui";
import { useHideNotifications, useMarkRead, useNotificationList } from "@/features/notifications/api";
import { ApiError } from "@/lib/api-client";
import { formatRelative } from "@/lib/format";
import { colors, radius, space } from "@/lib/theme";

/** Notifications de l'utilisateur : un appui la marque comme lue et affiche tout le texte ; la croix la masque. */

function Row({ n }: { n: NotificationItem }) {
  const markRead = useMarkRead();
  const hide = useHideNotifications();
  const [open, setOpen] = useState(false);
  const urgent = URGENT_NOTIFICATION_TYPES.includes(n.type);
  return (
    <Pressable
      onPress={() => {
        setOpen((v) => !v);
        if (!n.read) markRead.mutate([n.id]);
      }}
      style={({ pressed }) => ({
        flexDirection: "row",
        gap: space(3),
        padding: space(3),
        borderRadius: radius.md,
        backgroundColor: pressed ? colors.muted : n.read ? colors.card : colors.secondary,
        borderWidth: 1,
        borderColor: colors.border,
        opacity: hide.isPending ? 0.5 : 1,
      })}
    >
      <View style={{ padding: space(2), borderRadius: radius.sm, backgroundColor: urgent ? colors.destructiveSoft : colors.secondary, alignSelf: "flex-start" }}>
        <Bell size={16} color={urgent ? colors.destructive : colors.primary} />
      </View>
      <View style={{ flex: 1, gap: space(1) }}>
        <Text style={{ fontSize: 15, fontWeight: n.read ? "500" : "700", color: colors.foreground }}>{n.title}</Text>
        {n.body ? (
          <Text style={styles.muted} numberOfLines={open ? undefined : 2}>
            {n.body}
          </Text>
        ) : null}
        <Text style={styles.hint}>
          {n.typeLabel} · {formatRelative(n.createdAt)}
        </Text>
      </View>
      {!n.read && <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary, marginTop: space(1.5) }} />}
      <Pressable
        onPress={() => hide.mutate([n.id])}
        disabled={hide.isPending}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Masquer la notification « ${n.title} »`}
        style={({ pressed }) => ({ alignSelf: "flex-start", padding: space(1), borderRadius: radius.sm, backgroundColor: pressed ? colors.muted : "transparent" })}
      >
        <X size={18} color={colors.mutedForeground} />
      </Pressable>
    </Pressable>
  );
}

export default function NotificationsScreen() {
  const [etat, setEtat] = useState<"toutes" | "non_lues">("toutes");
  const list = useNotificationList(etat);
  const markRead = useMarkRead();
  const hide = useHideNotifications();
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const unread = list.data?.pages[0]?.unread ?? 0;
  // Nombre de notifications lues (toutes moins les non lues), connu seulement sur le filtre « Toutes ».
  const read = etat === "toutes" ? (list.data?.pages[0]?.total ?? 0) - unread : 0;

  function confirmHideRead() {
    Alert.alert("Masquer les notifications lues ?", `Les ${read} notification${read > 1 ? "s" : ""} déjà lue${read > 1 ? "s" : ""} disparaîtront de votre liste. Les non lues restent affichées.`, [
      { text: "Annuler", style: "cancel" },
      { text: "Masquer", style: "destructive", onPress: () => hide.mutate(undefined) },
    ]);
  }
  const [refreshing, setRefreshing] = useState(false);

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: "Notifications",
          headerRight: () =>
            unread > 0 ? (
              <Pressable onPress={() => markRead.mutate(undefined)} accessibilityLabel="Tout marquer comme lu" style={{ flexDirection: "row", alignItems: "center", gap: space(1), padding: space(2) }}>
                <CheckCheck size={18} color={colors.primary} />
                <Text style={{ color: colors.primary, fontWeight: "600" }}>Tout lu</Text>
              </Pressable>
            ) : null,
        }}
      />
      <FlatList
        data={items}
        keyExtractor={(n) => n.id}
        renderItem={({ item }) => <Row n={item} />}
        contentContainerStyle={[styles.content, { gap: space(2.5) }]}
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
        onEndReached={() => list.hasNextPage && !list.isFetchingNextPage && void list.fetchNextPage()}
        onEndReachedThreshold={0.4}
        ListHeaderComponent={
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space(2) }}>
            {(
              [
                ["toutes", "Toutes"],
                ["non_lues", `Non lues${unread ? ` (${unread})` : ""}`],
              ] as const
            ).map(([key, label]) => (
              <Pressable
                key={key}
                onPress={() => setEtat(key)}
                style={{ paddingHorizontal: space(3.5), paddingVertical: space(2), borderRadius: 999, backgroundColor: etat === key ? colors.primary : colors.card, borderWidth: 1, borderColor: etat === key ? colors.primary : colors.border }}
              >
                <Text style={{ fontWeight: "600", color: etat === key ? colors.primaryForeground : colors.foreground }}>{label}</Text>
              </Pressable>
            ))}
            {read > 0 && (
              <Pressable
                onPress={confirmHideRead}
                disabled={hide.isPending}
                accessibilityRole="button"
                accessibilityLabel="Masquer les notifications lues"
                style={{ marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: space(1), paddingHorizontal: space(2), paddingVertical: space(2) }}
              >
                <EyeOff size={16} color={colors.primary} />
                <Text style={{ color: colors.primary, fontWeight: "600" }}>Masquer les lues</Text>
              </Pressable>
            )}
          </View>
        }
        ListEmptyComponent={
          list.isError ? (
            <ErrorBanner message={list.error instanceof ApiError ? list.error.message : "Impossible de charger les notifications."} />
          ) : list.isLoading ? (
            <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />
          ) : (
            <View style={{ alignItems: "center", gap: space(2), paddingVertical: space(12) }}>
              <Bell size={32} color={colors.mutedForeground} />
              <Text style={styles.muted}>{etat === "non_lues" ? "Tout est lu." : "Aucune notification pour le moment."}</Text>
            </View>
          )
        }
        ListFooterComponent={list.isFetchingNextPage ? <ActivityIndicator color={colors.primary} /> : undefined}
      />
    </SafeAreaView>
  );
}
