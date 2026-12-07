import { formatGnf } from "@micka/shared";
import { Stack, useRouter } from "expo-router";
import { ChevronRight, Package, ScanBarcode, Search, ShieldCheck, Store, TriangleAlert, UserRound } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { SafeAreaView } from "react-native-safe-area-context";
import { InfoRow } from "@/components/lists";
import { Button, Card, ErrorBanner, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { useCartMutations, useCurrentCart, useCurrentSessionInfo, formatQty, lineArchived, lineName, searchPos, type Cart, type CartLine, type PosProduct } from "@/features/sales/api";
import { ApprovalSheet, CustomerPickerSheet, DiscountSheet, LineSheet, ProductPickerSheet } from "@/features/sales/cart-sheets";
import { OpenSessionCard } from "@/features/sales/open-session";
import { OfflineCashier } from "@/features/sales/offline-cashier";
import { useLocalCart } from "@/features/offline/local-cart";
import { useOffline } from "@/features/offline/offline-context";
import { BarcodeScanner } from "@/features/scanner/barcode-scanner";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { colors, radius, space } from "@/lib/theme";

/**
 * Caisse mobile : session de caisse, panier (recherche ou scan), client, remises, puis encaissement.
 * Le panier est celui du serveur (le même que sur le Web pour cet utilisateur) : rien n'est perdu si
 * l'application se ferme.
 * Hors connexion (ou tant qu'un panier commencé hors connexion n'est pas terminé) : caisse hors ligne,
 * avec le panier gardé sur le téléphone (jamais de mélange entre les deux paniers).
 */

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

export default function CashierScreen() {
  const { me } = useAuth();
  const { online } = useOffline();
  const local = useLocalCart(me?.user.id ?? null);
  if (!local.loaded) return <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />;
  if (!online || local.cart.lines.length > 0) {
    return (
      <SafeAreaView edges={["bottom"]} style={styles.screen}>
        <Stack.Screen options={{ title: "Caisse hors connexion" }} />
        <OfflineCashier local={local} />
      </SafeAreaView>
    );
  }
  return <OnlineCashier />;
}

function OnlineCashier() {
  const info = useCurrentSessionInfo();
  const session = info.data?.session ?? null;
  const cart = useCurrentCart(!!session);
  const [refreshing, setRefreshing] = useState(false);

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <Stack.Screen options={{ title: "Caisse" }} />
      {info.isLoading || (session && cart.isLoading) ? (
        <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />
      ) : info.isError ? (
        <View style={styles.content}>
          <ErrorBanner message={errorText(info.error, "Caisse indisponible.")} />
          <Button label="Réessayer" variant="outline" onPress={() => void info.refetch()} />
        </View>
      ) : !session ? (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <OpenSessionCard info={info.data!} />
        </ScrollView>
      ) : cart.isError || !cart.data ? (
        <View style={styles.content}>
          <ErrorBanner message={errorText(cart.error, "Panier indisponible.")} />
          <Button label="Réessayer" variant="outline" onPress={() => void cart.refetch()} />
        </View>
      ) : (
        <CartView
          cart={cart.data}
          sessionLabel={`${session.cashRegister.name} · ouverte le ${formatDateTime(session.openedAt)}`}
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await Promise.all([info.refetch(), cart.refetch()]);
            setRefreshing(false);
          }}
        />
      )}
    </SafeAreaView>
  );
}

type SheetState = { kind: "none" } | { kind: "products"; query: string } | { kind: "customer" } | { kind: "line"; lineId: string } | { kind: "lineDiscount"; lineId: string } | { kind: "globalDiscount" } | { kind: "approval" };

