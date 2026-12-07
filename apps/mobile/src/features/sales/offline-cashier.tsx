import { formatGnf, type OfflineSaleInput } from "@micka/shared";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { ChevronRight, CircleCheck, Package, ScanBarcode, Search, Store, TriangleAlert, UserRound, WifiOff } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, ScrollView, View } from "react-native";
import { GnfField } from "@/components/gnf-field";
import { Badge, Chips, InfoRow, ListRow, ListState, SearchBar } from "@/components/lists";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { Button, Card, ErrorBanner, Field, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { priceLocalCart, type LocalCart, type useLocalCart } from "@/features/offline/local-cart";
import { localPaymentMethods, localProduct, localProductByCode, searchLocalCustomers, searchLocalProducts, type LocalCustomer, type LocalProduct } from "@/features/offline/local-copy";
import { useOffline } from "@/features/offline/offline-context";
import { enqueue, pendingSoldQuantities } from "@/features/offline/queue";
import { BarcodeScanner } from "@/features/scanner/barcode-scanner";
import { formatDateTime } from "@/lib/format";
import { colors, radius, space } from "@/lib/theme";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { formatQty, type CartLine } from "./api";
import { DiscountSheet, LineSheet } from "./cart-sheets";

/**
 * Caisse hors connexion : le panier est gardé sur le téléphone, les articles, clients et modes de paiement
 * viennent de la copie locale. La vente est mise dans la file des opérations et envoyée au retour du réseau,
 * où le serveur revérifie tout (prix, stock, caisse) et attribue le n° de facture.
 *
 * Règles hors ligne :
 * - une caisse doit être ouverte (elle ne s'ouvre pas sans réseau) ;
 * - paiement comptant et en totalité, un seul mode (la vente à crédit demande le réseau) ;
 * - stock vérifié avec la copie locale, moins ce qui a déjà été vendu hors ligne ;
 * - remise limitée au plafond (l'autorisation d'un responsable demande le réseau).
 */

type LocalCartApi = ReturnType<typeof useLocalCart>;
type OfflinePayment = NonNullable<OfflineSaleInput["payments"]>[number];
type SheetState = { kind: "none" } | { kind: "products" } | { kind: "customer" } | { kind: "line"; productId: string } | { kind: "lineDiscount"; productId: string } | { kind: "globalDiscount" } | { kind: "pay" };

export function OfflineCashier({ local }: { local: LocalCartApi }) {
  const { hasPermission, me } = useAuth();
  const { online, copy } = useOffline();
  const [done, setDone] = useState<{ total: number; change: number } | null>(null);

  const reason = !copy
    ? "Ce téléphone n'a pas encore de copie du catalogue : connectez-vous une première fois au réseau pour pouvoir vendre hors connexion."
    : !copy.cashSession
      ? "Aucune caisse ouverte sur ce téléphone : une caisse ne s'ouvre pas sans réseau. Ouvrez-la dès le retour de la connexion."
      : !hasPermission("cash.collect")
        ? "Hors connexion, seul un utilisateur qui a le droit d'encaisser peut vendre."
        : null;

  if (done) return <SaleQueued {...done} onNext={() => setDone(null)} />;

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space(2), paddingHorizontal: space(4), paddingVertical: space(2.5), backgroundColor: "#fff4e0", borderBottomWidth: 1, borderBottomColor: "#f5d9a8" }}>
        <WifiOff size={16} color="#92400e" />
        <Text style={{ flex: 1, fontSize: 13, color: "#92400e" }}>
          {online ? "Vente commencée hors connexion : terminez-la ou videz le panier pour revenir à la caisse en ligne." : "Vente hors connexion : envoyée au serveur au retour du réseau."}
        </Text>
      </View>
      {reason ? (
        <View style={styles.content}>
          <ErrorBanner message={reason} />
          {local.cart.lines.length > 0 && <Button label="Vider le panier" variant="outline" onPress={local.clear} />}
        </View>
      ) : (
        <CartView local={local} userId={me!.user.id} sessionOpenedAt={copy!.cashSession!.openedAt} cashSessionId={copy!.cashSession!.id} pricing={copy!.pricing} onDone={setDone} />
      )}
    </View>
  );
}

