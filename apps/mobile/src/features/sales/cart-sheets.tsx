import { formatGnf, type DiscountInput } from "@micka/shared";
import { Minus, Package, Plus, Trash2, UserPlus, UserRound, Users, Wrench } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Image, Pressable, View } from "react-native";
import { Text, TextInput } from "@/components/text";
import { GnfField } from "@/components/gnf-field";
import { Badge, ListRow, ListState, SearchBar } from "@/components/lists";
import { Segmented, Sheet } from "@/components/sheet";
import { Button, ErrorBanner, Field, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { productImageUri, useCreateCustomer, useCustomers, type Customer } from "@/features/data";
import { ApiError } from "@/lib/api-client";
import { colors, radius, space } from "@/lib/theme";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { formatQty, lineName, usePosSearch, type CartLine, type PosProduct } from "./api";

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

// ---------------------------------------------------------------------------
// Recherche d'un article
// ---------------------------------------------------------------------------

const STOCK_TONE = { ok: "success", low: "warning", out: "danger", untracked: "muted" } as const;

export function ProductPickerSheet({ visible, initialQuery, onClose, onPick }: { visible: boolean; initialQuery: string; onClose: () => void; onPick: (p: PosProduct) => Promise<void> }) {
  const [text, setText] = useState(initialQuery);
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const q = useDebouncedValue(text.trim(), 250);
  const results = usePosSearch(q);

  useEffect(() => {
    if (visible) {
      setText(initialQuery);
      setError(null);
    }
  }, [visible, initialQuery]);

  async function pick(p: PosProduct) {
    setError(null);
    setAdding(p.id);
    try {
      await onPick(p);
    } catch (err) {
      setError(errorText(err, "Ajout impossible."));
    } finally {
      setAdding(null);
    }
  }

  return (
    <Sheet visible={visible} title="Ajouter un article" onClose={onClose} scroll={false} full>
      <SearchBar value={text} onChange={setText} placeholder="Nom, référence, code-barres, catégorie" />
      <ErrorBanner message={error} />
      <FlatList
        data={q ? (results.data ?? []) : []}
        keyExtractor={(p) => p.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: space(2), paddingBottom: space(4) }}
        renderItem={({ item: p }) => {
          const uri = productImageUri(p.imageUrl);
          const service = p.kind === "service";
          const stock = service
            ? "Prestation"
            : p.stock === null
              ? "Stock non suivi"
              : p.stockStatus === "out"
                ? "En rupture"
                : `Stock : ${formatQty(p.stock)}${p.unit ? ` ${p.unit.symbol}` : ""}`;
          return (
            <ListRow
              title={p.name}
              subtitle={[p.reference, p.category].filter(Boolean).join(" · ")}
              right={formatGnf(p.salePrice)}
              rightHint={adding === p.id ? <ActivityIndicator color={colors.primary} /> : undefined}
              badge={<Badge label={stock} tone={service ? "muted" : STOCK_TONE[p.stockStatus]} />}
              leading={
                uri ? (
                  <Image source={{ uri }} style={{ width: 44, height: 44, borderRadius: radius.sm, backgroundColor: colors.muted }} />
                ) : (
                  <View style={{ width: 44, height: 44, borderRadius: radius.sm, backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center" }}>
                    {service ? <Wrench size={20} color={colors.primary} /> : <Package size={20} color={colors.primary} />}
                  </View>
                )
              }
              onPress={adding ? undefined : () => void pick(p)}
            />
          );
        }}
        ListEmptyComponent={
          q ? (
            <ListState loading={results.isLoading} error={results.error} icon={Package} empty={`Aucun article pour « ${q} ».`} />
          ) : (
            <Text style={[styles.muted, { textAlign: "center", marginTop: space(6) }]}>Tapez au moins un caractère pour chercher.</Text>
          )
        }
      />
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Choix du client
// ---------------------------------------------------------------------------

/**
 * Choix d'un client (null : client comptoir / aucun client). Droit « Consulter les clients ».
 * Avec le droit « Créer un client » : création rapide (nom, téléphone), le nouveau client est choisi aussitôt.
 */
export function CustomerPickerSheet({ visible, title = "Client de la vente", noneLabel = "Client comptoir", noneHint = "Vente sans client identifié (pas de crédit)", onClose, onPick }: { visible: boolean; title?: string; noneLabel?: string; noneHint?: string; onClose: () => void; onPick: (customer: Customer | null) => Promise<void> | void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [creating, setCreating] = useState(false);
  const { hasPermission } = useAuth();
  const list = useCustomers(useDebouncedValue(text, 250), "");
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  useEffect(() => {
    if (visible) setCreating(false);
  }, [visible]);

  async function pick(customer: Customer | null) {
    setError(null);
    setPending(true);
    try {
      await onPick(customer);
      onClose();
    } catch (err) {
      setError(errorText(err, "Choix du client impossible."));
    } finally {
      setPending(false);
    }
  }

  if (creating) {
    // La recherche tapée sert de point de départ : un numéro va dans le téléphone, sinon dans le nom.
    const typed = text.trim();
    const looksLikePhone = /^[\d\s+]+$/.test(typed);
    return (
      <Sheet visible={visible} title="Nouveau client" onClose={onClose}>
        <NewCustomerForm initialName={looksLikePhone ? "" : typed} initialPhone={looksLikePhone ? typed : ""} onCancel={() => setCreating(false)} onCreated={(c) => void pick(c)} />
      </Sheet>
    );
  }

  return (
    <Sheet visible={visible} title={title} onClose={onClose} scroll={false} full>
      <SearchBar value={text} onChange={setText} placeholder="Nom ou téléphone" />
      <ErrorBanner message={error} />
      <FlatList
        data={items}
        keyExtractor={(c) => c.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: space(2), paddingBottom: space(4) }}
        ListHeaderComponent={
          <View style={{ marginBottom: space(2), gap: space(2) }}>
            {hasPermission("customers.create") && (
              <ListRow title="Nouveau client" subtitle="Créer le client en quelques secondes" leading={<UserPlus size={22} color={colors.primary} />} onPress={pending ? undefined : () => setCreating(true)} />
            )}
            <ListRow title={noneLabel} subtitle={noneHint} leading={<UserRound size={22} color={colors.mutedForeground} />} onPress={pending ? undefined : () => void pick(null)} />
          </View>
        }
        renderItem={({ item: c }) => (
          <ListRow
            title={c.name}
            subtitle={c.phone}
            rightHint={c.creditLimit > 0 ? `Crédit dispo. ${formatGnf(c.availableCredit)}` : undefined}
            badge={c.balance > 0 ? <Badge label={`Doit ${formatGnf(c.balance)}`} tone={c.overLimit ? "danger" : "warning"} /> : undefined}
            onPress={pending ? undefined : () => void pick(c)}
          />
        )}
        ListEmptyComponent={<ListState loading={list.isLoading} error={list.error} icon={Users} empty={text ? `Aucun client pour « ${text} ».` : "Aucun client."} />}
        onEndReached={() => list.hasNextPage && !list.isFetchingNextPage && void list.fetchNextPage()}
        onEndReachedThreshold={0.4}
      />
    </Sheet>
  );
}

/** Création rapide : nom et téléphone ; un téléphone déjà utilisé demande confirmation (ex. même famille). */
function NewCustomerForm({ initialName, initialPhone, onCancel, onCreated }: { initialName: string; initialPhone: string; onCancel: () => void; onCreated: (c: Customer) => void }) {
  const create = useCreateCustomer();
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState(initialPhone);
  const [error, setError] = useState<string | null>(null);

  async function submit(allowDuplicatePhone = false) {
    setError(null);
    if (name.trim().length === 0) return setError("Saisissez le nom du client.");
    try {
      onCreated(await create.mutateAsync({ name: name.trim(), phone: phone.trim() || null, ...(allowDuplicatePhone && { allowDuplicatePhone }) }));
    } catch (err) {
      if (err instanceof ApiError && err.code === "PHONE_IN_USE") {
        Alert.alert("Numéro déjà utilisé", `${err.message} Créer quand même un nouveau client ?`, [
          { text: "Annuler", style: "cancel" },
          { text: "Créer quand même", onPress: () => void submit(true) },
        ]);
        return;
      }
      setError(errorText(err, "Le client n'a pas pu être créé."));
    }
  }

  return (
    <>
      <ErrorBanner message={error} />
      <Field label="Nom" value={name} onChangeText={setName} placeholder="Ex. Mamadou Diallo" autoCapitalize="words" autoFocus={!initialName} />
      <Field label="Téléphone (facultatif)" value={phone} onChangeText={setPhone} placeholder="Ex. 622 00 00 00" keyboardType="phone-pad" autoFocus={!!initialName} />
      <Text style={styles.hint}>Adresse, plafond de crédit et autres informations se complètent ensuite sur le Web.</Text>
      <Button label="Créer et choisir ce client" icon={UserPlus} onPress={() => void submit()} loading={create.isPending} />
      <Button label="Retour à la liste" variant="ghost" onPress={onCancel} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Remise (ligne ou total)
// ---------------------------------------------------------------------------

export function DiscountSheet({
  visible,
  title,
  base,
  current,
  onSave,
  onClose,
}: {
  visible: boolean;
  title: string;
  /** Montant sur lequel s'applique la remise (pour l'aperçu). */
  base: number;
  current: DiscountInput | null;
  onSave: (discount: DiscountInput | null) => Promise<unknown>;
  onClose: () => void;
}) {
  const [type, setType] = useState<DiscountInput["type"]>("percent");
  const [pct, setPct] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setType(current?.type ?? "percent");
    setPct(current?.type === "percent" ? String(current.value).replace(".", ",") : "");
    setAmount(current?.type === "amount" ? current.value : null);
    setError(null);
  }, [visible, current]);

  const pctValue = Number(pct.replace(",", "."));
  const preview = type === "percent" ? (pct && !Number.isNaN(pctValue) ? Math.round((base * Math.min(100, Math.max(0, pctValue))) / 100) : 0) : Math.min(amount ?? 0, base);

  async function save(discount: DiscountInput | null) {
    setError(null);
    setPending(true);
    try {
      await onSave(discount);
      onClose();
    } catch (err) {
      setError(errorText(err, "Remise impossible."));
    } finally {
      setPending(false);
    }
  }

  function submit() {
    if (type === "percent") {
      if (!pct.trim() || Number.isNaN(pctValue) || pctValue < 0 || pctValue > 100) return setError("Saisissez un pourcentage entre 0 et 100.");
      void save(pctValue === 0 ? null : { type: "percent", value: pctValue });
    } else {
      if (amount === null) return setError("Saisissez un montant entier en GNF.");
      void save(amount === 0 ? null : { type: "amount", value: amount });
    }
  }

  return (
    <Sheet visible={visible} title={title} subtitle={`Sur ${formatGnf(base)}`} onClose={onClose}>
      <ErrorBanner message={error} />
      <Segmented
        value={type}
        onChange={setType}
        options={[
          ["percent", "En %"],
          ["amount", "En GNF"],
        ]}
      />
      {type === "percent" ? (
        <Field label="Pourcentage" value={pct} onChangeText={(t) => setPct(t.replace(/[^\d.,]/g, ""))} keyboardType="decimal-pad" placeholder="Ex. 10" autoFocus />
      ) : (
        <GnfField label="Montant" value={amount} onChange={setAmount} autoFocus />
      )}
      <Text style={styles.muted}>
        Remise : <Text style={{ fontWeight: "700", color: colors.foreground }}>{formatGnf(preview)}</Text>
      </Text>
      <Button label="Appliquer la remise" onPress={submit} loading={pending} />
      {current && <Button label="Retirer la remise" variant="outline" onPress={() => void save(null)} disabled={pending} />}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Ligne du panier : quantité, remise, retrait
// ---------------------------------------------------------------------------

export function LineSheet({
  line,
  onClose,
  onQuantity,
  onDiscount,
  onRemove,
}: {
  line: CartLine | null;
  onClose: () => void;
  onQuantity: (quantity: number) => Promise<unknown>;
  onDiscount: () => void;
  onRemove: () => Promise<unknown>;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const allowsDecimal = line?.product?.unit?.allowsDecimal ?? false;
  const unit = line?.product?.unit?.symbol;

  useEffect(() => {
    if (line) {
      setText(formatQty(line.quantity));
      setError(null);
    }
  }, [line]);

  const value = Number(text.replace(",", "."));

  async function run(fn: () => Promise<unknown>, close = false) {
    setError(null);
    setPending(true);
    try {
      await fn();
      if (close) onClose();
    } catch (err) {
      setError(errorText(err, "Modification impossible."));
    } finally {
      setPending(false);
    }
  }

  function saveQuantity(q: number) {
    if (!Number.isFinite(q) || q <= 0) return setError("La quantité doit être supérieure à 0.");
    if (!allowsDecimal && !Number.isInteger(q)) return setError(`Cet article se vend${unit ? ` en ${unit}` : ""} entiers : pas de décimales.`);
    setText(formatQty(q));
    void run(() => onQuantity(q));
  }

  const step = (delta: number) => {
    const base = Number.isFinite(value) ? value : (line?.quantity ?? 1);
    const next = Math.round((base + delta) * 1000) / 1000;
    if (next > 0) saveQuantity(next);
  };

  return (
    <Sheet visible={!!line} title={line ? lineName(line) : "Article"} subtitle={line ? `${formatGnf(line.unitPrice)} l'unité` : undefined} onClose={onClose}>
      <ErrorBanner message={error} />
      <View style={{ gap: space(1.5) }}>
        <Text style={styles.label}>Quantité{unit ? ` (${unit})` : ""}</Text>
        <View style={{ flexDirection: "row", gap: space(2), alignItems: "center" }}>
          <StepButton icon={Minus} label="Diminuer" onPress={() => step(-1)} disabled={pending || !(value > 1)} />
          <TextInput
            value={text}
            onChangeText={(t) => setText(t.replace(allowsDecimal ? /[^\d.,]/g : /\D/g, ""))}
            onEndEditing={() => line && value !== line.quantity && saveQuantity(value)}
            keyboardType={allowsDecimal ? "decimal-pad" : "number-pad"}
            selectTextOnFocus
            style={[styles.input, { flex: 1, textAlign: "center", fontSize: 20, fontWeight: "700" }]}
          />
          <StepButton icon={Plus} label="Augmenter" onPress={() => step(1)} disabled={pending} />
        </View>
        {line?.available !== null && line?.available !== undefined && (
          <Text style={[styles.hint, line.insufficientStock && { color: colors.destructive }]}>
            Stock disponible : {formatQty(line.available)}
            {unit ? ` ${unit}` : ""}
            {line.insufficientStock ? " · insuffisant" : ""}
          </Text>
        )}
      </View>
      {line && (
        <View style={{ gap: space(1) }}>
          <Text style={styles.muted}>
            Montant : <Text style={{ fontWeight: "700", color: colors.foreground }}>{formatGnf(line.gross - line.lineDiscount)}</Text>
            {line.lineDiscount > 0 ? ` (remise ${formatGnf(line.lineDiscount)})` : ""}
          </Text>
        </View>
      )}
      <Button label={line?.discount ? "Modifier la remise" : "Remise sur cette ligne"} variant="outline" onPress={onDiscount} disabled={pending} />
      <Button label="Retirer du panier" variant="danger" icon={Trash2} onPress={() => void run(onRemove, true)} disabled={pending} />
    </Sheet>
  );
}

function StepButton({ icon: Icon, label, onPress, disabled }: { icon: typeof Plus; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      style={({ pressed }) => ({ width: 48, height: 48, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, backgroundColor: pressed ? colors.muted : colors.card, opacity: disabled ? 0.5 : 1 })}
    >
      <Icon size={20} color={colors.primary} />
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Autorisation d'une remise au-delà du plafond
// ---------------------------------------------------------------------------

export function ApprovalSheet({ visible, pct, maxPct, onClose, onApprove }: { visible: boolean; pct: number; maxPct: number; onClose: () => void; onApprove: (login: string, password: string) => Promise<unknown> }) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (visible) {
      setLogin("");
      setPassword("");
      setError(null);
    }
  }, [visible]);

  async function submit() {
    setError(null);
    if (!login.trim() || !password) return setError("Saisissez l'identifiant et le mot de passe du responsable.");
    setPending(true);
    try {
      await onApprove(login.trim(), password);
      onClose();
    } catch (err) {
      setError(errorText(err, "Autorisation refusée."));
    } finally {
      setPending(false);
    }
  }

  return (
    <Sheet visible={visible} title="Autorisation du responsable" subtitle={`Remise de ${formatQty(pct)} % au-delà du plafond de ${formatQty(maxPct)} %.`} onClose={onClose}>
      <ErrorBanner message={error} />
      <Text style={styles.muted}>Un responsable ayant le droit d'accorder cette remise saisit ses identifiants sur ce téléphone. Ils ne sont pas enregistrés.</Text>
      <Field label="Identifiant du responsable" value={login} onChangeText={setLogin} autoCapitalize="none" autoCorrect={false} />
      <Field label="Mot de passe" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" onSubmitEditing={() => void submit()} />
      <Button label="Autoriser la remise" onPress={() => void submit()} loading={pending} />
    </Sheet>
  );
}