function CartView({ cart, sessionLabel, refreshing, onRefresh }: { cart: Cart; sessionLabel: string; refreshing: boolean; onRefresh: () => void }) {
  const router = useRouter();
  const { hasPermission } = useAuth();
  const m = useCartMutations();
  const [sheet, setSheet] = useState<SheetState>({ kind: "none" });
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const close = () => setSheet({ kind: "none" });

  const empty = cart.lines.length === 0;
  const canCollect = hasPermission("cash.collect");
  const blocked = cart.warnings.insufficientStock || cart.warnings.unavailableProducts || cart.discount.needsApproval;
  const lineOf = (id: string) => cart.lines.find((l) => l.id === id) ?? null;
  const sheetLine = sheet.kind === "line" ? lineOf(sheet.lineId) : null;
  const discountLine = sheet.kind === "lineDiscount" ? lineOf(sheet.lineId) : null;

  const add = async (p: Pick<PosProduct, "id" | "kind">) => {
    await m.addItem.mutateAsync({ cartId: cart.id, ...(p.kind === "service" ? { serviceId: p.id } : { productId: p.id }) });
  };

  /** Code scanné : article identique (code-barres ou référence) ou résultat unique ajouté directement, sinon la liste. */
  async function onScanned(code: string) {
    setScanning(false);
    setBusy(true);
    try {
      const found = await searchPos(code);
      const pick = found.find((p) => p.exact) ?? (found.length === 1 ? found[0] : undefined);
      if (pick) await add(pick);
      else if (found.length === 0) Alert.alert("Article introuvable", `Aucun article en vente ne porte le code « ${code} ».`);
      else setSheet({ kind: "products", query: code });
    } catch (err) {
      Alert.alert("Ajout impossible", errorText(err, "Réessayez."));
    } finally {
      setBusy(false);
    }
  }

  function confirmClear() {
    Alert.alert("Vider le panier ?", "Tous les articles seront retirés.", [
      { text: "Annuler", style: "cancel" },
      { text: "Vider", style: "destructive", onPress: () => m.clear.mutateAsync(cart.id).catch((err) => Alert.alert("Impossible", errorText(err, "Réessayez."))) },
    ]);
  }

  return (
    <>
      <ScrollView
        contentContainerStyle={[styles.content, { gap: space(3) }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} colors={[colors.primary]} onRefresh={onRefresh} />}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: space(2) }}>
          <Store size={16} color={colors.mutedForeground} />
          <Text style={[styles.hint, { flex: 1 }]} numberOfLines={1}>
            {sessionLabel}
          </Text>
        </View>

        {/* Client */}
        <Pressable
          onPress={hasPermission("customers.view") ? () => setSheet({ kind: "customer" }) : undefined}
          disabled={!hasPermission("customers.view")}
          style={({ pressed }) => [styles.card, { flexDirection: "row", alignItems: "center", gap: space(3), padding: space(3) }, pressed && { backgroundColor: colors.muted }]}
        >
          <View style={{ width: 40, height: 40, borderRadius: 999, backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center" }}>
            {cart.customer ? <Text style={{ fontWeight: "700", color: colors.primary }}>{cart.customer.name.slice(0, 1).toUpperCase()}</Text> : <UserRound size={20} color={colors.primary} />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, fontWeight: "600", color: colors.foreground }}>{cart.customer?.name ?? "Client comptoir"}</Text>
            <Text style={styles.hint} numberOfLines={1}>
              {cart.customer
                ? [cart.customer.phone, cart.customer.creditLimit > 0 ? `crédit disponible ${formatGnf(cart.customer.availableCredit)}` : null].filter(Boolean).join(" · ") || "Client identifié"
                : hasPermission("customers.view")
                  ? "Touchez pour choisir le client"
                  : "Vente sans client identifié"}
            </Text>
          </View>
          {hasPermission("customers.view") && <ChevronRight size={18} color={colors.mutedForeground} />}
        </Pressable>

        {/* Ajout d'articles */}
        <View style={{ flexDirection: "row", gap: space(2) }}>
          <View style={{ flex: 1 }}>
            <Button label="Chercher un article" variant="outline" icon={Search} onPress={() => setSheet({ kind: "products", query: "" })} />
          </View>
          <Pressable
            onPress={() => setScanning(true)}
            disabled={busy}
            accessibilityLabel="Scanner un code-barres"
            style={({ pressed }) => ({ height: 48, width: 56, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? colors.primaryPressed : colors.primary })}
          >
            {busy ? <ActivityIndicator color={colors.primaryForeground} /> : <ScanBarcode size={22} color={colors.primaryForeground} />}
          </Pressable>
        </View>

        {cart.quoteId && <Notice text="Panier issu d'un devis : les prix du devis s'appliquent." />}

        {/* Lignes */}
        {empty ? (
          <Card style={{ alignItems: "center", gap: space(2), paddingVertical: space(8) }}>
            <Package size={30} color={colors.mutedForeground} />
            <Text style={[styles.muted, { textAlign: "center" }]}>Panier vide. Scannez un code-barres ou cherchez un article.</Text>
          </Card>
        ) : (
          <View style={{ gap: space(2) }}>
            {cart.lines.map((line) => (
              <LineRow key={line.id} line={line} onPress={() => setSheet({ kind: "line", lineId: line.id })} />
            ))}
          </View>
        )}

        {/* Alertes */}
        {cart.warnings.unavailableProducts && <Notice danger text="Un article n'est plus en vente : retirez-le du panier." />}
        {cart.warnings.insufficientStock && <Notice danger text="Stock insuffisant pour au moins un article : réduisez la quantité." />}
        {cart.discount.needsApproval && (
          <Card style={{ gap: space(3), backgroundColor: "#fff4e0", borderColor: "#f5d9a8" }}>
            <Text style={{ color: "#92400e" }}>
              Remise de {formatQty(cart.discount.pct)} % au-delà du plafond de {formatQty(cart.discount.maxPct)} % : un responsable doit l'autoriser.
            </Text>
            <Button label="Faire autoriser la remise" variant="outline" icon={ShieldCheck} onPress={() => setSheet({ kind: "approval" })} />
          </Card>
        )}
        {cart.discount.approvedBy && !cart.discount.needsApproval && cart.discount.pct > cart.discount.maxPct && (
          <Notice text={`Remise autorisée par ${cart.discount.approvedBy}.`} />
        )}

        {/* Totaux */}
        {!empty && (
          <Card style={{ gap: space(1) }}>
            <InfoRow label="Sous-total" value={formatGnf(cart.totals.subtotal)} />
            {cart.totals.lineDiscounts > 0 && <InfoRow label="Remises sur les lignes" value={`− ${formatGnf(cart.totals.lineDiscounts)}`} />}
            {cart.totals.globalDiscount > 0 && <InfoRow label="Remise sur le total" value={`− ${formatGnf(cart.totals.globalDiscount)}`} />}
            {cart.totals.vatTotal > 0 && <InfoRow label={`TVA (${formatQty(cart.totals.vatRate)} %)`} value={formatGnf(cart.totals.vatTotal)} />}
            <InfoRow label="Total" value={formatGnf(cart.totals.total)} strong />
            <View style={{ flexDirection: "row", gap: space(2), marginTop: space(2) }}>
              <View style={{ flex: 1 }}>
                <Button label={cart.globalDiscountInput ? "Remise totale" : "Remise sur le total"} variant="ghost" onPress={() => setSheet({ kind: "globalDiscount" })} />
              </View>
              <View style={{ flex: 1 }}>
                <Button label="Vider" variant="ghost" onPress={confirmClear} />
              </View>
            </View>
          </Card>
        )}
        {!canCollect && !empty && <Notice text="Vous n'avez pas le droit d'encaisser : un caissier doit valider la vente." />}
      </ScrollView>

      {/* Encaissement */}
      {!empty && canCollect && (
        <View style={{ padding: space(4), paddingTop: space(3), borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card }}>
          <Button label={`Encaisser ${formatGnf(cart.totals.total)}`} onPress={() => router.push("/ventes/encaissement")} disabled={blocked} />
        </View>
      )}

      <ProductPickerSheet
        visible={sheet.kind === "products"}
        initialQuery={sheet.kind === "products" ? sheet.query : ""}
        onClose={close}
        onPick={async (p) => {
          await add(p);
          close();
        }}
      />
      <CustomerPickerSheet visible={sheet.kind === "customer"} onClose={close} onPick={async (c) => void (await m.update.mutateAsync({ cartId: cart.id, customerId: c?.id ?? null }))} />
      <LineSheet
        line={sheetLine}
        onClose={close}
        onQuantity={(quantity) => m.updateItem.mutateAsync({ cartId: cart.id, itemId: sheetLine!.id, quantity })}
        onDiscount={() => sheetLine && setSheet({ kind: "lineDiscount", lineId: sheetLine.id })}
        onRemove={() => m.removeItem.mutateAsync({ cartId: cart.id, itemId: sheetLine!.id })}
      />
      <DiscountSheet
        visible={!!discountLine}
        title="Remise sur la ligne"
        base={discountLine?.gross ?? 0}
        current={discountLine?.discount ?? null}
        onSave={(discount) => m.updateItem.mutateAsync({ cartId: cart.id, itemId: discountLine!.id, discount })}
        onClose={close}
      />
      <DiscountSheet
        visible={sheet.kind === "globalDiscount"}
        title="Remise sur le total"
        base={cart.totals.subtotal - cart.totals.lineDiscounts}
        current={cart.globalDiscountInput}
        onSave={(discount) => m.update.mutateAsync({ cartId: cart.id, discount })}
        onClose={close}
      />
      <ApprovalSheet
        visible={sheet.kind === "approval"}
        pct={cart.discount.pct}
        maxPct={cart.discount.maxPct}
        onClose={close}
        onApprove={(login, password) => m.approveDiscount.mutateAsync({ cartId: cart.id, login, password })}
      />
      <BarcodeScanner visible={scanning} onClose={() => setScanning(false)} onScanned={(code) => void onScanned(code)} />
    </>
  );
}

