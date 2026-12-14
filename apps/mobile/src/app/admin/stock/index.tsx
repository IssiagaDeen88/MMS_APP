import { formatGnf } from "@micka/shared";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Boxes, ChevronRight, CircleCheck, Coins, History, Package, PackageX, TriangleAlert, type LucideIcon } from "@/components/icons";
import { Chips, InfoRow, ListRow, ListState, SearchBar, SectionTitle } from "@/components/lists";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { Card, styles } from "@/components/ui";
import { useStockSummary } from "@/features/admin/stock-api";
import { allowedOperations, formatQty, StockOperationButtons, StockOperationSheet, type StockOperation } from "@/features/admin/stock-operation-sheet";
import { useAuth } from "@/features/auth/auth-context";
import { useProducts, type Product } from "@/features/data";
import { StockBadge } from "@/features/stock-badge";
import { colors, radius, space } from "@/lib/theme";
import { useDebouncedValue } from "@/lib/use-debounced-value";

/**
 * Stock : valeur du stock (coût moyen), produits suivis, alertes, répartition par catégorie ;
 * recherche d'un produit pour une entrée, une sortie ou une correction ; accès à l'historique des mouvements.
 */

function Stat({ icon: Icon, label, value, tone, onPress }: { icon: LucideIcon; label: string; value: string; tone: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? "button" : undefined} style={{ flexGrow: 1, flexBasis: "45%" }}>
      {({ pressed }) => (
        <Card style={{ gap: space(1), padding: space(3), opacity: pressed ? 0.7 : 1 }}>
          <Icon size={20} color={tone} />
          <Text style={{ fontSize: 13, color: colors.mutedForeground }}>{label}</Text>
          <Text style={{ fontSize: 17, fontWeight: "700", color: colors.foreground }}>{value}</Text>
        </Card>
      )}
    </Pressable>
  );
}

/** Fiche de stock d'un produit et ses opérations possibles. */
function ProductStockSheet({ product, operations, onPick, onClose }: { product: Product; operations: StockOperation[]; onPick: (op: StockOperation) => void; onClose: () => void }) {
  const unit = product.unit?.symbol ?? null;
  return (
    <Sheet visible title={product.name} subtitle={product.reference} onClose={onClose}>
      <View style={{ gap: space(3) }}>
        <Card>
          <InfoRow label="Quantité" value={formatQty(product.stock.quantity, unit)} strong danger={product.stockStatus !== "ok"} />
          <InfoRow label="Seuil d'alerte" value={formatQty(product.alertThreshold, unit)} />
          <InfoRow label="Coût moyen" value={formatGnf(product.stock.averageCost)} />
          <InfoRow label="Valeur" value={formatGnf(product.stock.value)} />
        </Card>
        {operations.length > 0 ? (
          <StockOperationButtons operations={operations} onPick={onPick} />
        ) : (
          <Text style={styles.hint}>Votre rôle ne permet pas de modifier le stock.</Text>
        )}
      </View>
    </Sheet>
  );
}