function CartView({
  local,
  userId,
  cashSessionId,
  sessionOpenedAt,
  pricing,
  onDone,
}: {
  local: LocalCartApi;
  userId: string;
  cashSessionId: string;
  sessionOpenedAt: string;
  pricing: NonNullable<ReturnType<typeof useOffline>["copy"]>["pricing"];
  onDone: (d: { total: number; change: number }) => void;
}) {
  const { hasPermission } = useAuth();
  const { queue } = useOffline();
  const { cart } = local;
  const [sheet, setSheet] = useState<SheetState>({ kind: "none" });
  const [scanning, setScanning] = useState(false);
  const close = () => setSheet({ kind: "none" });

  // Stock disponible sur le téléphone : copie locale moins les ventes hors ligne pas encore reçues.
  const ids = cart.lines.map((l) => l.productId).join(",");
  const stock = useQuery({
    queryKey: ["local", "available", ids, queue.pending, queue.refused],
    networkMode: "always",
    queryFn: async () => {
      const sold = await pendingSoldQuantities(userId);
      const entries = await Promise.all(
        cart.lines.map(async (l) => {
          const p = await localProduct(l.productId);
          return [l.productId, p?.trackStock ? (p.stock ?? 0) - (sold.get(l.productId) ?? 0) : null] as const;
        }),
      );
      return new Map<string, number | null>(entries);
    },
  });

  const priced = useMemo(() => priceLocalCart(cart, pricing), [cart, pricing]);
  // Lignes présentées comme celles du panier en ligne (mêmes fiches de quantité et de remise).
  const lines: CartLine[] = cart.lines.map((l, i) => {
    const available = stock.data?.get(l.productId) ?? null;
    const p = priced.lines[i]!;
    return {
      id: l.productId,
      product: {
        id: l.productId,
        name: l.name,
        reference: l.reference,
        imageUrl: null,
        unit: l.unit ? { id: "", name: l.unit.symbol, symbol: l.unit.symbol, allowsDecimal: l.unit.allowsDecimal } : null,
        trackStock: l.trackStock,
        salePrice: l.unitPrice,
        archived: false,
      },
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      priceOverridden: false,
      discount: l.discount,
      gross: p.gross,
      lineDiscount: p.lineDiscount,
      globalShare: p.globalShare,
      net: p.net,
      available,
      insufficientStock: !pricing.allowNegativeStock && available !== null && l.quantity > available,
    };
  });
  const lineOf = (id: string) => lines.find((l) => l.id === id) ?? null;
  const sheetLine = sheet.kind === "line" ? lineOf(sheet.productId) : null;
  const discountLine = sheet.kind === "lineDiscount" ? lineOf(sheet.productId) : null;

  const empty = lines.length === 0;
  const insufficient = lines.some((l) => l.insufficientStock);
  const overCap = priced.discountPct > pricing.maxDiscountPct + 1e-9 && !pricing.canOverrideDiscount;
  const blocked = insufficient || overCap || stock.isLoading;

  async function onScanned(code: string) {
    setScanning(false);
    const p = await localProductByCode(code);
    if (p) local.add(p);
    else Alert.alert("Article introuvable", `Aucun article de la copie locale ne porte le code « ${code} ».`);
  }

  function confirmClear() {
    Alert.alert("Vider le panier ?", "Tous les articles seront retirés.", [
      { text: "Annuler", style: "cancel" },
      { text: "Vider", style: "destructive", onPress: local.clear },
    ]);
  }

  return (
    <>
      <ScrollView contentContainerStyle={[styles.content, { gap: space(3) }]} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: "row", alignItems: "center", gap: space(2) }}>
          <Store size={16} color={colors.mutedForeground} />
          <Text style={[styles.hint, { flex: 1 }]} numberOfLines={1}>
            Caisse ouverte le {formatDateTime(sessionOpenedAt)}
          </Text>
        </View>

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
              {cart.customer ? cart.customer.phone || "Client identifié" : hasPermission("customers.view") ? "Touchez pour choisir le client" : "Vente sans client identifié"}
            </Text>
          </View>
          {hasPermission("customers.view") && <ChevronRight size={18} color={colors.mutedForeground} />}
        </Pressable>

        <View style={{ flexDirection: "row", gap: space(2) }}>
          <View style={{ flex: 1 }}>
            <Button label="Chercher un article" variant="outline" icon={Search} onPress={() => setSheet({ kind: "products" })} />
          </View>
          <Pressable
            onPress={() => setScanning(true)}
            accessibilityLabel="Scanner un code-barres"
            style={({ pressed }) => ({ height: 48, width: 56, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? colors.primaryPressed : colors.primary })}
          >
            <ScanBarcode size={22} color={colors.primaryForeground} />
          </Pressable>
        </View>

        {empty ? (
          <Card style={{ alignItems: "center", gap: space(2), paddingVertical: space(8) }}>
            <Package size={30} color={colors.mutedForeground} />
            <Text style={[styles.muted, { textAlign: "center" }]}>Panier vide. Scannez un code-barres ou cherchez un article.</Text>
          </Card>
        ) : (
          <View style={{ gap: space(2) }}>
            {lines.map((line) => (
              <LineRow key={line.id} line={line} onPress={() => setSheet({ kind: "line", productId: line.id })} />
            ))}
          </View>
        )}

        {insufficient && <Notice text="Stock insuffisant pour au moins un article (d'après la copie du téléphone) : réduisez la quantité." />}
        {overCap && (
          <Notice text={`Remise de ${formatQty(priced.discountPct)} % au-delà du plafond de ${formatQty(pricing.maxDiscountPct)} % : l'autorisation d'un responsable demande le réseau.`} />
        )}

        {!empty && (
          <Card style={{ gap: space(1) }}>
            <InfoRow label="Sous-total" value={formatGnf(priced.subtotal)} />
            {priced.lineDiscounts > 0 && <InfoRow label="Remises sur les lignes" value={`− ${formatGnf(priced.lineDiscounts)}`} />}
            {priced.globalDiscount > 0 && <InfoRow label="Remise sur le total" value={`− ${formatGnf(priced.globalDiscount)}`} />}
            {priced.vatTotal > 0 && <InfoRow label={`TVA (${formatQty(priced.vatRate)} %)`} value={formatGnf(priced.vatTotal)} />}
            <InfoRow label="Total" value={formatGnf(priced.total)} strong />
            <View style={{ flexDirection: "row", gap: space(2), marginTop: space(2) }}>
              <View style={{ flex: 1 }}>
                <Button label={cart.discount ? "Remise totale" : "Remise sur le total"} variant="ghost" onPress={() => setSheet({ kind: "globalDiscount" })} />
              </View>
              <View style={{ flex: 1 }}>
                <Button label="Vider" variant="ghost" onPress={confirmClear} />
              </View>
            </View>
          </Card>
        )}
      </ScrollView>

      {!empty && (
        <View style={{ padding: space(4), paddingTop: space(3), borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card }}>
          <Button label={`Encaisser ${formatGnf(priced.total)}`} onPress={() => setSheet({ kind: "pay" })} disabled={blocked || priced.total <= 0} />
        </View>
      )}

      <LocalProductSheet
        visible={sheet.kind === "products"}
        onClose={close}
        onPick={(p) => {
          local.add(p);
          close();
        }}
      />
      <LocalCustomerSheet
        visible={sheet.kind === "customer"}
        onClose={close}
        onPick={(c) => {
          local.setCustomer(c);
          close();
        }}
      />
      <LineSheet
        line={sheetLine}
        onClose={close}
        onQuantity={async (q) => local.setQuantity(sheetLine!.id, q)}
        onDiscount={() => sheetLine && setSheet({ kind: "lineDiscount", productId: sheetLine.id })}
        onRemove={async () => local.remove(sheetLine!.id)}
      />
      <DiscountSheet
        visible={!!discountLine}
        title="Remise sur la ligne"
        base={discountLine?.gross ?? 0}
        current={discountLine?.discount ?? null}
        onSave={async (d) => local.setLineDiscount(discountLine!.id, d)}
        onClose={close}
      />
      <DiscountSheet
        visible={sheet.kind === "globalDiscount"}
        title="Remise sur le total"
        base={priced.subtotal - priced.lineDiscounts}
        current={cart.discount}
        onSave={async (d) => local.setDiscount(d)}
        onClose={close}
      />
      <PaySheet
        visible={sheet.kind === "pay"}
        total={priced.total}
        onClose={close}
        onPay={async (payment, change) => {
          const sale = buildSale(cart, cashSessionId, payment, priced.total);
          const label = `Vente · ${cart.lines.length} article${cart.lines.length > 1 ? "s" : ""}${cart.customer ? ` · ${cart.customer.name}` : ""}`;
          await enqueue(userId, "sale", label, priced.total, sale);
          local.clear();
          close();
          onDone({ total: priced.total, change });
        }}
      />
      <BarcodeScanner visible={scanning} onClose={() => setScanning(false)} onScanned={(code) => void onScanned(code)} />
    </>
  );
}

