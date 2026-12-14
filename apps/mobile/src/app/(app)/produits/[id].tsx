import { formatGnf } from "@micka/shared";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Image, View } from "react-native";
import { Text } from "@/components/text";
import { CircleCheck } from "@/components/icons";
import { InfoRow, SectionTitle } from "@/components/lists";
import { Card, DetailTitle, ErrorBanner, Screen, styles } from "@/components/ui";
import { allowedOperations, StockOperationButtons, StockOperationSheet, type StockOperation } from "@/features/admin/stock-operation-sheet";
import { useAuth } from "@/features/auth/auth-context";
import { productImageUri, useMovements, useProduct } from "@/features/data";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { colors, radius, space } from "@/lib/theme";
import { StockBadge } from "@/features/stock-badge";
import { localProduct, type LocalProduct } from "@/features/offline/local-copy";
import { useOffline } from "@/features/offline/offline-context";

/** Fiche produit : prix, stock (entrée, sortie, correction selon les droits), marge et derniers mouvements de stock. */

const qty = (q: number) => q.toLocaleString("fr-FR", { maximumFractionDigits: 3 });

/** Hors ligne, sans fiche déjà chargée : les informations de la copie locale du téléphone. */
function LocalProductCard({ p }: { p: LocalProduct }) {
  const unit = p.unit?.symbol ? ` ${p.unit.symbol}` : "";
  return (
    <>
      <View style={{ gap: space(1.5) }}>
        <DetailTitle>{p.name}</DetailTitle>
        <StockBadge p={{ ...p, stock: { quantity: p.stock ?? 0 } }} />
      </View>
      <Card>
        <InfoRow label="Prix de vente" value={formatGnf(p.salePrice)} strong />
        <InfoRow label="Référence" value={p.reference} />
        {p.barcode && <InfoRow label="Code-barres" value={p.barcode} />}
        {p.category && <InfoRow label="Catégorie" value={p.category} />}
        {p.trackStock && <InfoRow label="Stock (au moment de la copie)" value={`${qty(p.stock ?? 0)}${unit}`} />}
      </Card>
      <Text style={[styles.hint, { textAlign: "center" }]}>Hors connexion : fiche complète et mouvements de stock au retour du réseau.</Text>
    </>
  );
}

export default function ProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { hasPermission } = useAuth();
  const { online } = useOffline();
  const product = useProduct(id);
  const local = useQuery({ queryKey: ["local", "product", id], queryFn: () => localProduct(id), enabled: !online && !product.data, networkMode: "always" });
  const movements = useMovements(id, hasPermission("stock.view"));
  const operations = allowedOperations(hasPermission);
  const [operation, setOperation] = useState<StockOperation | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const p = product.data;
  const unit = p?.unit?.symbol ? ` ${p.unit.symbol}` : "";

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: p?.name ?? local.data?.name ?? "Produit" }} />
      {!p && !online ? (
        local.data ? (
          <LocalProductCard p={local.data} />
        ) : local.isLoading ? (
          <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />
        ) : (
          <ErrorBanner message="Hors connexion : ce produit n'est pas dans la copie locale du téléphone." />
        )
      ) : product.isError ? (
        <ErrorBanner message={product.error instanceof ApiError ? product.error.message : "Produit introuvable."} />
      ) : !p ? (
        <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />
      ) : (
        <>
          {p.imageUrl && <Image source={{ uri: productImageUri(p.imageUrl)! }} style={{ width: "100%", height: 200, borderRadius: radius.md, backgroundColor: colors.muted }} resizeMode="contain" />}
          <View style={{ gap: space(1.5) }}>
            <DetailTitle>{p.name}</DetailTitle>
            <StockBadge p={p} />
          </View>

          <Card>
            <InfoRow label="Prix de vente" value={formatGnf(p.salePrice)} strong />
            <InfoRow label="Référence" value={p.reference} />
            {p.barcode && <InfoRow label="Code-barres" value={p.barcode} />}
            {p.category && <InfoRow label="Catégorie" value={p.category.name} />}
            {p.unit && <InfoRow label="Unité" value={p.unit.name} />}
          </Card>

          {p.trackStock && (
            <Card>
              <SectionTitle>Stock</SectionTitle>
              <InfoRow label="Quantité" value={`${qty(p.stock.quantity)}${unit}`} strong danger={p.stockStatus !== "ok"} />
              <InfoRow label="Seuil d'alerte" value={`${qty(p.alertThreshold)}${unit}`} />
              {hasPermission("stock.view") && <InfoRow label="Valeur (coût moyen)" value={formatGnf(p.stock.value)} />}
              {online && !p.archivedAt && operations.length > 0 && (
                <View style={{ marginTop: space(3), gap: space(2) }}>
                  {notice && (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: space(2) }}>
                      <CircleCheck size={18} color={colors.success} />
                      <Text style={{ flex: 1, fontSize: 13, color: colors.secondaryForeground }}>{notice}</Text>
                    </View>
                  )}
                  <StockOperationButtons
                    operations={operations}
                    onPick={(op) => {
                      setNotice(null);
                      setOperation(op);
                    }}
                  />
                </View>
              )}
            </Card>
          )}
          {operation && <StockOperationSheet product={p} operation={operation} onDone={setNotice} onClose={() => setOperation(null)} />}

          {hasPermission("products.update") && (
            <Card>
              <SectionTitle>Prix et marge</SectionTitle>
              <InfoRow label="Prix d'achat" value={formatGnf(p.purchasePrice)} />
              <InfoRow label="Coût moyen" value={formatGnf(p.stock.averageCost)} />
              <InfoRow label="Marge" value={`${formatGnf(p.margin.amount)}${p.margin.rate !== null ? ` (${p.margin.rate.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %)` : ""}`} danger={p.margin.amount < 0} />
            </Card>
          )}

          {p.description ? (
            <Card>
              <SectionTitle>Description</SectionTitle>
              <Text style={[styles.muted, { marginTop: space(1) }]}>{p.description}</Text>
            </Card>
          ) : null}

          {hasPermission("stock.view") && p.trackStock && (
            <Card style={{ gap: space(2) }}>
              <SectionTitle>Derniers mouvements</SectionTitle>
              {movements.isLoading ? (
                <ActivityIndicator color={colors.primary} />
              ) : !movements.data?.items.length ? (
                <Text style={styles.muted}>Aucun mouvement.</Text>
              ) : (
                movements.data.items.map((m) => (
                  <View key={m.id} style={{ flexDirection: "row", justifyContent: "space-between", gap: space(3), paddingVertical: space(1.5), borderTopWidth: 1, borderTopColor: colors.border }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, color: colors.foreground }}>{m.typeLabel}</Text>
                      <Text style={styles.hint}>
                        {formatDateTime(m.createdAt)} · {m.createdBy.fullName}
                      </Text>
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={{ fontSize: 14, fontWeight: "700", color: m.quantity < 0 ? colors.destructive : colors.success }}>
                        {m.quantity > 0 ? "+" : ""}
                        {qty(m.quantity)}
                      </Text>
                      <Text style={styles.hint}>reste {qty(m.balanceAfter)}</Text>
                    </View>
                  </View>
                ))
              )}
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}
