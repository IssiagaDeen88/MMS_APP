import { formatGnf } from "@micka/shared";
import { Stack, useRouter } from "expo-router";
import { Plus, Trash2 } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { SafeAreaView } from "react-native-safe-area-context";
import { GnfField } from "@/components/gnf-field";
import { Chips, InfoRow } from "@/components/lists";
import { Segmented } from "@/components/sheet";
import { Button, Card, ErrorBanner, Field, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { tenderSuggestions, useCartMutations, useCurrentCart, useCurrentSessionInfo, type Cart, type SessionMethod } from "@/features/sales/api";
import { ApiError } from "@/lib/api-client";
import { colors, radius, space } from "@/lib/theme";

/**
 * Encaissement en deux modes (mêmes règles que le Web) :
 * - « Comptant » : le client règle la totalité (un ou plusieurs modes, monnaie à rendre) ;
 * - « À crédit » : acompte facultatif, le reste devient sa créance. Exige un client identifié,
 *   le droit « Vendre à crédit » et un plafond de crédit suffisant.
 * La somme des paiements ne dépasse jamais le total ; le serveur revérifie tout.
 */

interface Row {
  key: number;
  methodId: string;
  amount: number | null;
  tendered: number | null;
  reference: string;
}

type Mode = "cash" | "credit";

export default function CheckoutScreen() {
  const info = useCurrentSessionInfo();
  const cart = useCurrentCart();
  const session = info.data?.session;

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <Stack.Screen options={{ title: "Encaissement" }} />
      {info.isLoading || cart.isLoading ? (
        <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />
      ) : !session ? (
        <View style={styles.content}>
          <ErrorBanner message="Aucune session de caisse ouverte : ouvrez la caisse avant d'encaisser." />
        </View>
      ) : !cart.data || cart.data.lines.length === 0 ? (
        <View style={styles.content}>
          <ErrorBanner message={cart.error instanceof ApiError ? cart.error.message : "Le panier est vide."} />
        </View>
      ) : (
        <PaymentForm cart={cart.data} methods={session.methods.filter((m) => m.isActive)} />
      )}
    </SafeAreaView>
  );
}