/** La vente telle qu'elle sera envoyée (POST /api/offline/sales). */
function buildSale(cart: LocalCart, cashSessionId: string, payment: OfflinePayment, total: number): OfflineSaleInput {
  return {
    clientId: randomUUID(),
    occurredAt: new Date().toISOString(),
    cashSessionId,
    customerId: cart.customer?.id ?? null,
    items: cart.lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount })),
    discount: cart.discount,
    payments: [payment],
    expectedTotal: total,
    note: null,
  };
}

// ---------------------------------------------------------------------------
// Encaissement hors ligne : un mode, la totalité
// ---------------------------------------------------------------------------

function PaySheet({ visible, total, onClose, onPay }: { visible: boolean; total: number; onClose: () => void; onPay: (payment: OfflinePayment, change: number) => Promise<void> }) {
  const methods = useQuery({ queryKey: ["local", "payment-methods"], queryFn: localPaymentMethods, networkMode: "always", enabled: visible });
  const [methodId, setMethodId] = useState("");
  const [tendered, setTendered] = useState<number | null>(null);
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setTendered(null);
    setReference("");
    setError(null);
  }, [visible]);

  const list = methods.data ?? [];
  const selectedId = methodId || (list.find((m) => m.kind === "CASH") ?? list[0])?.id || "";
  const method = list.find((m) => m.id === selectedId);
  const isCash = method?.kind === "CASH";
  const change = isCash && tendered !== null ? tendered - total : 0;

  async function submit() {
    setError(null);
    if (!method) return setError("Choisissez le mode de paiement.");
    if (isCash && tendered !== null && tendered < total) return setError("Le montant remis est inférieur au total.");
    if (method.requiresReference && !reference.trim()) return setError(`Indiquez la référence de la transaction ${method.name}.`);
    setBusy(true);
    try {
      await onPay(
        { paymentMethodId: method.id, amount: total, ...(isCash && tendered !== null && { tendered }), reference: reference.trim() || null },
        Math.max(0, change),
      );
    } catch {
      setError("La vente n'a pas pu être enregistrée sur le téléphone. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet visible={visible} title="Encaissement hors connexion" subtitle={`Total : ${formatGnf(total)}`} onClose={onClose}>
      <ErrorBanner message={error} />
      {methods.isLoading ? (
        <ActivityIndicator color={colors.primary} />
      ) : list.length === 0 ? (
        <ErrorBanner message="Aucun mode de paiement dans la copie du téléphone." />
      ) : (
        <>
          <View style={{ gap: space(1.5) }}>
            <Text style={styles.label}>Mode de paiement</Text>
            <Chips value={selectedId} onChange={setMethodId} options={list.map((m): [string, string] => [m.id, m.name])} />
          </View>
          {isCash && <GnfField label="Montant remis par le client (facultatif)" value={tendered} onChange={setTendered} />}
          {isCash && change > 0 && <InfoRow label="Monnaie à rendre" value={formatGnf(change)} strong />}
          {method?.requiresReference && <Field label={`Référence ${method.name}`} value={reference} onChangeText={setReference} placeholder="N° de la transaction" autoCapitalize="characters" />}
          <Text style={styles.hint}>Hors connexion, la vente est payée en totalité dans un seul mode. Le n° de facture sera attribué à l'envoi.</Text>
          <Button label={`Valider la vente de ${formatGnf(total)}`} onPress={() => void submit()} loading={busy} />
        </>
      )}
    </Sheet>
  );
}

function SaleQueued({ total, change, onNext }: { total: number; change: number; onNext: () => void }) {
  const router = useRouter();
  return (
    <ScrollView contentContainerStyle={[styles.content, { gap: space(4) }]}>
      <View style={{ alignItems: "center", gap: space(2), paddingVertical: space(4) }}>
        <View style={styles.iconBubble}>
          <CircleCheck size={36} color={colors.primary} />
        </View>
        <Text style={[styles.title, { textAlign: "center" }]}>Vente enregistrée sur le téléphone</Text>
        <Text style={[styles.muted, { textAlign: "center" }]}>Elle sera envoyée au serveur au retour du réseau, qui lui attribuera son n° de facture.</Text>
      </View>
      <Card>
        <InfoRow label="Total encaissé" value={formatGnf(total)} strong />
        {change > 0 && <InfoRow label="Monnaie à rendre" value={formatGnf(change)} strong />}
      </Card>
      <Button label="Nouvelle vente" onPress={onNext} />
      <Button label="Opérations en attente" variant="outline" onPress={() => router.push("/operations")} />
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Choix dans la copie locale
// ---------------------------------------------------------------------------

function LocalProductSheet({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (p: LocalProduct) => void }) {
  const [text, setText] = useState("");
  const q = useDebouncedValue(text.trim(), 200);
  const results = useQuery({ queryKey: ["local", "pos", q], queryFn: () => searchLocalProducts(q, 50), enabled: visible && q.length > 0, networkMode: "always" });
  useEffect(() => {
    if (visible) setText("");
  }, [visible]);
  return (
    <Sheet visible={visible} title="Ajouter un article" onClose={onClose} scroll={false} full>
      <SearchBar value={text} onChange={setText} placeholder="Nom, référence, code-barres, catégorie" />
      <FlatList
        data={q ? (results.data ?? []) : []}
        keyExtractor={(p) => p.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: space(2), paddingBottom: space(4) }}
        renderItem={({ item: p }) => (
          <ListRow
            title={p.name}
            subtitle={[p.reference, p.category].filter(Boolean).join(" · ")}
            right={formatGnf(p.salePrice)}
            badge={<Badge label={!p.trackStock ? "Stock non suivi" : `Stock (copie) : ${formatQty(p.stock ?? 0)}${p.unit ? ` ${p.unit.symbol}` : ""}`} tone={p.stockStatus === "out" ? "danger" : p.stockStatus === "low" ? "warning" : "muted"} />}
            onPress={() => onPick(p)}
          />
        )}
        ListEmptyComponent={
          q ? (
            <ListState loading={results.isLoading} error={null} icon={Package} empty={`Aucun article pour « ${q} » dans la copie locale.`} />
          ) : (
            <Text style={[styles.muted, { textAlign: "center", marginTop: space(6) }]}>Tapez au moins un caractère pour chercher.</Text>
          )
        }
      />
    </Sheet>
  );
}

function LocalCustomerSheet({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (c: LocalCustomer | null) => void }) {
  const [text, setText] = useState("");
  const q = useDebouncedValue(text.trim(), 200);
  const results = useQuery({ queryKey: ["local", "customers", q], queryFn: () => searchLocalCustomers(q, 50), enabled: visible, networkMode: "always" });
  return (
    <Sheet visible={visible} title="Client de la vente" onClose={onClose} scroll={false} full>
      <SearchBar value={text} onChange={setText} placeholder="Nom ou téléphone" />
      <FlatList
        data={results.data ?? []}
        keyExtractor={(c) => c.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: space(2), paddingBottom: space(4) }}
        ListHeaderComponent={<ListRow title="Client comptoir" subtitle="Vente sans client identifié" onPress={() => onPick(null)} />}
        ListHeaderComponentStyle={{ marginBottom: space(2) }}
        renderItem={({ item: c }) => <ListRow title={c.name} subtitle={c.phone} onPress={() => onPick(c)} />}
        ListEmptyComponent={<ListState loading={results.isLoading} error={null} icon={UserRound} empty="Aucun client dans la copie locale." />}
      />
    </Sheet>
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
        line.insufficientStock ? { borderColor: colors.destructive, backgroundColor: colors.destructiveSoft } : null,
        pressed && { backgroundColor: colors.muted },
      ]}
    >
      <View style={{ minWidth: 36, paddingHorizontal: space(1.5), height: 36, borderRadius: radius.sm, backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontWeight: "700", color: colors.primary }}>{formatQty(line.quantity)}</Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 15, fontWeight: "600", color: colors.foreground }} numberOfLines={2}>
          {line.product?.name}
        </Text>
        <Text style={styles.hint}>
          {formatQty(line.quantity)}
          {unit ? ` ${unit}` : ""} × {formatGnf(line.unitPrice)}
          {line.lineDiscount > 0 ? ` · remise ${formatGnf(line.lineDiscount)}` : ""}
        </Text>
        {line.insufficientStock && <Text style={[styles.hint, { color: colors.destructive }]}>Stock insuffisant ({formatQty(line.available ?? 0)} disponible)</Text>}
      </View>
      <Text style={{ fontSize: 15, fontWeight: "700", color: colors.foreground, maxWidth: "40%", textAlign: "right" }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {formatGnf(line.gross - line.lineDiscount)}
      </Text>
    </Pressable>
  );
}

function Notice({ text }: { text: string }) {
  return (
    <Card style={{ flexDirection: "row", gap: space(3), alignItems: "flex-start", padding: space(3), backgroundColor: colors.destructiveSoft, borderColor: colors.destructive }}>
      <TriangleAlert size={18} color={colors.destructive} />
      <Text style={{ flex: 1, fontSize: 14, color: colors.destructive }}>{text}</Text>
    </Card>
  );
}
