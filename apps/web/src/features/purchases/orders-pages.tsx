import { formatGnf, PURCHASE_ORDER_STATUS_LABELS, type PurchaseOrderStatus } from "@micka/shared";
import { AlertCircle, ArrowLeft, Ban, CheckCheck, ClipboardList, Loader2, PackageCheck, PackageX, Pencil, Plus, Printer, Save, Send, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Field } from "@/components/form-section";
import { GnfInput } from "@/components/gnf-input";
import { Pagination } from "@/components/pagination";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-context";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  usePurchaseOrder,
  usePurchaseOrderActions,
  usePurchaseOrders,
  useRestockSuggestions,
  type LineProduct,
  type PurchaseOrder,
  type RestockItem,
  type RestockState,
} from "./api";
import {
  dateOnly,
  Empty,
  errorText,
  Line,
  ListToolbar,
  LoadError,
  Loading,
  OrderStatusBadge,
  printPurchase,
  ProductPicker,
  qty,
  ReasonDialog,
  Summary,
  SupplierPicker,
  toNumber,
  useListFilters,
} from "./purchase-bits";

// ---------------------------------------------------------------------------
// Liste
// ---------------------------------------------------------------------------

export function OrdersListPage() {
  const { hasPermission } = useAuth();
  const filters = useListFilters();
  const query = {
    q: filters.get("q"),
    from: filters.get("du"),
    to: filters.get("au"),
    status: filters.get("etat"),
    supplierId: filters.get("fournisseur"),
    page: filters.page,
  };
  const orders = usePurchaseOrders(query);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">Commandes passées aux fournisseurs et suivi des livraisons.</p>
        {hasPermission("purchases.create") && (
          <Button asChild>
            <Link to="/achats/commandes/nouvelle">
              <Plus />
              Nouvelle commande
            </Link>
          </Button>
        )}
      </div>
      <ListToolbar
        placeholder="N° de commande ou fournisseur…"
        filters={filters}
        query={query}
        canExport={hasPermission("purchases.export")}
        exportPath="/purchase-orders/export"
        exportName="commandes-fournisseurs.csv"
        extra={
          <NativeSelect value={filters.get("etat")} onChange={(e) => filters.set("etat", e.target.value)} aria-label="État">
            <option value="">Tous les états</option>
            {(Object.keys(PURCHASE_ORDER_STATUS_LABELS) as PurchaseOrderStatus[]).map((s) => (
              <option key={s} value={s}>
                {PURCHASE_ORDER_STATUS_LABELS[s]}
              </option>
            ))}
          </NativeSelect>
        }
      />
      {filters.get("fournisseur") && (
        <p className="text-sm text-muted-foreground">
          Commandes d'un fournisseur ·{" "}
          <button type="button" className="text-primary underline" onClick={() => filters.set("fournisseur", "")}>
            voir toutes les commandes
          </button>
        </p>
      )}

      {orders.data && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Summary label="En attente de livraison" value={String(orders.data.summary.pendingCount)} hint="commandes passées, pas encore entièrement reçues" />
          <Summary label="Valeur de ces commandes" value={formatGnf(orders.data.summary.pendingTotal)} />
        </div>
      )}

      {orders.isError ? (
        <LoadError error={orders.error} fallback="Impossible de charger les commandes." />
      ) : !orders.data ? (
        <Loading />
      ) : orders.data.items.length === 0 ? (
        <Empty icon={<ClipboardList />} title="Aucune commande" text="Préparez un bon de commande, envoyez-le au fournisseur, puis réceptionnez la marchandise à la livraison." />
      ) : (
        <>
          <Card className="hidden overflow-hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Commande</TableHead>
                  <TableHead>Fournisseur</TableHead>
                  <TableHead>Créée le</TableHead>
                  <TableHead>Livraison prévue</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>État</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.data.items.map((o) => (
                  <TableRow key={o.id} className={o.status === "CANCELLED" ? "opacity-60" : undefined}>
                    <TableCell>
                      <Link to={`/achats/commandes/${o.id}`} className="font-medium text-primary hover:underline">
                        {o.number}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {o.itemsCount} ligne{o.itemsCount > 1 ? "s" : ""}
                        {o.receiptsCount > 0 && ` · ${o.receiptsCount} réception${o.receiptsCount > 1 ? "s" : ""}`}
                      </span>
                    </TableCell>
                    <TableCell>{o.supplier.name}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{dateOnly(o.createdAt)}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{dateOnly(o.expectedAt)}</TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap">{formatGnf(o.total)}</TableCell>
                    <TableCell>
                      <OrderStatusBadge status={o.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <div className="md:hidden">
            {orders.data.items.map((o) => (
              <Link key={o.id} to={`/achats/commandes/${o.id}`}>
                <Card className={cn("mb-3 flex items-center justify-between gap-3 p-3", o.status === "CANCELLED" && "opacity-60")}>
                  <div className="min-w-0">
                    <p className="font-medium">{o.number}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {dateOnly(o.createdAt)} · {o.supplier.name}
                    </p>
                    <div className="mt-1">
                      <OrderStatusBadge status={o.status} />
                    </div>
                  </div>
                  <p className="font-semibold whitespace-nowrap">{formatGnf(o.total)}</p>
                </Card>
              </Link>
            ))}
          </div>
          <Pagination page={orders.data.page} pageCount={orders.data.pageCount} total={orders.data.total} onPageChange={(p) => filters.set("page", String(p))} noun="commande" />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Saisie (création ou modification d'un brouillon)
// ---------------------------------------------------------------------------

interface DraftLine {
  product: LineProduct;
  quantity: string;
  unitCost: number | null;
}

export const OrderNewPage = () => <OrderEditor />;

export function OrderEditPage() {
  const { id = "" } = useParams();
  const order = usePurchaseOrder(id);
  if (order.isError) return <LoadError error={order.error} fallback="Impossible de charger la commande." />;
  if (!order.data) return <Loading />;
  if (!order.data.canEdit) {
    return (
      <Alert>
        <AlertCircle />
        <span>
          La commande {order.data.number} n'est plus un brouillon : elle ne peut plus être modifiée.{" "}
          <Link to={`/achats/commandes/${id}`} className="font-medium text-primary underline">
            Voir la commande
          </Link>
        </span>
      </Alert>
    );
  }
  return <OrderEditor order={order.data} />;
}

function OrderEditor({ order }: { order?: PurchaseOrder }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { hasPermission } = useAuth();
  const { create, update, place } = usePurchaseOrderActions();
  const preset = params.get("fournisseur") && params.get("nom") ? { id: params.get("fournisseur")!, name: params.get("nom")! } : null;
  const [supplier, setSupplier] = useState<{ id: string; name: string } | null>(order ? order.supplier : preset);
  const [expectedAt, setExpectedAt] = useState(order?.expectedAt?.slice(0, 10) ?? "");
  const [note, setNote] = useState(order?.note ?? "");
  const [lines, setLines] = useState<DraftLine[]>(order ? order.items.map((i) => ({ product: i.product, quantity: String(i.quantity), unitCost: i.unitCost })) : []);
  const [error, setError] = useState<string | null>(null);
  const [restockOpen, setRestockOpen] = useState(false);
  const pending = create.isPending || update.isPending || place.isPending;

  const parsed = lines.map((l) => {
    const q = l.quantity.trim() ? toNumber(l.quantity) : NaN;
    const invalid = Number.isNaN(q) || q <= 0 || (!l.product.allowsDecimal && !Number.isInteger(q));
    return { ...l, q, invalid, amount: invalid || l.unitCost === null ? 0 : Math.round(q * l.unitCost) };
  });
  const total = parsed.reduce((s, l) => s + l.amount, 0);

  async function save(andPlace: boolean) {
    setError(null);
    if (!supplier) return setError("Choisissez le fournisseur.");
    if (lines.length === 0) return setError("Ajoutez au moins un produit.");
    const bad = parsed.find((l) => l.invalid);
    if (bad) return setError(`Quantité invalide pour « ${bad.product.name} »${bad.product.allowsDecimal ? "" : " (nombre entier attendu)"}.`);
    if (parsed.some((l) => l.unitCost === null)) return setError("Indiquez le coût unitaire de chaque produit.");
    const body = {
      supplierId: supplier.id,
      expectedAt: expectedAt || null,
      note: note.trim() || null,
      items: parsed.map((l) => ({ productId: l.product.id, quantity: l.q, unitCost: l.unitCost! })),
    };
    try {
      let saved = order ? await update.mutateAsync({ id: order.id, ...body }) : await create.mutateAsync(body);
      if (andPlace) saved = await place.mutateAsync(saved.id);
      toast.success(andPlace ? `Commande ${saved.number} passée.` : `Brouillon ${saved.number} enregistré.`);
      navigate(`/achats/commandes/${saved.id}`, { replace: true });
    } catch (err) {
      setError(errorText(err, "Enregistrement impossible."));
    }
  }

  const setLine = (index: number, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  /** Ajoute les produits cochés dans la fenêtre « produits en rupture ». */
  function addRestock(items: RestockItem[]) {
    setLines((ls) => [
      ...ls,
      ...items
        .filter((it) => !ls.some((l) => l.product.id === it.id))
        .map((it) => ({
          product: { id: it.id, name: it.name, reference: it.reference, unit: it.unit, allowsDecimal: it.allowsDecimal },
          quantity: String(it.suggestedQuantity ?? 1).replace(".", ","),
          unitCost: it.unitCost,
        })),
    ]);
    // Sans fournisseur choisi : on reprend le dernier fournisseur s'il est le même pour tous les produits ajoutés.
    const suppliers = new Set(items.map((it) => it.lastSupplier?.id ?? ""));
    if (!supplier && suppliers.size === 1 && items[0]?.lastSupplier) setSupplier(items[0].lastSupplier);
    toast.success(`${items.length} produit${items.length > 1 ? "s" : ""} ajouté${items.length > 1 ? "s" : ""} à la commande.`);
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <Button asChild variant="ghost" size="icon" aria-label="Retour">
          <Link to={order ? `/achats/commandes/${order.id}` : "/achats"}>
            <ArrowLeft />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold">{order ? `Modifier le brouillon ${order.number}` : "Nouvelle commande fournisseur"}</h1>
          <p className="text-sm text-muted-foreground">Le bon de commande est numéroté dès l'enregistrement. Il reste modifiable tant qu'il n'est pas passé.</p>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{error}</span>
        </Alert>
      )}

      <Card className="grid gap-4 p-5 sm:grid-cols-2">
        <Field id="supplier" label="Fournisseur">
          <SupplierPicker id="supplier" value={supplier} onChange={setSupplier} />
        </Field>
        <Field id="expected" label="Livraison prévue le (facultatif)">
          <Input id="expected" type="date" value={expectedAt} onChange={(e) => setExpectedAt(e.target.value)} />
        </Field>
        <div className="sm:col-span-2">
          <Field id="note" label="Note pour le fournisseur (facultatif)">
            <Input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex. livraison au dépôt de Madina" />
          </Field>
        </div>
      </Card>

      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Produits commandés</h2>
          {hasPermission("purchases.create") && (
            <Button type="button" variant="outline" size="sm" onClick={() => setRestockOpen(true)}>
              <PackageX />
              Voir les produits en rupture
            </Button>
          )}
        </div>
        <ProductPicker
          id="add-product"
          exclude={lines.map((l) => l.product.id)}
          onPick={(p) => setLines((ls) => [...ls, { product: { id: p.id, name: p.name, reference: p.reference, unit: p.unit, allowsDecimal: p.allowsDecimal }, quantity: "1", unitCost: p.purchasePrice }])}
        />
        {restockOpen && (
          <RestockDialog
            supplier={supplier}
            exclude={lines.map((l) => l.product.id)}
            onClose={() => setRestockOpen(false)}
            onAdd={addRestock}
          />
        )}
        {lines.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Recherchez un produit ci-dessus pour l'ajouter. Le coût proposé est le dernier prix d'achat.</p>
        ) : (
          <div className="mt-4 divide-y rounded-lg border">
            {parsed.map((l, index) => (
              <div key={l.product.id} className="grid items-center gap-3 p-3 sm:grid-cols-[1fr_120px_170px_130px_40px]">
                <div className="min-w-0">
                  <p className="truncate font-medium">{l.product.name}</p>
                  <p className="text-xs text-muted-foreground">{l.product.reference}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Input
                    aria-label={`Quantité : ${l.product.name}`}
                    inputMode="decimal"
                    className={cn("text-right", l.invalid && "border-destructive")}
                    value={l.quantity}
                    onChange={(e) => setLine(index, { quantity: e.target.value })}
                  />
                  <span className="w-8 text-xs text-muted-foreground">{l.product.unit}</span>
                </div>
                <GnfInput aria-label={`Coût unitaire : ${l.product.name}`} value={l.unitCost} onChange={(v) => setLine(index, { unitCost: v })} />
                <p className="text-right font-medium whitespace-nowrap">{formatGnf(l.amount)}</p>
                <Button type="button" variant="ghost" size="icon" aria-label={`Retirer ${l.product.name}`} onClick={() => setLines((ls) => ls.filter((_, i) => i !== index))}>
                  <Trash2 />
                </Button>
              </div>
            ))}
            <div className="flex justify-between p-3 text-base font-bold">
              <span>Total de la commande</span>
              <span>{formatGnf(total)}</span>
            </div>
          </div>
        )}
      </Card>

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" asChild disabled={pending}>
          <Link to={order ? `/achats/commandes/${order.id}` : "/achats"}>Annuler</Link>
        </Button>
        <Button variant={hasPermission("purchases.validate") ? "outline" : "default"} onClick={() => save(false)} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />}
          Enregistrer le brouillon
        </Button>
        {hasPermission("purchases.validate") && (
          <Button onClick={() => save(true)} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <Send />}
            Enregistrer et passer la commande
          </Button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fenêtre « Produits en rupture » : cocher des produits à réapprovisionner
// ---------------------------------------------------------------------------

function RestockDialog({
  supplier,
  exclude,
  onClose,
  onAdd,
}: {
  supplier: { id: string; name: string } | null;
  exclude: string[];
  onClose: () => void;
  onAdd: (items: RestockItem[]) => void;
}) {
  const [etat, setEtat] = useState<RestockState>("tous");
  const [onlySupplier, setOnlySupplier] = useState(!!supplier);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const restock = useRestockSuggestions(etat, onlySupplier && supplier ? supplier.id : null);

  const items = restock.data?.items ?? [];
  const available = items.filter((it) => !exclude.includes(it.id));
  const chosen = available.filter((it) => selected.has(it.id));
  const allChecked = available.length > 0 && chosen.length === available.length;

  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-4xl grid-rows-[auto_auto_auto_1fr_auto] overflow-hidden">
        <DialogTitle>Produits en rupture ou en stock faible</DialogTitle>
        <DialogDescription>
          Cochez les produits à commander. La quantité proposée ramène le stock au seuil d'alerte ; le coût est le dernier prix d'achat.
        </DialogDescription>

        <div className="flex flex-wrap items-center gap-3">
          <NativeSelect value={etat} onChange={(e) => setEtat(e.target.value as RestockState)} aria-label="État du stock">
            <option value="tous">Rupture et stock faible</option>
            <option value="rupture">En rupture seulement</option>
            <option value="faible">Stock faible seulement</option>
          </NativeSelect>
          {supplier && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={onlySupplier} onCheckedChange={(c) => setOnlySupplier(c === true)} />
              Seulement les produits achetés en dernier chez {supplier.name}
            </label>
          )}
        </div>

        <div className="min-h-0 overflow-auto rounded-lg border">
          {restock.isError ? (
            <div className="p-4">
              <LoadError error={restock.error} fallback="Impossible de charger les produits en rupture." />
            </div>
          ) : !restock.data ? (
            <Loading />
          ) : items.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">Aucun produit en rupture ou sous son seuil d'alerte.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label="Tout cocher"
                      checked={allChecked ? true : chosen.length > 0 ? "indeterminate" : false}
                      onCheckedChange={(c) => setSelected(c === true ? new Set(available.map((it) => it.id)) : new Set())}
                    />
                  </TableHead>
                  <TableHead>Produit</TableHead>
                  <TableHead>État</TableHead>
                  <TableHead className="text-right">Stock / seuil</TableHead>
                  <TableHead className="text-right">À commander</TableHead>
                  <TableHead className="text-right">Coût</TableHead>
                  <TableHead>Dernier fournisseur</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((it) => {
                  const already = exclude.includes(it.id);
                  return (
                    <TableRow key={it.id} className={already ? "opacity-50" : "cursor-pointer"} onClick={() => !already && toggle(it.id, !selected.has(it.id))}>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          aria-label={`Choisir ${it.name}`}
                          disabled={already}
                          checked={already || selected.has(it.id)}
                          onCheckedChange={(c) => toggle(it.id, c === true)}
                        />
                      </TableCell>
                      <TableCell>
                        <p className="font-medium">{it.name}</p>
                        <p className="text-xs text-muted-foreground">{already ? "Déjà dans la commande" : it.reference}</p>
                      </TableCell>
                      <TableCell>{it.state === "out" ? <Badge variant="destructive">Rupture</Badge> : <Badge variant="warning">Faible</Badge>}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {qty(it.stock)} / {qty(it.threshold)} <span className="text-xs text-muted-foreground">{it.unit}</span>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">{it.suggestedQuantity !== null ? qty(it.suggestedQuantity) : "—"}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">{it.unitCost !== null ? formatGnf(it.unitCost) : "—"}</TableCell>
                      <TableCell className="text-muted-foreground">{it.lastSupplier?.name ?? "—"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {restock.data?.truncated && "Liste limitée aux 500 premiers produits. "}
            Sans seuil d'alerte, la quantité ajoutée est 1 : corrigez-la dans la commande.
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Fermer
            </Button>
            <Button
              type="button"
              disabled={chosen.length === 0}
              onClick={() => {
                onAdd(chosen);
                onClose();
              }}
            >
              <Plus />
              {chosen.length > 1 ? `Ajouter ${chosen.length} produits` : "Ajouter le produit"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Détail
// ---------------------------------------------------------------------------

export function OrderDetailPage() {
  const { id = "" } = useParams();
  const order = usePurchaseOrder(id);
  const { place, cancel, close } = usePurchaseOrderActions();
  const [dialog, setDialog] = useState<"cancel" | "close" | null>(null);

  if (order.isError) return <LoadError error={order.error} fallback="Impossible de charger la commande." />;
  if (!order.data) return <Loading />;
  const o = order.data;

  async function placeOrder() {
    try {
      await place.mutateAsync(o.id);
      toast.success(`Commande ${o.number} passée.`);
    } catch (err) {
      toast.error(errorText(err, "Opération impossible."));
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon" aria-label="Retour aux commandes">
            <Link to="/achats">
              <ArrowLeft />
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">Commande {o.number}</h1>
              <OrderStatusBadge status={o.status} />
            </div>
            <p className="text-sm text-muted-foreground">
              <Link to={`/fournisseurs/${o.supplier.id}`} className="hover:underline">
                {o.supplier.name}
              </Link>{" "}
              · créée le {formatDateTime(o.createdAt)} par {o.createdBy}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {o.canReceive && (
            <Button asChild>
              <Link to={`/achats/receptions/nouvelle?commande=${o.id}`}>
                <PackageCheck />
                Réceptionner
              </Link>
            </Button>
          )}
          {o.canOrder && (
            <Button onClick={placeOrder} disabled={place.isPending}>
              {place.isPending ? <Loader2 className="animate-spin" /> : <Send />}
              Passer la commande
            </Button>
          )}
          {o.canEdit && (
            <Button variant="outline" asChild>
              <Link to={`/achats/commandes/${o.id}/modifier`}>
                <Pencil />
                Modifier
              </Link>
            </Button>
          )}
          {o.canClose && (
            <Button variant="outline" onClick={() => setDialog("close")}>
              <CheckCheck />
              Clôturer le reliquat
            </Button>
          )}
          {o.canCancel && (
            <Button variant="outline" className="text-destructive" onClick={() => setDialog("cancel")}>
              <Ban />
              Annuler
            </Button>
          )}
          <Button variant="outline" onClick={() => printPurchase("commande", o.id)}>
            <Printer />
            Bon de commande
          </Button>
        </div>
      </div>

      {o.cancellation && (
        <Alert variant="destructive">
          <Ban />
          <span>
            Commande annulée le {formatDateTime(o.cancellation.at)} par {o.cancellation.by} : {o.cancellation.reason}.
          </span>
        </Alert>
      )}
      {o.closure && (
        <Alert>
          <CheckCheck />
          <span>
            Reliquat clôturé le {formatDateTime(o.closure.at)} par {o.closure.by} : {o.closure.reason}. Les quantités non livrées ne sont plus attendues.
          </span>
        </Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <Card className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Produit</TableHead>
                <TableHead className="text-right">Commandé</TableHead>
                <TableHead className="text-right">Reçu</TableHead>
                <TableHead className="text-right">Coût unitaire</TableHead>
                <TableHead className="text-right">Montant</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {o.items.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>
                    <span className="font-medium">{i.product.name}</span>
                    <span className="block text-xs text-muted-foreground">{i.product.reference}</span>
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {qty(i.quantity)} {i.product.unit}
                  </TableCell>
                  <TableCell className={cn("text-right whitespace-nowrap", i.remainingQuantity > 0 && o.status !== "DRAFT" && "text-amber-700")}>
                    {qty(i.receivedQuantity)}
                    {i.remainingQuantity > 0 && o.status !== "DRAFT" && o.status !== "CANCELLED" && <span className="block text-xs">reste {qty(i.remainingQuantity)}</span>}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">{formatGnf(i.unitCost)}</TableCell>
                  <TableCell className="text-right font-medium whitespace-nowrap">{formatGnf(i.lineTotal)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>

        <div className="space-y-4">
          <Card className="space-y-1.5 p-5 text-sm">
            <Line label="Total commandé" value={formatGnf(o.total)} bold />
            <Line label="Livraison prévue" value={dateOnly(o.expectedAt)} muted />
            {o.orderedAt && <Line label="Commandée le" value={`${dateOnly(o.orderedAt)} (${o.orderedBy})`} muted />}
            {o.note && <p className="pt-2 text-muted-foreground">Note : {o.note}</p>}
          </Card>
          <Card className="p-5 text-sm">
            <h2 className="mb-3 font-semibold">Réceptions</h2>
            {o.receipts.length === 0 ? (
              <p className="text-muted-foreground">{o.status === "DRAFT" ? "Passez la commande avant de la réceptionner." : "Aucune livraison reçue pour l'instant."}</p>
            ) : (
              <ul className="space-y-2">
                {o.receipts.map((r) => (
                  <li key={r.id} className="flex justify-between gap-3">
                    <Link to={`/achats/receptions/${r.id}`} className="font-medium text-primary hover:underline">
                      {r.number}
                      <span className="block text-xs font-normal text-muted-foreground">{dateOnly(r.receivedAt)}</span>
                    </Link>
                    <span className="font-medium whitespace-nowrap">{formatGnf(r.total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {dialog === "cancel" && (
        <ReasonDialog
          title={`Annuler la commande ${o.number} ?`}
          description={<p>La commande reste dans l'historique, marquée « Annulée ». Prévenez le fournisseur si elle lui a déjà été envoyée.</p>}
          confirmLabel="Annuler la commande"
          destructive
          placeholder="Ex. commande passée en double"
          onConfirm={async (reason) => {
            await cancel.mutateAsync({ id: o.id, reason });
            toast.success(`Commande ${o.number} annulée.`);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "close" && (
        <ReasonDialog
          title={`Clôturer le reliquat de ${o.number} ?`}
          description={<p>Le fournisseur ne livrera pas le reste : la commande passe à « Reçue » et les quantités manquantes ne sont plus attendues.</p>}
          confirmLabel="Clôturer"
          placeholder="Ex. rupture chez le fournisseur"
          onConfirm={async (reason) => {
            await close.mutateAsync({ id: o.id, reason });
            toast.success(`Commande ${o.number} clôturée.`);
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
