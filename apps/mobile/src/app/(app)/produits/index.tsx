import { formatGnf } from "@micka/shared";
import { useRouter } from "expo-router";
import { Package, ScanBarcode } from "lucide-react-native";
import { useState } from "react";
import { Alert, FlatList, Image, Pressable, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Chips, ListRow, ListState, SearchBar } from "@/components/lists";
import { Title, styles } from "@/components/ui";
import { findByCode, productImageUri, useProducts } from "@/features/data";
import { BarcodeScanner } from "@/features/scanner/barcode-scanner";
import { StockBadge } from "@/features/stock-badge";
import { ApiError } from "@/lib/api-client";
import { colors, radius, space } from "@/lib/theme";
import { useDebouncedValue } from "@/lib/use-debounced-value";

/** Produits : recherche (nom, référence, code-barres), scan par la caméra, filtres de stock. */

export default function ProductsScreen() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [alert, setAlert] = useState<"" | "low" | "out">("");
  const [scanning, setScanning] = useState(false);
  const search = useDebouncedValue(q);
  const list = useProducts(search, alert);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const [refreshing, setRefreshing] = useState(false);

  async function onScanned(code: string) {
    setScanning(false);
    try {
      const found = await findByCode(code);
      if (found.length === 1) router.push({ pathname: "/produits/[id]", params: { id: found[0]!.id } });
      else {
        setQ(code);
        if (found.length === 0) Alert.alert("Produit introuvable", `Aucun produit ne porte le code « ${code} ».`);
      }
    } catch (err) {
      Alert.alert("Recherche impossible", err instanceof ApiError ? err.message : "Réessayez.");
    }
  }

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <FlatList
        data={items}
        keyExtractor={(p) => p.id}
        contentContainerStyle={[styles.content, { gap: space(2.5) }]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: space(3) }}>
            <Title>Produits</Title>
            <SearchBar
              value={q}
              onChange={setQ}
              placeholder="Nom, référence ou code-barres"
              right={
                <Pressable
                  onPress={() => setScanning(true)}
                  accessibilityLabel="Scanner un code-barres"
                  style={({ pressed }) => ({ height: 48, width: 48, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? colors.primaryPressed : colors.primary })}
                >
                  <ScanBarcode size={22} color={colors.primaryForeground} />
                </Pressable>
              }
            />
            <Chips
              value={alert}
              onChange={setAlert}
              options={[
                ["", "Tous"],
                ["low", "Stock faible"],
                ["out", "En rupture"],
              ]}
            />
          </View>
        }
        renderItem={({ item: p }) => {
          const uri = productImageUri(p.imageUrl);
          return (
            <ListRow
              title={p.name}
              subtitle={[p.reference, p.category?.name].filter(Boolean).join(" · ")}
              right={formatGnf(p.salePrice)}
              badge={<StockBadge p={p} />}
              leading={
                uri ? (
                  <Image source={{ uri }} style={{ width: 48, height: 48, borderRadius: radius.sm, backgroundColor: colors.muted }} />
                ) : (
                  <View style={{ width: 48, height: 48, borderRadius: radius.sm, backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center" }}>
                    <Package size={22} color={colors.primary} />
                  </View>
                )
              }
              onPress={() => router.push({ pathname: "/produits/[id]", params: { id: p.id } })}
            />
          );
        }}
        ListEmptyComponent={<ListState loading={list.isLoading} error={list.error} icon={Package} empty={q ? `Aucun produit pour « ${q} ».` : "Aucun produit."} />}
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
      <BarcodeScanner visible={scanning} onClose={() => setScanning(false)} onScanned={(code) => void onScanned(code)} />
    </SafeAreaView>
  );
}