export default function StockScreen() {
  const router = useRouter();
  const { hasPermission } = useAuth();
  const operations = allowedOperations(hasPermission);
  const summary = useStockSummary();
  const [q, setQ] = useState("");
  const [alert, setAlert] = useState<"" | "low" | "out">("");
  const list = useProducts(useDebouncedValue(q), alert);
  const rows = (list.data?.pages.flatMap((p) => p.items) ?? []).filter((p) => p.trackStock);
  const [selected, setSelected] = useState<Product | null>(null);
  const [operation, setOperation] = useState<StockOperation | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const s = summary.data;

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <FlatList
        data={rows}
        keyExtractor={(p) => p.id}
        contentContainerStyle={[styles.content, { gap: space(2.5) }]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: space(3), marginBottom: space(1) }}>
            {notice && (
              <Card style={{ flexDirection: "row", alignItems: "center", gap: space(2), padding: space(3), backgroundColor: colors.secondary }}>
                <CircleCheck size={20} color={colors.success} />
                <Text style={{ flex: 1, fontSize: 14, color: colors.secondaryForeground }}>{notice}</Text>
              </Card>
            )}
            {summary.isError ? (
              <ListState loading={false} error={summary.error} icon={Boxes} empty="" />
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space(2) }}>
                <Stat icon={Coins} label="Valeur du stock (CUMP)" value={s ? formatGnf(s.totalValue) : "…"} tone={colors.primary} />
                <Stat icon={Boxes} label="Produits suivis" value={s ? String(s.products) : "…"} tone={colors.foreground} onPress={() => setAlert("")} />
                <Stat icon={TriangleAlert} label="Stock faible" value={s ? String(s.low) : "…"} tone="#b45309" onPress={() => setAlert("low")} />
                <Stat icon={PackageX} label="En rupture" value={s ? String(s.out) : "…"} tone={colors.destructive} onPress={() => setAlert("out")} />
              </View>
            )}
            <Pressable
              onPress={() => router.push("/admin/stock/mouvements" as Href)}
              accessibilityRole="button"
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: space(3), padding: space(3), borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: pressed ? colors.muted : colors.card })}
            >
              <History size={20} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "600", color: colors.foreground }}>Mouvements de stock</Text>
                <Text style={styles.hint}>Ventes, réceptions, entrées, sorties, corrections</Text>
              </View>
              <ChevronRight size={18} color={colors.mutedForeground} />
            </Pressable>
            {s && s.byCategory.length > 0 && (
              <Card style={{ gap: space(1) }}>
                <SectionTitle>Par catégorie</SectionTitle>
                {s.byCategory.map((c) => (
                  <View key={c.categoryId ?? "none"} style={{ flexDirection: "row", gap: space(3), paddingVertical: space(1.5), borderTopWidth: 1, borderTopColor: colors.border }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, color: colors.foreground }}>{c.category}</Text>
                      <Text style={styles.hint}>
                        {c.products} produit{c.products > 1 ? "s" : ""}
                        {c.low ? ` · ${c.low} faible${c.low > 1 ? "s" : ""}` : ""}
                        {c.out ? ` · ${c.out} en rupture` : ""}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 14, fontWeight: "600", color: colors.foreground }}>{formatGnf(c.value)}</Text>
                  </View>
                ))}
              </Card>
            )}
            <SectionTitle>Produits</SectionTitle>
            <SearchBar value={q} onChange={setQ} placeholder="Nom, référence ou code-barres" />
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
        renderItem={({ item: p }) => (
          <ListRow
            title={p.name}
            subtitle={[p.reference, p.category?.name].filter(Boolean).join(" · ")}
            right={formatQty(p.stock.quantity, p.unit?.symbol)}
            badge={<StockBadge p={p} />}
            onPress={() => {
              setNotice(null);
              setSelected(p);
            }}
          />
        )}
        ListEmptyComponent={<ListState loading={list.isLoading} error={list.error} icon={Package} empty={q ? `Aucun produit suivi pour « ${q} ».` : "Aucun produit suivi en stock."} />}
        onEndReached={() => list.hasNextPage && !list.isFetchingNextPage && void list.fetchNextPage()}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            colors={[colors.primary]}
            onRefresh={async () => {
              setRefreshing(true);
              await Promise.all([summary.refetch(), list.refetch()]);
              setRefreshing(false);
            }}
          />
        }
      />
      {selected && !operation && <ProductStockSheet product={selected} operations={operations} onPick={setOperation} onClose={() => setSelected(null)} />}
      {selected && operation && (
        <StockOperationSheet
          product={selected}
          operation={operation}
          onDone={setNotice}
          onClose={() => {
            setOperation(null);
            setSelected(null);
          }}
        />
      )}
    </SafeAreaView>
  );
}
