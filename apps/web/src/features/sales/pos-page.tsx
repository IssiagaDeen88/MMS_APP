import { formatGnf } from "@micka/shared";
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  FileText,
  Loader2,
  Minus,
  Package,
  PauseCircle,
  Plus,
  Printer,
  Receipt,
  Search,
  ShieldCheck,
  ShoppingCart,
  Tag,
  Trash2,
  User,
  UserPlus,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/auth-context";
import { usePartners } from "@/features/partners/api";
import { formatPhone } from "@/features/partners/config";
import { PartnerFormDialog } from "@/features/partners/partner-form-dialog";
import { ProductThumb } from "@/features/products/product-bits";
import { api, ApiError } from "@/lib/api-client";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { cn } from "@/lib/utils";
import { useCartList, useCartMutations, useCurrentCart, useCurrentSession, usePosSearch, useQuoteActions, type Cart, type CartLine, type PosProduct, type QuoteDoc, type Sale } from "./api";
import { ApprovalDialog, DiscountDialog } from "./cart-dialogs";
import { PaymentDialog } from "./payment-dialog";
import { printDocument } from "./sale-actions";
import { CloseSessionDialog, OpenSessionCard, SessionBar } from "./session-components";

const qty = (q: number) => q.toLocaleString("fr-FR", { maximumFractionDigits: 3 });
const toNumber = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));
const errorText = (err: unknown) => (err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");

/** Ouvre le reçu ou la facture dans un nouvel onglet, prêt à imprimer. */
export function printSale(id: string, format: "ticket" | "a4") {
  printDocument("vente", id, format);
}

/** Écran de caisse : session, recherche d'articles, panier, encaissement. */
export function PosPage() {
  const session = useCurrentSession();
  const [closing, setClosing] = useState(false);

  if (session.isLoading) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Chargement…
      </div>
    );
  }
  if (session.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <span>{errorText(session.error)}</span>
      </Alert>
    );
  }
  if (!session.data) return <OpenSessionCard />;

  return (
    <div className="space-y-4">
      <SessionBar session={session.data} onClose={() => setClosing(true)} />
      <Till methods={session.data.methods} />
      {closing && <CloseSessionDialog session={session.data} onClose={() => setClosing(false)} />}
    </div>
  );
}

