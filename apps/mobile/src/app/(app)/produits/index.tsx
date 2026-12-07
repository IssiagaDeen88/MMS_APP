import { formatGnf } from "@micka/shared";
import { useRouter } from "expo-router";
import { Package, ScanBarcode } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { useState, type ComponentProps } from "react";
import { Alert, FlatList, Image, Pressable, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Chips, ListRow, ListState, SearchBar } from "@/components/lists";
import { Title, styles } from "@/components/ui";
import { findByCode, productImageUri, useProducts } from "@/features/data";
import { localProductByCode, searchLocalProducts, type LocalProduct } from "@/features/offline/local-copy";
import { useOffline } from "@/features/offline/offline-context";
import { BarcodeScanner } from "@/features/scanner/barcode-scanner";
import { StockBadge } from "@/features/stock-badge";
import { ApiError } from "@/lib/api-client";
import { colors, radius, space } from "@/lib/theme";
import { useDebouncedValue } from "@/lib/use-debounced-value";

/** Produits : recherche (nom, référence, code-barres), scan par la caméra, filtres de stock. Hors ligne : copie locale. */

/** Article de la copie locale, présenté comme une fiche (stock au moment de la copie). */
const asStock = (p: LocalProduct) => ({ ...p, stock: { quantity: p.stock ?? 0 } });

/** Une ligne de la liste, qu'elle vienne du serveur ou de la copie locale. */
interface Row {
  id: string;
  name: string;
  subtitle: (string | null | undefined)[];
  price: number;
  imageUrl: string | null;
  stock: ComponentProps<typeof StockBadge>["p"];
}

export default function ProductsScreen() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [alert, setAlert] = useState<"" | "low" | "out">("");
  const [scanning, setScanning] = useState(false);
  const search = useDebouncedValue(q);
  const { online } = useOffline();
  const list = useProducts(search, alert);
  const local = useQuery({
    queryKey: ["local", "products", search, alert],
    queryFn: async () => (await searchLocalProducts(search, 200)).filter((p) => !alert || p.stockStatus === alert),
    enabled: !online,
    networkMode: "always",
  });
  // Mêmes lignes en ligne (serveur) et hors ligne (copie locale, sans photos).
  const rows: Row[] = online
    ? (list.data?.pages.flatMap((p) => p.items) ?? []).map((p) => ({ id: p.id, name: p.name, subtitle: [p.reference, p.category?.name], price: p.salePrice, imageUrl: p.imageUrl, stock: p }))
    : (local.data ?? []).map((p) => ({ id: p.id, name: p.name, subtitle: [p.reference, p.category], price: p.salePrice, imageUrl: null, stock: asStock(p) }));
  const [refreshing, setRefreshing] = useState(false);

  async function onScanned(code: string) {
    setScanning(false);
    if (!online) {
      const p = await localProductByCode(code);
      if (p) router.push({ pathname: "/produits/[id]", params: { id: p.id } });
      else {
        setQ(code);
        Alert.alert("Produit introuvable", `Aucun produit de la copie locale ne porte le code « ${code} ».`);
      }
      return;
    }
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
        data={rows}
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
              subtitle={p.subtitle.filter(Boolean).join(" · ")}
              right={formatGnf(p.price)}
              badge={<StockBadge p={p.stock} />}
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
        ListEmptyComponent={
          online ? (
            <ListState loading={list.isLoading} error={list.error} icon={Package} empty={q ? `Aucun produit pour « ${q} ».` : "Aucun produit."} />
          ) : (
            <ListState loading={local.isLoading} error={null} icon={Package} empty={q ? `Aucun produit pour « ${q} » dans la copie locale.` : "Aucun produit dans la copie locale de ce téléphone."} />
          )
        }
        onEndReached={() => online && list.hasNextPage && !list.isFetchingNextPage && void list.fetchNextPage()}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            colors={[colors.primary]}
            onRefresh={async () => {
              setRefreshing(true);
              await (online ? list.refetch() : local.refetch());
              setRefreshing(false);
            }}
          />
        }
      />
      <BarcodeScanner visible={scanning} onClose={() => setScanning(false)} onScanned={(code) => void onScanned(code)} />
    </SafeAreaView>
  );
}
