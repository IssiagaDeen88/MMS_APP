import { formatGnf } from "@micka/shared";
import { AlertCircle, ArrowLeft, FileText, Loader2, PackageCheck, PackageOpen, Plus, Printer, Trash2, Undo2 } from "lucide-react";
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
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-context";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useGoodsReceipt, useGoodsReceiptActions, useGoodsReceipts, usePurchaseOrder, useSupplierReturns, type GoodsReceipt, type LineProduct, type PurchaseOrder } from "./api";
import { InvoiceDialog } from "./invoices-pages";
import {
  dateOnly,
  Empty,
  errorText,
  InvoiceStatusBadge,
  Line,
  ListToolbar,
  LoadError,
  Loading,
  printPurchase,
  ProductPicker,
  qty,
  Summary,
  SupplierPicker,
  today,
  toNumber,
  useListFilters,
} from "./purchase-bits";

// ---------------------------------------------------------------------------
// Liste des réceptions
// ---------------------------------------------------------------------------

export function ReceiptsListPage() {
  const { hasPermission } = useAuth();
  const filters = useListFilters();
  const query = {
    q: filters.get("q"),
    from: filters.get("du"),
    to: filters.get("au"),
    supplierId: filters.get("fournisseur"),
    uninvoiced: filters.get("facture") === "non" ? "true" : "",
    page: filters.page,
  };
  const receipts = useGoodsReceipts(query);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">Chaque réception ajoute la marchandise au stock et met à jour le coût moyen (CUMP).</p>
        {hasPermission("purchases.receive") && (
          <Button asChild variant="outline">
            <Link to="/achats/receptions/nouvelle">
              <Plus />
              Achat direct (sans commande)
            </Link>
          </Button>
        )}
      </div>
      <ListToolbar
        placeholder="N° de réception, de commande ou fournisseur…"
        filters={filters}
        query={query}
        canExport={hasPermission("purchases.export")}
        exportPath="/goods-receipts/export"
        exportName="receptions.csv"
        extra={
          <NativeSelect value={filters.get("facture")} onChange={(e) => filters.set("facture", e.target.value)} aria-label="Facturation">
            <option value="">Toutes</option>
            <option value="non">Pas encore facturées</option>
          </NativeSelect>
        }
      />

      {receipts.data && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Summary label="Valeur reçue" value={formatGnf(receipts.data.summary.total)} hint={`${receipts.data.total} réception${receipts.data.total > 1 ? "s" : ""}`} />
          <Summary label="Retourné aux fournisseurs" value={formatGnf(receipts.data.summary.returned)} />
        </div>
      )}

      {receipts.isError ? (
        <LoadError error={receipts.error} fallback="Impossible de charger les réceptions." />
      ) : !receipts.data ? (
        <Loading />
      ) : receipts.data.items.length === 0 ? (
        <Empty icon={<PackageCheck />} title="Aucune réception" text="Réceptionnez une commande depuis sa fiche, ou enregistrez un achat direct." />
      ) : (
        <>
          <Card className="hidden overflow-hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Réception</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Fournisseur</TableHead>
                  <TableHead>Commande</TableHead>
                  <TableHead className="text-right">Valeur</TableHead>
                  <TableHead>Facture</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {receipts.data.items.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Link to={`/achats/receptions/${r.id}`} className="font-medium text-primary hover:underline">
                        {r.number}
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{dateOnly(r.receivedAt)}</TableCell>
                    <TableCell>{r.supplier.name}</TableCell>
                    <TableCell className="text-muted-foreground">{r.purchaseOrder?.number ?? "Achat direct"}</TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap">
                      {formatGnf(r.netTotal)}
                      {r.returnedAmount > 0 && <span className="block text-xs font-normal text-muted-foreground">retours −{formatGnf(r.returnedAmount)}</span>}
                    </TableCell>
                    <TableCell>{r.invoiced ? <Badge variant="success">Facturée</Badge> : <Badge variant="outline">À facturer</Badge>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <div className="md:hidden">
            {receipts.data.items.map((r) => (
              <Link key={r.id} to={`/achats/receptions/${r.id}`}>
                <Card className="mb-3 flex items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="font-medium">{r.number}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {dateOnly(r.receivedAt)} · {r.supplier.name}
                    </p>
                    <div className="mt-1">{r.invoiced ? <Badge variant="success">Facturée</Badge> : <Badge variant="outline">À facturer</Badge>}</div>
                  </div>
                  <p className="font-semibold whitespace-nowrap">{formatGnf(r.netTotal)}</p>
                </Card>
              </Link>
            ))}
          </div>
          <Pagination page={receipts.data.page} pageCount={receipts.data.pageCount} total={receipts.data.total} onPageChange={(p) => filters.set("page", String(p))} noun="réception" />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Nouvelle réception : d'une commande (?commande=…) ou achat direct
// ---------------------------------------------------------------------------

interface ReceiptLine {
  key: string;
  purchaseOrderItemId: string | null;
  product: LineProduct;
  /** Reste à recevoir (commande) ; null pour un achat direct. */
  remaining: number | null;
  quantity: string;
  unitCost: number | null;
}

export function ReceiptNewPage() {
  const [params] = useSearchParams();
  const orderId = params.get("commande") ?? undefined;
  const order = usePurchaseOrder(orderId);
  if (!orderId) return <ReceiptForm />;
  if (order.isError) return <LoadError error={order.error} fallback="Impossible de charger la commande." />;
  if (!order.data) return <Loading />;
  if (!order.data.canReceive) {
    return (
      <Alert>
        <AlertCircle />
        <span>
          La commande {order.data.number} ne peut pas être réceptionnée ({order.data.statusLabel.toLowerCase()}).{" "}
          <Link to={`/achats/commandes/${order.data.id}`} className="font-medium text-primary underline">
            Voir la commande
          </Link>
        </span>
      </Alert>
    );
  }
  return <ReceiptForm order={order.data} />;
}

function ReceiptForm({ order }: { order?: PurchaseOrder }) {
  const navigate = useNavigate();
  const { create } = useGoodsReceiptActions();
  const [supplier, setSupplier] = useState<{ id: string; name: string } | null>(order?.supplier ?? null);
  const [receivedAt, setReceivedAt] = useState(today());
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<ReceiptLine[]>(
    order
      ? order.items
          .filter((i) => i.remainingQuantity > 0)
          .map((i) => ({ key: i.id, purchaseOrderItemId: i.id, product: i.product, remaining: i.remainingQuantity, quantity: String(i.remainingQuantity), unitCost: i.unitCost }))
      : [],
  );
  const [error, setError] = useState<string | null>(null);

  const parsed = lines.map((l) => {
    const q = l.quantity.trim() ? toNumber(l.quantity) : 0;
    const invalid = Number.isNaN(q) || q < 0 || (l.remaining !== null && q > l.remaining) || (!l.product.allowsDecimal && !Number.isInteger(q));
    return { ...l, q, invalid, amount: invalid || l.unitCost === null ? 0 : Math.round(q * l.unitCost) };
  });
  const chosen = parsed.filter((l) => l.q > 0);
  const total = chosen.reduce((s, l) => s + l.amount, 0);
  const setLine = (key: string, patch: Partial<ReceiptLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  async function submit() {
    setError(null);
    if (!supplier) return setError("Choisissez le fournisseur.");
    const bad = parsed.find((l) => l.invalid);
    if (bad) return setError(`Quantité invalide pour « ${bad.product.name} »${bad.remaining !== null ? ` (au plus ${qty(bad.remaining)})` : ""}.`);
    if (chosen.length === 0) return setError("Indiquez la quantité reçue d'au moins un produit.");
    if (chosen.some((l) => l.unitCost === null)) return setError("Indiquez le coût unitaire de chaque produit reçu.");
    try {
      const receipt = await create.mutateAsync({
        ...(order ? { purchaseOrderId: order.id } : { supplierId: supplier.id }),
        receivedAt,
        note: note.trim() || null,
        items: chosen.map((l) => (l.purchaseOrderItemId ? { purchaseOrderItemId: l.purchaseOrderItemId, quantity: l.q, unitCost: l.unitCost! } : { productId: l.product.id, quantity: l.q, unitCost: l.unitCost! })),
      });
      toast.success(`Réception ${receipt.number} enregistrée : le stock est à jour.`);
      navigate(`/achats/receptions/${receipt.id}`, { replace: true });
    } catch (err) {
      setError(errorText(err, "Réception impossible."));
    }
  }

  const back = order ? `/achats/commandes/${order.id}` : "/achats/receptions";
  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <Button asChild variant="ghost" size="icon" aria-label="Retour">
          <Link to={back}>
            <ArrowLeft />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold">{order ? `Réception de la commande ${order.number}` : "Achat direct (sans commande)"}</h1>
          <p className="text-sm text-muted-foreground">
            Indiquez les quantités réellement livrées. Le stock et le coût moyen sont mis à jour à l'enregistrement ; une erreur se corrige ensuite par un retour au fournisseur.
          </p>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{error}</span>
        </Alert>
      )}

      <Card className="grid gap-4 p-5 sm:grid-cols-3">
        <Field id="supplier" label="Fournisseur">
          {order ? <Input id="supplier" value={order.supplier.name} disabled /> : <SupplierPicker id="supplier" value={supplier} onChange={setSupplier} />}
        </Field>
        <Field id="received-at" label="Date de livraison">
          <Input id="received-at" type="date" max={today()} value={receivedAt} onChange={(e) => setReceivedAt(e.target.value)} />
        </Field>
        <Field id="note" label="Note (facultatif)">
          <Input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex. n° du bon de livraison" />
        </Field>
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 font-semibold">Produits reçus</h2>
        {!order && (
          <ProductPicker
            id="add-product"
            exclude={lines.map((l) => l.product.id)}
            onPick={(p) =>
              setLines((ls) => [
                ...ls,
                { key: p.id, purchaseOrderItemId: null, product: { id: p.id, name: p.name, reference: p.reference, unit: p.unit, allowsDecimal: p.allowsDecimal }, remaining: null, quantity: "1", unitCost: p.purchasePrice },
              ])
            }
          />
        )}
        {lines.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Recherchez un produit ci-dessus pour l'ajouter.</p>
        ) : (
          <div className={cn("divide-y rounded-lg border", !order && "mt-4")}>
            {parsed.map((l) => (
              <div key={l.key} className="grid items-center gap-3 p-3 sm:grid-cols-[1fr_130px_170px_130px_40px]">
                <div className="min-w-0">
                  <p className="truncate font-medium">{l.product.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {l.product.reference}
                    {l.remaining !== null && ` · reste à recevoir ${qty(l.remaining)} ${l.product.unit ?? ""}`}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Input
                    aria-label={`Quantité reçue : ${l.product.name}`}
                    inputMode="decimal"
                    placeholder="0"
                    className={cn("text-right", l.invalid && "border-destructive")}
                    value={l.quantity}
                    onChange={(e) => setLine(l.key, { quantity: e.target.value })}
                  />
                  <span className="w-8 text-xs text-muted-foreground">{l.product.unit}</span>
                </div>
                <GnfInput aria-label={`Coût unitaire réel : ${l.product.name}`} value={l.unitCost} onChange={(v) => setLine(l.key, { unitCost: v })} />
                <p className="text-right font-medium whitespace-nowrap">{formatGnf(l.amount)}</p>
                {order ? (
                  <span />
                ) : (
                  <Button type="button" variant="ghost" size="icon" aria-label={`Retirer ${l.product.name}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                    <Trash2 />
                  </Button>
                )}
              </div>
            ))}
            <div className="flex justify-between p-3 text-base font-bold">
              <span>Valeur de la réception</span>
              <span>{formatGnf(total)}</span>
            </div>
          </div>
        )}
        {order && <p className="mt-3 text-xs text-muted-foreground">Laissez 0 pour un produit non livré : il restera attendu sur la commande.</p>}
      </Card>

      <div className="flex justify-end gap-2">
        <Button variant="outline" asChild>
          <Link to={back}>Annuler</Link>
        </Button>
        <Button onClick={submit} disabled={create.isPending}>
          {create.isPending ? <Loader2 className="animate-spin" /> : <PackageCheck />}
          Valider la réception
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Détail d'une réception
// ---------------------------------------------------------------------------

export function ReceiptDetailPage() {
  const { id = "" } = useParams();
  const receipt = useGoodsReceipt(id);
  const [dialog, setDialog] = useState<"return" | "invoice" | null>(null);
  if (receipt.isError) return <LoadError error={receipt.error} fallback="Impossible de charger la réception." />;
  if (!receipt.data) return <Loading />;
  const r = receipt.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon" aria-label="Retour aux réceptions">
            <Link to="/achats/receptions">
              <ArrowLeft />
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">Réception {r.number}</h1>
              {r.invoices.length > 0 ? <Badge variant="success">Facturée</Badge> : <Badge variant="outline">À facturer</Badge>}
            </div>
            <p className="text-sm text-muted-foreground">
              <Link to={`/fournisseurs/${r.supplier.id}`} className="hover:underline">
                {r.supplier.name}
              </Link>{" "}
              · livrée le {dateOnly(r.receivedAt)} · saisie par {r.createdBy}
              {r.purchaseOrder && (
                <>
                  {" "}
                  · commande{" "}
                  <Link to={`/achats/commandes/${r.purchaseOrder.id}`} className="text-primary hover:underline">
                    {r.purchaseOrder.number}
                  </Link>
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {r.canInvoice && (
            <Button onClick={() => setDialog("invoice")}>
              <FileText />
              Enregistrer la facture
            </Button>
          )}
          {r.canReturn && (
            <Button variant="outline" onClick={() => setDialog("return")}>
              <Undo2 />
              Retour au fournisseur
            </Button>
          )}
          <Button variant="outline" onClick={() => printPurchase("reception", r.id)}>
            <Printer />
            Bon de réception
          </Button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <Card className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Produit</TableHead>
                  <TableHead className="text-right">Reçu</TableHead>
                  <TableHead className="text-right">Coût unitaire</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.items.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell>
                      <Link to={`/produits/${i.product.id}`} className="font-medium hover:underline">
                        {i.product.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{i.product.reference}</span>
                      {i.returnedQuantity > 0 && (
                        <span className="block text-xs text-amber-700">
                          {qty(i.returnedQuantity)} {i.product.unit} retourné(s)
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {qty(i.quantity)} {i.product.unit}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">{formatGnf(i.unitCost)}</TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap">{formatGnf(i.lineTotal)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          {r.returns.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-3 font-semibold">Retours au fournisseur</h2>
              <ul className="divide-y text-sm">
                {r.returns.map((ret) => (
                  <li key={ret.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
                    <div>
                      <p className="font-medium">{ret.reason}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(ret.createdAt)} · {ret.createdBy}
                      </p>
                      <p className="text-xs text-muted-foreground">{ret.items.map((it) => `${it.product} × ${qty(it.quantity)}`).join(", ")}</p>
                    </div>
                    <span className="font-semibold">−{formatGnf(ret.amount)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card className="space-y-1.5 p-5 text-sm">
            <Line label="Valeur reçue" value={formatGnf(r.total)} />
            {r.returnedAmount > 0 && <Line label="Retours" value={`−${formatGnf(r.returnedAmount)}`} />}
            <Line label="Montant net" value={formatGnf(r.netTotal)} bold />
            {r.note && <p className="pt-2 text-muted-foreground">Note : {r.note}</p>}
          </Card>
          <Card className="p-5 text-sm">
            <h2 className="mb-3 font-semibold">Facture du fournisseur</h2>
            {r.invoices.length === 0 ? (
              <p className="text-muted-foreground">
                Pas encore enregistrée. La dette envers {r.supplier.name} naît à l'enregistrement de sa facture.
              </p>
            ) : (
              <ul className="space-y-2">
                {r.invoices.map((inv) => (
                  <li key={inv.id} className="flex justify-between gap-3">
                    <Link to={`/achats/factures/${inv.id}`} className="font-medium text-primary hover:underline">
                      {inv.number}
                      {inv.reference && <span className="font-normal text-muted-foreground"> ({inv.reference})</span>}
                      <span className="block text-xs font-normal text-muted-foreground">{dateOnly(inv.invoiceDate)}</span>
                    </Link>
                    <span className="text-right">
                      <span className="block font-medium whitespace-nowrap">{formatGnf(inv.amount)}</span>
                      <InvoiceStatusBadge status={inv.status} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {dialog === "return" && <SupplierReturnDialog receipt={r} onClose={() => setDialog(null)} />}
      {dialog === "invoice" && <InvoiceDialog preset={{ supplier: r.supplier, receipt: { id: r.id, number: r.number, netTotal: r.netTotal } }} onClose={() => setDialog(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Retour au fournisseur
// ---------------------------------------------------------------------------

function SupplierReturnDialog({ receipt, onClose }: { receipt: GoodsReceipt; onClose: () => void }) {
  const { createReturn } = useGoodsReceiptActions();
  const returnable = receipt.items.filter((i) => i.returnableQuantity > 0);
  const [values, setValues] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const preview = returnable.map((i) => {
    const q = values[i.id]?.trim() ? toNumber(values[i.id]!) : 0;
    const invalid = Number.isNaN(q) || q < 0 || q > i.returnableQuantity || (!i.product.allowsDecimal && !Number.isInteger(q));
    return { item: i, q, invalid, amount: invalid ? 0 : Math.round(q * i.unitCost) };
  });
  const total = preview.reduce((s, l) => s + l.amount, 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (preview.some((l) => l.invalid)) return setError("Vérifiez les quantités (au plus ce qui peut encore être retourné).");
    const chosen = preview.filter((l) => l.q > 0);
    if (chosen.length === 0) return setError("Indiquez la quantité retournée d'au moins un produit.");
    if (reason.trim().length < 3) return setError("Indiquez le motif du retour.");
    try {
      await createReturn.mutateAsync({ id: receipt.id, reason: reason.trim(), items: chosen.map((l) => ({ goodsReceiptItemId: l.item.id, quantity: l.q })) });
      toast.success("Retour enregistré : stock et dette mis à jour.");
      onClose();
    } catch (err) {
      setError(errorText(err, "Retour impossible."));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !createReturn.isPending && onClose()}>
      <DialogContent className="max-h-[94vh] max-w-2xl grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogTitle>Retour au fournisseur · {receipt.number}</DialogTitle>
        <DialogDescription>La marchandise sort du stock et la dette envers {receipt.supplier.name} baisse d'autant, au coût de la réception.</DialogDescription>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{error}</span>
            </Alert>
          )}
          <div className="divide-y rounded-lg border">
            {preview.map((l) => (
              <div key={l.item.id} className="grid items-center gap-2 p-3 sm:grid-cols-[1fr_120px]">
                <div className="min-w-0">
                  <p className="truncate font-medium">{l.item.product.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Reçu {qty(l.item.quantity)} {l.item.product.unit} · retournable {qty(l.item.returnableQuantity)} · {formatGnf(l.item.unitCost)} l'unité
                  </p>
                </div>
                <Input
                  aria-label={`Quantité retournée : ${l.item.product.name}`}
                  inputMode="decimal"
                  placeholder="0"
                  className={cn("text-right", l.invalid && "border-destructive")}
                  value={values[l.item.id] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [l.item.id]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <Field id="return-reason" label="Motif (obligatoire)">
            <Input id="return-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. sacs abîmés à la livraison" />
          </Field>
          {total > 0 && (
            <p className="flex justify-between rounded-lg bg-muted/50 p-4 text-sm font-medium">
              <span>Montant du retour (environ)</span>
              <span>{formatGnf(total)}</span>
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={createReturn.isPending}>
              Annuler
            </Button>
            <Button type="submit" disabled={createReturn.isPending}>
              {createReturn.isPending ? <Loader2 className="animate-spin" /> : <Undo2 />}
              Enregistrer le retour
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Historique des retours
// ---------------------------------------------------------------------------

export function ReturnsListPage() {
  const filters = useListFilters();
  const query = { q: filters.get("q"), from: filters.get("du"), to: filters.get("au"), supplierId: filters.get("fournisseur"), page: filters.page };
  const returns = useSupplierReturns(query);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Marchandises renvoyées aux fournisseurs. Un retour se fait depuis la fiche de la réception concernée.</p>
      <ListToolbar placeholder="N° de réception ou fournisseur…" filters={filters} />
      {returns.data && <Summary label="Total retourné" value={formatGnf(returns.data.summary.total)} hint={`${returns.data.total} retour${returns.data.total > 1 ? "s" : ""}`} />}
      {returns.isError ? (
        <LoadError error={returns.error} fallback="Impossible de charger les retours." />
      ) : !returns.data ? (
        <Loading />
      ) : returns.data.items.length === 0 ? (
        <Empty icon={<PackageOpen />} title="Aucun retour" text="Les retours au fournisseur (produit abîmé, erreur de livraison) apparaîtront ici." />
      ) : (
        <>
          <Card className="divide-y">
            {returns.data.items.map((r) => (
              <div key={r.id} className="flex flex-wrap items-start justify-between gap-3 p-4 text-sm">
                <div>
                  <p className="font-medium">
                    {r.supplier.name} ·{" "}
                    <Link to={`/achats/receptions/${r.goodsReceipt.id}`} className="text-primary hover:underline">
                      {r.goodsReceipt.number}
                    </Link>
                  </p>
                  <p className="text-muted-foreground">{r.reason}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(r.createdAt)} · {r.createdBy} · {r.itemsCount} produit{r.itemsCount > 1 ? "s" : ""}
                  </p>
                </div>
                <span className="font-semibold whitespace-nowrap">−{formatGnf(r.amount)}</span>
              </div>
            ))}
          </Card>
          <Pagination page={returns.data.page} pageCount={returns.data.pageCount} total={returns.data.total} onPageChange={(p) => filters.set("page", String(p))} noun="retour" />
        </>
      )}
    </div>
  );
}