function PaymentForm({ cart, methods }: { cart: Cart; methods: SessionMethod[] }) {
  const router = useRouter();
  const { hasPermission } = useAuth();
  const { checkout } = useCartMutations();
  const cash = methods.find((m) => m.kind === "CASH") ?? methods[0];
  const total = cart.totals.total;
  const customer = cart.customer;
  const nextKey = useRef(1);
  const [mode, setMode] = useState<Mode>("cash");
  const [rows, setRows] = useState<Row[]>(cash ? [{ key: 0, methodId: cash.paymentMethodId, amount: total, tendered: null, reference: "" }] : []);
  const [error, setError] = useState<string | null>(null);

  // Total modifié entre-temps (autre appareil) : le paiement comptant suit.
  useEffect(() => {
    if (mode === "cash" && rows.length === 1) setRows((rs) => rs.map((r) => ({ ...r, amount: total })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total]);

  const methodOf = (id: string) => methods.find((m) => m.paymentMethodId === id);
  const paid = rows.reduce((s, r) => s + (r.amount ?? 0), 0);
  const remaining = total - paid;
  const change = rows.reduce((s, r) => s + (methodOf(r.methodId)?.kind === "CASH" && r.tendered !== null && r.amount !== null ? Math.max(0, r.tendered - r.amount) : 0), 0);

  /** Pourquoi la vente à crédit est impossible pour ce panier (null si elle est possible). */
  const creditBlocker = !customer
    ? "choisissez d'abord le client dans le panier (pas de crédit pour un client comptoir)."
    : !hasPermission("sales.credit")
      ? "vous n'avez pas le droit de vendre à crédit."
      : customer.creditLimit <= 0
        ? `${customer.name} n'a pas de plafond de crédit (à fixer dans sa fiche client).`
        : customer.availableCredit <= 0
          ? `${customer.name} a atteint son plafond de crédit (${formatGnf(customer.creditLimit)}).`
          : null;
  const credit = mode === "credit" && remaining > 0 ? remaining : 0;
  const creditOver =
    customer && credit > customer.availableCredit
      ? `Le reste (${formatGnf(credit)}) dépasse le crédit disponible de ${customer.name} (${formatGnf(customer.availableCredit)}) : augmentez l'acompte.`
      : null;

  function switchMode(next: Mode) {
    if (next === mode) return;
    setMode(next);
    setError(null);
    // Comptant : tout en espèces par défaut. Crédit : acompte vide (0 = tout à crédit).
    setRows(cash ? [{ key: nextKey.current++, methodId: cash.paymentMethodId, amount: next === "cash" ? total : null, tendered: null, reference: "" }] : []);
  }

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  function addRow() {
    const used = new Set(rows.map((r) => r.methodId));
    const method = methods.find((m) => !used.has(m.paymentMethodId)) ?? methods[0];
    if (!method) return;
    setRows((rs) => [...rs, { key: nextKey.current++, methodId: method.paymentMethodId, amount: mode === "cash" ? Math.max(0, remaining) : null, tendered: null, reference: "" }]);
  }

  async function submit() {
    setError(null);
    // En crédit, une ligne d'acompte laissée vide (ou à 0) est simplement ignorée.
    const payments = mode === "credit" ? rows.filter((r) => r.amount !== null && r.amount > 0) : rows;
    for (const r of payments) {
      const m = methodOf(r.methodId);
      if (r.amount === null || r.amount <= 0) return setError("Chaque paiement doit avoir un montant supérieur à 0 (retirez les lignes vides).");
      if (m?.requiresReference && !r.reference.trim()) return setError(`Indiquez la référence de la transaction ${m.name}.`);
      if (m?.kind === "CASH" && r.tendered !== null && r.tendered < r.amount) return setError("Le montant remis en espèces est inférieur au montant payé.");
    }
    if (remaining < 0) return setError(`Les paiements dépassent le total de ${formatGnf(-remaining)}. Pour les espèces, saisissez le montant remis : la monnaie est calculée.`);
    if (mode === "cash" && remaining > 0) return setError(`Il reste ${formatGnf(remaining)} à payer. Si le client ne paie pas tout, choisissez « À crédit ».`);
    if (credit > 0 && creditBlocker) return setError(`Vente à crédit impossible : ${creditBlocker}`);
    if (creditOver) return setError(creditOver);
    try {
      const sale = await checkout.mutateAsync({
        cartId: cart.id,
        expectedTotal: total,
        payments: payments.map((r) => ({
          paymentMethodId: r.methodId,
          amount: r.amount!,
          ...(methodOf(r.methodId)?.kind === "CASH" && r.tendered !== null && { tendered: r.tendered }),
          reference: r.reference.trim() || null,
        })),
      });
      // La caisse reste en dessous : « Nouvelle vente » y revient.
      router.replace({
        pathname: "/ventes/validee",
        params: { id: sale.id, number: sale.number, total: String(sale.total), due: String(sale.due), change: String(change), customer: sale.customer?.name ?? "",
          // Prestations vendues : n° des fiches de suivi créées (« id:numéro », séparés par des virgules).
          services: sale.items.flatMap((i) => (i.serviceOrder ? [`${i.serviceOrder.id}:${i.serviceOrder.number}`] : [])).join(","),
        },
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "La vente n'a pas pu être enregistrée.");
    }
  }

  if (methods.length === 0) {
    return (
      <View style={styles.content}>
        <ErrorBanner message="Aucun mode de paiement actif dans cette session de caisse." />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={[styles.content, { gap: space(3) }]} keyboardShouldPersistTaps="handled">
        <View style={{ backgroundColor: colors.primary, borderRadius: radius.md, padding: space(4), gap: space(1) }}>
          <Text style={{ color: colors.primaryForeground, opacity: 0.85 }}>
            Total à payer · {customer?.name ?? "Client comptoir"}
          </Text>
          <Text style={{ color: colors.primaryForeground, fontSize: 30, fontWeight: "700" }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
            {formatGnf(total)}
          </Text>
        </View>

        <Segmented
          value={mode}
          onChange={switchMode}
          options={[
            ["cash", "Comptant"],
            ["credit", "À crédit"],
          ]}
        />
        {mode === "credit" && (
          <Text style={[styles.hint, creditBlocker && { color: colors.destructive }]}>
            {creditBlocker
              ? `Vente à crédit impossible : ${creditBlocker}`
              : `Acompte facultatif : le reste devient la créance de ${customer!.name} (crédit disponible ${formatGnf(customer!.availableCredit)}).`}
          </Text>
        )}

        {rows.map((r, index) => {
          const m = methodOf(r.methodId);
          const isCash = m?.kind === "CASH";
          return (
            <Card key={r.key} style={{ gap: space(3) }}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <Text style={[styles.label, { flex: 1 }]}>{mode === "credit" ? "Acompte" : rows.length > 1 ? `Paiement ${index + 1}` : "Paiement"}</Text>
                {rows.length > 1 && (
                  <Pressable onPress={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} accessibilityLabel="Retirer ce paiement" hitSlop={8}>
                    <Trash2 size={18} color={colors.destructive} />
                  </Pressable>
                )}
              </View>
              <Chips value={r.methodId} onChange={(methodId) => update(r.key, { methodId, tendered: null })} options={methods.map((x) => [x.paymentMethodId, x.name])} />
              <GnfField
                label="Montant"
                value={r.amount}
                onChange={(amount) => update(r.key, { amount })}
                placeholder={mode === "credit" ? "0 (tout à crédit)" : undefined}
              />
              {isCash && r.amount !== null && r.amount > 0 && (
                <View style={{ gap: space(2) }}>
                  <GnfField label="Montant remis par le client" value={r.tendered} onChange={(tendered) => update(r.key, { tendered })} hint="Facultatif : pour calculer la monnaie à rendre." />
                  <Chips
                    value={r.tendered === null ? "" : String(r.tendered)}
                    onChange={(v) => update(r.key, { tendered: Number(v) })}
                    options={tenderSuggestions(r.amount).map((v) => [String(v), formatGnf(v, { withCurrency: false })])}
                  />
                </View>
              )}
              {m && !isCash && (
                <Field
                  label={`Référence${m.requiresReference ? "" : " (facultatif)"}`}
                  value={r.reference}
                  onChangeText={(reference) => update(r.key, { reference })}
                  placeholder="N° de transaction"
                  autoCapitalize="characters"
                  autoCorrect={false}
                />
              )}
            </Card>
          );
        })}
        {rows.length < methods.length && <Button label="Ajouter un mode de paiement" variant="ghost" icon={Plus} onPress={addRow} />}

        <Card style={{ gap: space(1) }}>
          <InfoRow label="Payé" value={formatGnf(paid)} />
          {mode === "credit" ? (
            <InfoRow label="À crédit" value={formatGnf(credit)} strong danger={!!creditOver} />
          ) : (
            <InfoRow label="Reste à payer" value={formatGnf(Math.max(0, remaining))} strong danger={remaining > 0} />
          )}
          {remaining < 0 && <InfoRow label="Excédent" value={formatGnf(-remaining)} danger />}
          {change > 0 && <InfoRow label="Monnaie à rendre" value={formatGnf(change)} strong />}
        </Card>

        <ErrorBanner message={error} />
      </ScrollView>
      <View style={{ padding: space(4), paddingTop: space(3), borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card }}>
        <Button label="Valider la vente" onPress={() => void submit()} loading={checkout.isPending} />
      </View>
    </KeyboardAvoidingView>
  );
}