function LineRow({ line, onPress }: { line: CartLine; onPress: () => void }) {
  const unit = line.product?.unit?.symbol;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        { flexDirection: "row", alignItems: "center", gap: space(3), padding: space(3) },
        line.insufficientStock || lineArchived(line) ? { borderColor: colors.destructive, backgroundColor: colors.destructiveSoft } : null,
        pressed && { backgroundColor: colors.muted },
      ]}
    >
      <View style={{ minWidth: 36, paddingHorizontal: space(1.5), height: 36, borderRadius: radius.sm, backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontWeight: "700", color: colors.primary }}>{formatQty(line.quantity)}</Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 15, fontWeight: "600", color: colors.foreground }} numberOfLines={2}>
          {lineName(line)}
        </Text>
        <Text style={styles.hint}>
          {line.kind === "service" ? "Prestation · " : ""}
          {formatQty(line.quantity)}
          {unit ? ` ${unit}` : ""} × {formatGnf(line.unitPrice)}
          {line.lineDiscount > 0 ? ` · remise ${formatGnf(line.lineDiscount)}` : ""}
        </Text>
        {lineArchived(line) ? (
          <Text style={[styles.hint, { color: colors.destructive }]}>N'est plus en vente</Text>
        ) : line.insufficientStock ? (
          <Text style={[styles.hint, { color: colors.destructive }]}>Stock insuffisant ({formatQty(line.available ?? 0)} disponible)</Text>
        ) : null}
      </View>
      <Text style={{ fontSize: 15, fontWeight: "700", color: colors.foreground, maxWidth: "40%", textAlign: "right" }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{formatGnf(line.gross - line.lineDiscount)}</Text>
    </Pressable>
  );
}

function Notice({ text, danger }: { text: string; danger?: boolean }) {
  return (
    <Card style={{ flexDirection: "row", gap: space(3), alignItems: "flex-start", padding: space(3), ...(danger ? { backgroundColor: colors.destructiveSoft, borderColor: colors.destructive } : { backgroundColor: colors.secondary, borderColor: colors.secondary }) }}>
      <TriangleAlert size={18} color={danger ? colors.destructive : colors.primary} />
      <Text style={{ flex: 1, fontSize: 14, color: danger ? colors.destructive : colors.secondaryForeground }}>{text}</Text>
    </Card>
  );
}