function Till({ methods }: { methods: Parameters<typeof PaymentDialog>[0]["methods"] }) {
  const cart = useCurrentCart();
  const mutations = useCartMutations();
  const [paying, setPaying] = useState(false);
  const [sale, setSale] = useState<Sale | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  if (cart.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <span>{errorText(cart.error)}</span>
      </Alert>
    );
  }
  if (!cart.data) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Chargement du panier…
      </div>
    );
  }
  const c = cart.data;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_420px] xl:grid-cols-[minmax(0,1fr)_460px]">
      <ProductSearch
        inputRef={searchRef}
        onAdd={async (item) => {
          try {
            await mutations.addItem.mutateAsync({ cartId: c.id, ...(item.kind === "service" ? { serviceId: item.id } : { productId: item.id }) });
          } catch (err) {
            toast.error(errorText(err));
          }
        }}
      />
      <CartPanel cart={c} onPay={() => setPaying(true)} />
      {paying && (
        <PaymentDialog
          cart={c}
          methods={methods}
          onClose={() => setPaying(false)}
          onDone={(s) => {
            setPaying(false);
            setSale(s);
            void cart.refetch();
          }}
        />
      )}
      {sale && (
        <SaleDoneDialog
          sale={sale}
          onClose={() => {
            setSale(null);
            setTimeout(() => searchRef.current?.focus(), 50);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Recherche d'articles
// ---------------------------------------------------------------------------

function ProductSearch({ onAdd, inputRef }: { onAdd: (item: PosProduct) => Promise<void>; inputRef: React.RefObject<HTMLInputElement | null> }) {
  const [text, setText] = useState("");
  const q = useDebouncedValue(text.trim(), 200);
  const results = usePosSearch(q);
  const items = q ? (results.data ?? []) : [];

  useEffect(() => inputRef.current?.focus(), [inputRef]);

  // Le champ est vidé tout de suite : avec une douchette, le code suivant peut arriver avant la réponse du serveur.
  async function add(item: PosProduct) {
    setText("");
    inputRef.current?.focus();
    await onAdd(item);
  }

  /** Entrée : code-barres ou référence exacte (douchette), ou résultat unique → ajouté directement. */
  async function onEnter() {
    const value = text.trim();
    if (!value) return;
    setText("");
    // Résultats affichés seulement s'ils correspondent au texte tapé (pas ceux de la saisie précédente).
    const upToDate = value === q && results.data && !results.isPlaceholderData && !results.isFetching;
    const fresh = upToDate ? results.data! : await fetchExact(value);
    const pick = fresh.find((p) => p.exact) ?? (fresh.length === 1 ? fresh[0] : undefined);
    if (pick) return void (await onAdd(pick));
    if (fresh.length === 0) toast.error(`Aucun article pour « ${value} ».`);
    // Plusieurs résultats : la recherche est remise pour choisir (si rien n'a été tapé depuis).
    else setText((current) => current || value);
  }

  /** La douchette tape plus vite que la recherche différée : recherche immédiate du code scanné. */
  const fetchExact = (value: string) => api.request<NonNullable<typeof results.data>>(`/pos/products?q=${encodeURIComponent(value)}`);

  return (
    <Card className="flex flex-col p-4 lg:min-h-[420px]">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={inputRef}
          type="search"
          aria-label="Rechercher un article"
          placeholder="Article ou prestation : nom, référence, code-barres (douchette)…"
          className="h-12 pl-10 text-base"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void onEnter();
            }
          }}
        />
      </div>
      <div className="mt-4 flex-1">
        {!q ? (
          <div className="flex h-full flex-col items-center justify-center py-4 text-center text-muted-foreground lg:py-12">
            <Search className="hidden size-10 lg:block" />
            <p className="mt-3 text-sm">Tapez le nom d'un article ou d'une prestation, ou scannez un code-barres.</p>
            <p className="text-xs">Entrée ajoute directement l'article trouvé.</p>
          </div>
        ) : results.isLoading ? (
          <div className="flex justify-center py-12 text-muted-foreground">
            <Loader2 className="animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">Aucun article pour « {q} ».</p>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {items.map((p) => (
              <button
                key={`${p.kind}:${p.id}`}
                type="button"
                onClick={() => void add(p)}
                className={cn(
                  "flex flex-col gap-2 rounded-lg border bg-card p-2.5 text-left transition-colors hover:border-primary hover:bg-primary/5",
                  p.stockStatus === "out" && "opacity-70",
                )}
              >
                {p.kind === "service" ? (
                  <span className="flex aspect-square w-full items-center justify-center rounded-lg border bg-primary/5">
                    <Wrench className="size-8 text-primary" />
                  </span>
                ) : (
                  <ProductThumb product={p} className="aspect-square h-auto w-full" />
                )}
                <span className="line-clamp-2 text-sm leading-tight font-medium">{p.name}</span>
                <span className="mt-auto flex items-end justify-between gap-1">
                  <span className="text-sm font-semibold text-primary">{formatGnf(p.salePrice)}</span>
                  {p.kind === "service" && <span className="text-xs text-primary">Prestation</span>}
                  {p.trackStock && (
                    <span className={cn("text-xs", p.stockStatus === "out" ? "text-destructive" : p.stockStatus === "low" ? "text-amber-700" : "text-muted-foreground")}>
                      {p.stockStatus === "out" ? "Rupture" : `${qty(p.stock ?? 0)} ${p.unit?.symbol ?? ""}`}
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Panier
// ---------------------------------------------------------------------------

function CartPanel({ cart, onPay }: { cart: Cart; onPay: () => void }) {
  const { hasPermission } = useAuth();
  const m = useCartMutations();
  const [dialog, setDialog] = useState<"global-discount" | "approval" | "clear" | "abandon" | "quote" | null>(null);
  const t = cart.totals;
  const empty = cart.lines.length === 0;
  const blocked = cart.warnings.insufficientStock || cart.warnings.unavailableProducts || cart.discount.needsApproval;

  const run = async (p: Promise<unknown>, ok?: string) => {
    try {
      await p;
      if (ok) toast.success(ok);
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  return (
    <Card className="flex flex-col overflow-hidden lg:sticky lg:top-4 lg:max-h-[calc(100vh-7rem)]">
      <HeldCarts current={cart} />
      <CustomerPicker cart={cart} />

      <div className="min-h-32 flex-1 divide-y overflow-y-auto">
        {empty ? (
          <div className="flex flex-col items-center justify-center py-10 text-center text-muted-foreground">
            <ShoppingCart className="size-9" />
            <p className="mt-2 text-sm">Panier vide</p>
          </div>
        ) : (
          cart.lines.map((line) => <LineRow key={line.id} cart={cart} line={line} />)
        )}
      </div>

      <div className="space-y-2 border-t bg-muted/30 p-4 text-sm">
        <div className="flex justify-between">
          <span className="text-muted-foreground">
            Sous-total ({qty(t.itemsCount)} article{t.itemsCount > 1 ? "s" : ""})
          </span>
          <span>{formatGnf(t.subtotal)}</span>
        </div>
        {t.lineDiscounts > 0 && (
          <div className="flex justify-between text-muted-foreground">
            <span>Remises sur les lignes</span>
            <span>−{formatGnf(t.lineDiscounts)}</span>
          </div>
        )}
        <div className="flex items-center justify-between">
          <button type="button" className="flex items-center gap-1.5 text-primary hover:underline disabled:opacity-50" disabled={empty} onClick={() => setDialog("global-discount")}>
            <Tag className="size-3.5" />
            {t.globalDiscount > 0 ? "Remise sur le total" : "Ajouter une remise sur le total"}
          </button>
          {t.globalDiscount > 0 && <span className="text-muted-foreground">−{formatGnf(t.globalDiscount)}</span>}
        </div>
        {t.vatRate > 0 && (
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>dont TVA {t.vatRate} %</span>
            <span>{formatGnf(t.vatTotal)}</span>
          </div>
        )}
        <div className="flex items-end justify-between pt-1">
          <span className="text-base font-semibold">Total</span>
          <span className="text-2xl font-bold">{formatGnf(t.total)}</span>
        </div>

        {cart.discount.needsApproval && (
          <Alert className="border-warning/40 bg-warning/10">
            <ShieldCheck className="text-amber-700" />
            <div className="space-y-2">
              <p>
                Remise de {cart.discount.pct.toLocaleString("fr-FR")} % : au-delà du plafond de {cart.discount.maxPct.toLocaleString("fr-FR")} %.
              </p>
              <Button size="sm" variant="outline" onClick={() => setDialog("approval")}>
                Faire autoriser par un responsable
              </Button>
            </div>
          </Alert>
        )}
        {cart.discount.approvedBy && !cart.discount.needsApproval && cart.discount.pct > cart.discount.maxPct && (
          <p className="flex items-center gap-1.5 text-xs text-green-800">
            <CheckCircle2 className="size-3.5" />
            Remise autorisée par {cart.discount.approvedBy}
          </p>
        )}
        {cart.warnings.insufficientStock && (
          <p className="flex items-center gap-1.5 text-xs text-destructive">
            <AlertTriangle className="size-3.5" />
            Stock insuffisant sur au moins une ligne.
          </p>
        )}

        <Button size="lg" className="mt-2 h-12 w-full text-base" disabled={empty || blocked} onClick={onPay}>
          <Receipt />
          Encaisser {empty ? "" : formatGnf(t.total)}
        </Button>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Button variant="outline" size="sm" disabled={empty || cart.discount.needsApproval || cart.warnings.unavailableProducts} onClick={() => setDialog("quote")}>
            <FileText />
            Devis
          </Button>
          <Button variant="outline" size="sm" disabled={empty || m.create.isPending} onClick={() => run(m.create.mutateAsync(undefined), "Panier mis en attente.")}>
            <PauseCircle />
            Attente
          </Button>
          <Button variant="outline" size="sm" disabled={empty} onClick={() => setDialog("clear")}>
            <Trash2 />
            Vider
          </Button>
          <Button variant="outline" size="sm" disabled={empty} onClick={() => setDialog("abandon")}>
            <Ban />
            Abandon
          </Button>
        </div>
        {!hasPermission("cash.collect") && <p className="text-xs text-muted-foreground">Vous n'avez pas le droit d'encaisser : un caissier doit valider la vente.</p>}
      </div>

      {dialog === "global-discount" && (
        <DiscountDialog
          title="Remise sur le total"
          base={t.subtotal - t.lineDiscounts}
          current={cart.globalDiscountInput}
          onSave={(discount) => m.update.mutateAsync({ cartId: cart.id, discount })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "quote" && <QuoteDialog cart={cart} onClose={() => setDialog(null)} />}
      {dialog === "approval" && (
        <ApprovalDialog
          pct={cart.discount.pct}
          maxPct={cart.discount.maxPct}
          onApprove={async (login, password) => {
            await m.approveDiscount.mutateAsync({ cartId: cart.id, login, password });
            toast.success("Remise autorisée.");
          }}
          onClose={() => setDialog(null)}
        />
      )}
      <ConfirmDialog
        open={dialog === "clear" || dialog === "abandon"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={dialog === "clear" ? "Vider le panier ?" : "Abandonner ce panier ?"}
        description={
          <p>
            {dialog === "clear"
              ? "Toutes les lignes et la remise seront retirées. Le panier reste ouvert."
              : "Le client ne prend rien. Le panier est conservé dans l'historique pour contrôle, et un nouveau panier vide s'ouvre."}
          </p>
        }
        confirmLabel={dialog === "clear" ? "Vider" : "Abandonner"}
        destructive
        pending={m.clear.isPending || m.abandon.isPending}
        onConfirm={async () => {
          await run(dialog === "clear" ? m.clear.mutateAsync(cart.id) : m.abandon.mutateAsync(cart.id));
          setDialog(null);
        }}
      />
    </Card>
  );
}

/** Paniers en attente : un clic pour reprendre (le panier en cours passe en attente). */
function HeldCarts({ current }: { current: Cart }) {
  const list = useCartList();
  const m = useCartMutations();
  const held = (list.data ?? []).filter((c) => c.status === "ON_HOLD" && c.id !== current.id);
  return (
    <div className="flex items-center gap-2 overflow-x-auto border-b px-3 py-2">
      <span className="shrink-0 rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground">
        {current.customer?.name ?? current.label ?? "Panier en cours"}
      </span>
      {held.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => m.update.mutateAsync({ cartId: c.id, status: "OPEN" }).catch((err) => toast.error(errorText(err)))}
          className="flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs hover:border-primary"
          title="Reprendre ce panier"
        >
          <PauseCircle className="size-3.5 text-amber-600" />
          {c.customer ?? c.label ?? "En attente"} · {formatGnf(c.total)}
        </button>
      ))}
      <Button
        variant="ghost"
        size="sm"
        className="ml-auto shrink-0"
        onClick={() => m.create.mutateAsync(undefined).catch((err) => toast.error(errorText(err)))}
        disabled={current.lines.length === 0}
        title="Mettre ce panier en attente et servir un autre client"
      >
        <Plus />
        Nouveau panier
      </Button>
    </div>
  );
}

/** Client comptoir, client existant ou création rapide. */
function CustomerPicker({ cart }: { cart: Cart }) {
  const { hasPermission } = useAuth();
  const m = useCartMutations();
  const [searching, setSearching] = useState(false);
  const [creating, setCreating] = useState(false);
  const [text, setText] = useState("");
  const q = useDebouncedValue(text.trim(), 250);
  const results = usePartners("customer", { q, page: 1 });
  const setCustomer = (customerId: string | null) => m.update.mutateAsync({ cartId: cart.id, customerId }).catch((err) => toast.error(errorText(err)));

  if (cart.customer) {
    return (
      <div className="flex items-center gap-3 border-b px-4 py-2.5">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary font-semibold text-primary">{cart.customer.name.slice(0, 1)}</div>
        <div className="min-w-0 flex-1 text-sm">
          <p className="truncate font-medium">{cart.customer.name}</p>
          <p className="text-xs text-muted-foreground">
            {formatPhone(cart.customer.phone)}
            {cart.customer.creditLimit > 0 && ` · crédit disponible ${formatGnf(cart.customer.availableCredit)}`}
            {cart.customer.balance > 0 && ` · doit ${formatGnf(cart.customer.balance)}`}
          </p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Client comptoir" onClick={() => setCustomer(null)}>
          <X />
        </Button>
      </div>
    );
  }

  return (
    <div className="relative border-b px-4 py-2.5">
      {!searching ? (
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setSearching(true)} className="flex flex-1 items-center gap-2 text-left text-sm text-muted-foreground hover:text-foreground">
            <User className="size-4" />
            Client comptoir <span className="text-xs">(choisir un client…)</span>
          </button>
          {hasPermission("customers.create") && (
            <Button variant="ghost" size="sm" onClick={() => setCreating(true)}>
              <UserPlus />
              Nouveau
            </Button>
          )}
        </div>
      ) : (
        <div>
          <div className="flex gap-2">
            <Input autoFocus placeholder="Nom ou téléphone du client…" value={text} onChange={(e) => setText(e.target.value)} className="h-9" />
            <Button variant="ghost" size="icon" aria-label="Fermer" onClick={() => (setSearching(false), setText(""))}>
              <X />
            </Button>
          </div>
          {q && (
            <div className="absolute inset-x-4 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border bg-card shadow-lg">
              {(results.data?.items ?? []).length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground">Aucun client trouvé.</p>
              ) : (
                results.data!.items.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
                    onClick={async () => {
                      await setCustomer(p.id);
                      setSearching(false);
                      setText("");
                    }}
                  >
                    <span>
                      <span className="block font-medium">{p.name}</span>
                      <span className="text-xs text-muted-foreground">{formatPhone(p.phone)}</span>
                    </span>
                    {p.balance > 0 && <span className="text-xs text-muted-foreground">doit {formatGnf(p.balance)}</span>}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}
      {creating && <PartnerFormDialog kind="customer" onClose={() => setCreating(false)} onCreated={(p) => void setCustomer(p.id)} />}
    </div>
  );
}

function LineRow({ cart, line }: { cart: Cart; line: CartLine }) {
  const { hasPermission } = useAuth();
  const m = useCartMutations();
  const [quantity, setQuantity] = useState(qty(line.quantity));
  const [dialog, setDialog] = useState<"discount" | "price" | null>(null);
  const [price, setPrice] = useState(String(line.unitPrice));
  const unit = line.product?.unit;
  const step = 1;
  const name = line.product?.name ?? line.service?.name ?? "Article retiré";
  /** Prix de la fiche produit ou du catalogue des services. */
  const catalogPrice = line.product?.salePrice ?? line.service?.price ?? line.unitPrice;

  useEffect(() => setQuantity(qty(line.quantity)), [line.quantity]);

  const save = (body: { quantity?: number; unitPrice?: number }) =>
    m.updateItem.mutateAsync({ cartId: cart.id, itemId: line.id, ...body }).catch((err) => {
      toast.error(errorText(err));
      setQuantity(qty(line.quantity));
    });

  function commitQuantity() {
    const value = toNumber(quantity);
    if (Number.isNaN(value) || value <= 0) return setQuantity(qty(line.quantity));
    if (value !== line.quantity) void save({ quantity: value });
  }

  return (
    // Ligne ajoutée au panier : apparition en fondu (les lignes existantes ne bougent pas, elles gardent leur clé).
    <div className={cn("px-4 py-3 animate-in fade-in-0 slide-in-from-top-1 duration-200", line.insufficientStock && "bg-destructive/5")}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 truncate text-sm font-medium">
            {line.kind === "service" && <Wrench className="size-3.5 shrink-0 text-primary" aria-label="Prestation" />}
            {name}
          </p>
          <p className="text-xs text-muted-foreground">
            {hasPermission("sales.price_override") ? (
              <button type="button" className="underline decoration-dotted hover:text-foreground" onClick={() => setDialog("price")}>
                {formatGnf(line.unitPrice)}
              </button>
            ) : (
              formatGnf(line.unitPrice)
            )}
            {unit && ` / ${unit.symbol}`}
            {line.priceOverridden && <span className="ml-1 text-amber-700">{cart.quoteId ? "(prix du devis)" : "(prix modifié)"}</span>}
          </p>
          {line.insufficientStock && (
            <p className="mt-0.5 text-xs text-destructive">
              Stock disponible : {qty(line.available ?? 0)} {unit?.symbol}
            </p>
          )}
          {line.product?.archived && <p className="mt-0.5 text-xs text-destructive">Article retiré de la vente : supprimez la ligne.</p>}
          {line.service?.archived && <p className="mt-0.5 text-xs text-destructive">Prestation plus proposée : supprimez la ligne.</p>}
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold">{formatGnf(line.gross - line.lineDiscount)}</p>
          {line.lineDiscount > 0 && <p className="text-xs text-muted-foreground line-through">{formatGnf(line.gross)}</p>}
        </div>
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <Button
          variant="outline"
          size="icon"
          className="size-8"
          aria-label="Diminuer la quantité"
          disabled={line.quantity <= step}
          onClick={() => save({ quantity: Math.round((line.quantity - step) * 1000) / 1000 })}
        >
          <Minus />
        </Button>
        <Input
          aria-label={`Quantité : ${name}`}
          inputMode="decimal"
          className="h-8 w-16 text-center"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          onBlur={commitQuantity}
          onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
        />
        <Button variant="outline" size="icon" className="size-8" aria-label="Augmenter la quantité" onClick={() => save({ quantity: Math.round((line.quantity + step) * 1000) / 1000 })}>
          <Plus />
        </Button>
        <Button variant="ghost" size="sm" className={cn("ml-auto h-8", line.discount && "text-primary")} onClick={() => setDialog("discount")}>
          <Tag />
          {line.discount ? (line.discount.type === "percent" ? `−${line.discount.value} %` : `−${formatGnf(line.lineDiscount)}`) : "Remise"}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 text-muted-foreground hover:text-destructive"
          aria-label="Retirer la ligne"
          onClick={() => m.removeItem.mutateAsync({ cartId: cart.id, itemId: line.id }).catch((err) => toast.error(errorText(err)))}
        >
          <Trash2 />
        </Button>
      </div>

      {dialog === "discount" && (
        <DiscountDialog
          title={`Remise : ${name}`}
          base={line.gross}
          current={line.discount}
          onSave={(discount) => m.updateItem.mutateAsync({ cartId: cart.id, itemId: line.id, discount })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "price" && (
        <Dialog open onOpenChange={(o) => !o && setDialog(null)}>
          <DialogContent>
            <DialogTitle>Modifier le prix</DialogTitle>
            <DialogDescription>
              {name} · prix {line.kind === "service" ? "du catalogue" : "de la fiche"} : {formatGnf(catalogPrice)}. La modification est enregistrée avec la vente.
            </DialogDescription>
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const value = Number(price.replace(/\s/g, ""));
                if (!Number.isInteger(value) || value < 0) return toast.error("Saisissez un prix entier en GNF.");
                await save({ unitPrice: value });
                setDialog(null);
              }}
            >
              <Input autoFocus inputMode="numeric" aria-label="Nouveau prix unitaire" value={price} onChange={(e) => setPrice(e.target.value)} />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => (setPrice(String(catalogPrice)), void save({ unitPrice: catalogPrice }), setDialog(null))}>
                  {line.kind === "service" ? "Prix du catalogue" : "Prix de la fiche"}
                </Button>
                <Button type="submit">Appliquer</Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Vente enregistrée
// ---------------------------------------------------------------------------

function SaleDoneDialog({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <div className="flex flex-col items-center gap-2 pt-2 text-center">
          <CheckCircle2 className="size-12 text-success" />
          <DialogTitle className="text-xl">Vente enregistrée</DialogTitle>
          <DialogDescription>
            Facture <strong className="text-foreground">{sale.number}</strong> · {formatGnf(sale.total)}
          </DialogDescription>
        </div>
        {sale.change > 0 && (
          <div className="rounded-xl bg-success/10 p-4 text-center">
            <p className="text-sm text-green-800">Monnaie à rendre</p>
            <p className="text-3xl font-bold text-green-800">{formatGnf(sale.change)}</p>
          </div>
        )}
        {sale.due > 0 && (
          <p className="rounded-lg bg-warning/10 p-3 text-center text-sm text-amber-800">
            {formatGnf(sale.due)} à crédit, ajoutés à la créance de {sale.customer?.name}.
          </p>
        )}
        {sale.items.some((i) => i.serviceOrder) && (
          <div className="rounded-lg bg-primary/5 p-3 text-sm">
            <p className="font-medium">Prestations à réaliser (réglées par cette facture) :</p>
            <ul className="mt-1 space-y-0.5">
              {sale.items
                .filter((i) => i.serviceOrder)
                .map((i) => (
                  <li key={i.id}>
                    <Link to={`/services/prestations/${i.serviceOrder!.id}`} className="text-primary hover:underline" onClick={onClose}>
                      {i.serviceOrder!.number}
                    </Link>{" "}
                    · {i.description}
                  </li>
                ))}
            </ul>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={() => printSale(sale.id, "ticket")}>
            <Printer />
            Ticket
          </Button>
          <Button variant="outline" onClick={() => printSale(sale.id, "a4")}>
            <FileText />
            Facture A4
          </Button>
        </div>
        <Button size="lg" onClick={onClose} autoFocus>
          <Package />
          Nouvelle vente
        </Button>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Devis
// ---------------------------------------------------------------------------

/** Le panier devient un devis numéroté (imprimable), puis le panier est vidé. */
function QuoteDialog({ cart, onClose }: { cart: Cart; onClose: () => void }) {
  const { createFromCart } = useQuoteActions();
  const [days, setDays] = useState("30");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [quote, setQuote] = useState<QuoteDoc | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const validityDays = Number(days);
    if (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > 365) return setError("Durée de validité : entre 1 et 365 jours.");
    try {
      setQuote(await createFromCart.mutateAsync({ cartId: cart.id, validityDays, note: note.trim() || null }));
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !createFromCart.isPending && onClose()}>
      <DialogContent>
        {quote ? (
          <>
            <div className="flex flex-col items-center gap-2 pt-2 text-center">
              <CheckCircle2 className="size-12 text-success" />
              <DialogTitle className="text-xl">Devis enregistré</DialogTitle>
              <DialogDescription>
                <strong className="text-foreground">{quote.number}</strong> · {formatGnf(quote.total)} · le panier a été vidé pour le client suivant.
              </DialogDescription>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => printDocument("devis", quote.id, "a4")}>
                <Printer />
                Imprimer (A4)
              </Button>
              <Button variant="outline" asChild>
                <Link to={`/ventes/devis/${quote.id}`}>
                  <FileText />
                  Voir le devis
                </Link>
              </Button>
            </div>
            <Button onClick={onClose}>Terminé</Button>
          </>
        ) : (
          <>
            <DialogTitle>Enregistrer en devis</DialogTitle>
            <DialogDescription>
              {cart.customer ? `Pour ${cart.customer.name}` : "Sans client (vous pouvez en choisir un dans le panier)"} · {formatGnf(cart.totals.total)}. Aucun effet sur le stock ni sur la caisse.
            </DialogDescription>
            <form onSubmit={submit} className="space-y-4" noValidate>
              {error && (
                <Alert variant="destructive">
                  <AlertCircle />
                  <span>{error}</span>
                </Alert>
              )}
              <div className="space-y-2">
                <label htmlFor="quote-days" className="text-sm font-medium">
                  Valable pendant (jours)
                </label>
                <Input id="quote-days" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
              </div>
              <div className="space-y-2">
                <label htmlFor="quote-note" className="text-sm font-medium">
                  Note imprimée (facultative)
                </label>
                <Input id="quote-note" placeholder="Ex. livraison incluse" value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={onClose} disabled={createFromCart.isPending}>
                  Annuler
                </Button>
                <Button type="submit" disabled={createFromCart.isPending}>
                  {createFromCart.isPending ? <Loader2 className="animate-spin" /> : <FileText />}
                  Enregistrer le devis
                </Button>
              </div>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
