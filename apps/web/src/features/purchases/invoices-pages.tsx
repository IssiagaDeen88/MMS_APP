import { formatGnf } from "@micka/shared";
import { AlertCircle, ArrowLeft, Ban, CheckCircle2, FileText, Landmark, Loader2, Plus, Wallet } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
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
import {
  useGoodsReceipts,
  usePaymentMethodLookup,
  useSupplierInvoice,
  useSupplierInvoiceActions,
  useSupplierInvoices,
  useSupplierPaymentActions,
  useSupplierPayments,
  type SupplierPayment,
} from "./api";
import { dateOnly, Empty, errorText, InvoiceStatusBadge, Line, ListToolbar, LoadError, Loading, ReasonDialog, Summary, SupplierPicker, today, useListFilters } from "./purchase-bits";

// ---------------------------------------------------------------------------
// Factures : liste
// ---------------------------------------------------------------------------

export function InvoicesListPage() {
  const { hasPermission } = useAuth();
  const filters = useListFilters();
  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState(false);
  const state = filters.get("etat");
  const query = {
    q: filters.get("q"),
    from: filters.get("du"),
    to: filters.get("au"),
    supplierId: filters.get("fournisseur"),
    status: state === "echues" ? "" : state,
    overdue: state === "echues" ? "true" : "",
    page: filters.page,
  };
  const invoices = useSupplierInvoices(query);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">Factures reçues des fournisseurs : elles créent la dette. Les règlements la soldent.</p>
        <div className="flex flex-wrap gap-2">
          {hasPermission("purchases.pay") && (
            <Button variant="outline" onClick={() => setPaying(true)}>
              <Wallet />
              Régler un fournisseur
            </Button>
          )}
          {hasPermission("purchases.validate") && (
            <Button onClick={() => setCreating(true)}>
              <Plus />
              Enregistrer une facture
            </Button>
          )}
        </div>
      </div>
      <ListToolbar
        placeholder="N° de facture, de réception ou fournisseur…"
        filters={filters}
        query={query}
        canExport={hasPermission("purchases.export")}
        exportPath="/supplier-invoices/export"
        exportName="factures-fournisseurs.csv"
        extra={
          <NativeSelect value={state} onChange={(e) => filters.set("etat", e.target.value)} aria-label="État">
            <option value="">Tous les états</option>
            <option value="UNPAID">Non payées</option>
            <option value="PARTIAL">Payées en partie</option>
            <option value="echues">Échues (non soldées)</option>
            <option value="PAID">Payées</option>
            <option value="CANCELLED">Annulées</option>
          </NativeSelect>
        }
      />

      {invoices.data && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Summary label="Reste à payer" value={formatGnf(invoices.data.summary.due)} tone={invoices.data.summary.due > 0} />
          <Summary label="Factures non soldées" value={String(invoices.data.summary.openCount)} />
        </div>
      )}

      {invoices.isError ? (
        <LoadError error={invoices.error} fallback="Impossible de charger les factures." />
      ) : !invoices.data ? (
        <Loading />
      ) : invoices.data.items.length === 0 ? (
        <Empty icon={<FileText />} title="Aucune facture" text="Enregistrez la facture d'un fournisseur depuis la réception concernée, ou directement ici." />
      ) : (
        <>
          <Card className="hidden overflow-hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Facture</TableHead>
                  <TableHead>Fournisseur</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Échéance</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                  <TableHead className="text-right">Reste dû</TableHead>
                  <TableHead>État</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.data.items.map((inv) => (
                  <TableRow key={inv.id} className={inv.status === "CANCELLED" ? "opacity-60" : undefined}>
                    <TableCell>
                      <Link to={`/achats/factures/${inv.id}`} className="font-medium text-primary hover:underline">
                        {inv.number}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{[inv.reference && `n° fournisseur ${inv.reference}`, inv.goodsReceipt?.number].filter(Boolean).join(" · ")}</span>
                    </TableCell>
                    <TableCell>{inv.supplier.name}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{dateOnly(inv.invoiceDate)}</TableCell>
                    <TableCell className={cn("whitespace-nowrap", inv.overdue ? "font-medium text-destructive" : "text-muted-foreground")}>{dateOnly(inv.dueDate)}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">{formatGnf(inv.amount)}</TableCell>
                    <TableCell className={cn("text-right font-medium whitespace-nowrap", inv.due > 0 && "text-destructive")}>{formatGnf(inv.due)}</TableCell>
                    <TableCell>
                      <InvoiceStatusBadge status={inv.status} overdue={inv.overdue} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <div className="md:hidden">
            {invoices.data.items.map((inv) => (
              <Link key={inv.id} to={`/achats/factures/${inv.id}`}>
                <Card className={cn("mb-3 flex items-center justify-between gap-3 p-3", inv.status === "CANCELLED" && "opacity-60")}>
                  <div className="min-w-0">
                    <p className="font-medium">{inv.number}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {dateOnly(inv.invoiceDate)} · {inv.supplier.name}
                    </p>
                    <div className="mt-1">
                      <InvoiceStatusBadge status={inv.status} overdue={inv.overdue} />
                    </div>
                  </div>
                  <p className="text-right font-semibold whitespace-nowrap">
                    {formatGnf(inv.amount)}
                    {inv.due > 0 && <span className="block text-xs font-normal text-destructive">reste {formatGnf(inv.due)}</span>}
                  </p>
                </Card>
              </Link>
            ))}
          </div>
          <Pagination page={invoices.data.page} pageCount={invoices.data.pageCount} total={invoices.data.total} onPageChange={(p) => filters.set("page", String(p))} noun="facture" />
        </>
      )}

      {creating && <InvoiceDialog onClose={() => setCreating(false)} />}
      {paying && <SupplierPaymentDialog onClose={() => setPaying(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Factures : détail
// ---------------------------------------------------------------------------

export function InvoiceDetailPage() {
  const { id = "" } = useParams();
  const invoice = useSupplierInvoice(id);
  const { cancel } = useSupplierInvoiceActions();
  const [dialog, setDialog] = useState<"pay" | "cancel" | null>(null);
  if (invoice.isError) return <LoadError error={invoice.error} fallback="Impossible de charger la facture." />;
  if (!invoice.data) return <Loading />;
  const inv = invoice.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon" aria-label="Retour aux factures">
            <Link to="/achats/factures">
              <ArrowLeft />
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">Facture {inv.number}</h1>
              <InvoiceStatusBadge status={inv.status} overdue={inv.overdue} />
            </div>
            <p className="text-sm text-muted-foreground">
              <Link to={`/fournisseurs/${inv.supplier.id}`} className="hover:underline">
                {inv.supplier.name}
              </Link>{" "}
              {inv.reference && ` · n° fournisseur ${inv.reference}`} · du {dateOnly(inv.invoiceDate)} · saisie par {inv.createdBy}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {inv.canPay && (
            <Button onClick={() => setDialog("pay")}>
              <Wallet />
              Régler
            </Button>
          )}
          {inv.canCancel && (
            <Button variant="outline" className="text-destructive" onClick={() => setDialog("cancel")}>
              <Ban />
              Annuler la facture
            </Button>
          )}
        </div>
      </div>

      {inv.cancellation && (
        <Alert variant="destructive">
          <Ban />
          <span>
            Facture annulée le {formatDateTime(inv.cancellation.at)} par {inv.cancellation.by} : {inv.cancellation.reason}. La dette a été régularisée.
          </span>
        </Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        <Card className="space-y-1.5 p-5 text-sm">
          <Line label="Montant de la facture" value={formatGnf(inv.amount)} />
          {inv.returnedAmount > 0 && <Line label="Retours imputés" value={`−${formatGnf(inv.returnedAmount)}`} />}
          <Line label="Déjà payé" value={formatGnf(inv.paidAmount)} />
          <Line label="Reste dû" value={formatGnf(inv.due)} bold />
          <Line label="Échéance" value={dateOnly(inv.dueDate)} muted />
          {inv.goodsReceipt && (
            <Line
              label="Réception"
              value={
                <Link to={`/achats/receptions/${inv.goodsReceipt.id}`} className="text-primary hover:underline">
                  {inv.goodsReceipt.number} ({formatGnf(inv.goodsReceipt.netTotal)})
                </Link>
              }
              muted
            />
          )}
          {inv.note && <p className="pt-2 text-muted-foreground">Note : {inv.note}</p>}
        </Card>
        <Card className="p-5 text-sm">
          <h2 className="mb-3 font-semibold">Règlements</h2>
          {inv.payments.length === 0 ? (
            <p className="text-muted-foreground">Aucun règlement pour l'instant.</p>
          ) : (
            <ul className="space-y-2.5">
              {inv.payments.map((p) => (
                <li key={p.id} className={cn("flex justify-between gap-3", p.cancelled && "text-muted-foreground line-through")}>
                  <span>
                    {p.method}
                    <span className="block text-xs text-muted-foreground">
                      {dateOnly(p.paidAt)} · {p.by}
                      {p.reference && ` · réf. ${p.reference}`}
                    </span>
                  </span>
                  <span className="font-medium whitespace-nowrap">{formatGnf(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs text-muted-foreground">
            {inv.supplier.name} : dette totale {formatGnf(Math.max(0, inv.supplier.balance))}.{" "}
            <Link to={`/achats/reglements?fournisseur=${inv.supplier.id}`} className="text-primary hover:underline">
              Voir ses règlements
            </Link>
          </p>
        </Card>
      </div>

      {dialog === "pay" && <SupplierPaymentDialog preset={{ supplier: inv.supplier, invoice: { id: inv.id, number: inv.number, due: inv.due } }} onClose={() => setDialog(null)} />}
      {dialog === "cancel" && (
        <ReasonDialog
          title={`Annuler la facture ${inv.number} ?`}
          description={<p>Pour corriger une erreur de saisie : la dette envers {inv.supplier.name} baisse de {formatGnf(inv.amount)}. La facture reste visible, marquée « Annulée ».</p>}
          confirmLabel="Annuler la facture"
          destructive
          placeholder="Ex. facture saisie en double"
          onConfirm={async (reason) => {
            await cancel.mutateAsync({ id: inv.id, reason });
            toast.success(`Facture ${inv.number} annulée.`);
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Enregistrer une facture fournisseur
// ---------------------------------------------------------------------------

export function InvoiceDialog({
  preset,
  onClose,
}: {
  preset?: { supplier: { id: string; name: string }; receipt?: { id: string; number: string; netTotal: number } };
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const { create } = useSupplierInvoiceActions();
  const [supplier, setSupplier] = useState<{ id: string; name: string } | null>(preset?.supplier ?? null);
  const [receiptId, setReceiptId] = useState(preset?.receipt?.id ?? "");
  const [reference, setReference] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(today());
  const [dueDate, setDueDate] = useState("");
  const [amount, setAmount] = useState<number | null>(preset?.receipt?.netTotal ?? null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const receipts = useGoodsReceipts({ supplierId: supplier?.id, uninvoiced: "true", pageSize: 100 }, !!supplier && !preset?.receipt);
  const options = supplier && !preset?.receipt ? (receipts.data?.items ?? []) : [];
  const chosen = options.find((r) => r.id === receiptId);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!supplier) return setError("Choisissez le fournisseur.");
    if (amount === null || amount <= 0) return setError("Indiquez le montant de la facture.");
    if (dueDate && dueDate < invoiceDate) return setError("L'échéance ne peut pas précéder la date de la facture.");
    try {
      const inv = await create.mutateAsync({
        supplierId: supplier.id,
        goodsReceiptId: receiptId || null,
        reference: reference.trim() || null,
        invoiceDate,
        dueDate: dueDate || null,
        amount,
        note: note.trim() || null,
      });
      toast.success(`Facture ${inv.number} enregistrée : dette de ${supplier.name} mise à jour.`);
      onClose();
      navigate(`/achats/factures/${inv.id}`);
    } catch (err) {
      setError(errorText(err, "Enregistrement impossible."));
    }
  }

  const expected = preset?.receipt?.netTotal ?? chosen?.netTotal;
  return (
    <Dialog open onOpenChange={(o) => !o && !create.isPending && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto">
        <DialogTitle>Enregistrer une facture fournisseur</DialogTitle>
        <DialogDescription>
          Le numéro de la facture est attribué automatiquement. Le montant facturé s'ajoute à la dette envers le fournisseur.
          {preset?.receipt && " Tout est pré-rempli d'après la réception : vérifiez le montant, puis enregistrez."}
        </DialogDescription>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{error}</span>
            </Alert>
          )}
          <Field id="inv-supplier" label="Fournisseur">
            {preset ? (
              <Input id="inv-supplier" value={preset.supplier.name} disabled />
            ) : (
              <SupplierPicker
                id="inv-supplier"
                value={supplier}
                onChange={(s) => {
                  setSupplier(s);
                  setReceiptId("");
                }}
              />
            )}
          </Field>
          {preset?.receipt ? (
            <Field id="inv-receipt" label="Réception facturée">
              <Input id="inv-receipt" value={`${preset.receipt.number} (${formatGnf(preset.receipt.netTotal)})`} disabled />
            </Field>
          ) : (
            supplier && (
              <Field id="inv-receipt" label="Réception facturée (facultatif)" hint={options.length === 0 ? "Aucune réception non facturée pour ce fournisseur." : undefined}>
                <NativeSelect
                  id="inv-receipt"
                  value={receiptId}
                  onChange={(e) => {
                    setReceiptId(e.target.value);
                    const r = options.find((x) => x.id === e.target.value);
                    if (r) setAmount(r.netTotal);
                  }}
                >
                  <option value="">Sans réception (frais, ancienne livraison…)</option>
                  {options.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.number} · {dateOnly(r.receivedAt)} · {formatGnf(r.netTotal)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="inv-ref" label="N° chez le fournisseur (facultatif)" hint="Celui écrit sur sa facture papier, pour la retrouver.">
              <Input id="inv-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Ex. F-2026-118" maxLength={100} />
            </Field>
            <Field id="inv-amount" label="Montant facturé" hint={expected !== undefined && amount !== null && amount !== expected ? `La réception vaut ${formatGnf(expected)}.` : undefined}>
              <GnfInput id="inv-amount" value={amount} onChange={setAmount} />
            </Field>
            <Field id="inv-date" label="Date de la facture">
              <Input id="inv-date" type="date" max={today()} value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
            </Field>
            <Field id="inv-due" label="Échéance (facultatif)">
              <Input id="inv-due" type="date" min={invoiceDate} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
          </div>
          <Field id="inv-note" label="Note (facultatif)">
            <Input id="inv-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={create.isPending}>
              Annuler
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? <Loader2 className="animate-spin" /> : <FileText />}
              Enregistrer la facture
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Règlement d'un fournisseur
// ---------------------------------------------------------------------------

export function SupplierPaymentDialog({
  preset,
  onClose,
}: {
  preset?: { supplier: { id: string; name: string; balance?: number }; invoice?: { id: string; number: string; due: number } };
  onClose: () => void;
}) {
  const { pay } = useSupplierPaymentActions();
  const methods = usePaymentMethodLookup();
  const [supplier, setSupplier] = useState<{ id: string; name: string; balance?: number } | null>(preset?.supplier ?? null);
  const [invoiceId, setInvoiceId] = useState(preset?.invoice?.id ?? "");
  const [amount, setAmount] = useState<number | null>(preset?.invoice?.due ?? (preset?.supplier.balance && preset.supplier.balance > 0 ? preset.supplier.balance : null));
  const [methodId, setMethodId] = useState("");
  const [reference, setReference] = useState("");
  const [paidAt, setPaidAt] = useState(today());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<SupplierPayment | null>(null);
  const open = useSupplierInvoices({ supplierId: supplier?.id, pageSize: 100 }, !!supplier && !preset?.invoice);
  const unpaid = supplier && !preset?.invoice ? (open.data?.items ?? []).filter((i) => i.due > 0).sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate)) : [];
  const method = methods.data?.find((m) => m.id === (methodId || methods.data?.[0]?.id));
  const balance = supplier?.balance;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!supplier) return setError("Choisissez le fournisseur.");
    if (amount === null || amount <= 0) return setError("Saisissez le montant réglé.");
    if (balance !== undefined && amount > balance) return setError(`Nous devons ${formatGnf(Math.max(0, balance))} à ${supplier.name} : le règlement ne peut pas dépasser ce montant.`);
    if (!method) return setError("Choisissez le mode de paiement.");
    if (method.requiresReference && !reference.trim()) return setError(`Indiquez la référence de la transaction ${method.name}.`);
    try {
      setDone(
        await pay.mutateAsync({
          supplierId: supplier.id,
          supplierInvoiceId: invoiceId || null,
          amount,
          paymentMethodId: method.id,
          reference: reference.trim() || null,
          paidAt,
          note: note.trim() || null,
        }),
      );
    } catch (err) {
      setError(errorText(err, "Règlement impossible."));
    }
  }

  if (done) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent>
          <div className="flex flex-col items-center gap-2 pt-2 text-center">
            <CheckCircle2 className="size-12 text-success" />
            <DialogTitle className="text-xl">Règlement enregistré</DialogTitle>
            <DialogDescription>
              {formatGnf(done.amount)} réglés à {done.supplier.name} ({done.method}) · dette restante {formatGnf(Math.max(0, done.supplier.balance))}
            </DialogDescription>
          </div>
          {done.cashSession && (
            <p className="flex items-center gap-2 rounded-lg bg-muted/50 px-3 py-2 text-sm">
              <Landmark className="size-4 text-muted-foreground" />
              Sorti de la caisse « {done.cashSession.cashRegister} » (session ouverte).
            </p>
          )}
          <ul className="space-y-1 text-sm">
            {done.allocations.map((a, i) => (
              <li key={i} className="flex justify-between">
                <span className="text-muted-foreground">{a.number ? `Facture ${a.number}` : "Solde de départ"}</span>
                <span>{formatGnf(a.amount)}</span>
              </li>
            ))}
          </ul>
          <Button onClick={onClose}>Terminé</Button>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pay.isPending && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto">
        <DialogTitle>Régler un fournisseur</DialogTitle>
        <DialogDescription>
          {supplier && balance !== undefined ? (
            <>
              Nous devons <strong className="text-foreground">{formatGnf(Math.max(0, balance))}</strong> à {supplier.name}.{" "}
            </>
          ) : null}
          Sans facture choisie, le règlement solde d'abord les factures les plus anciennes. Si votre caisse est ouverte, l'argent en sort.
        </DialogDescription>
        {methods.isError ? (
          <LoadError error={methods.error} fallback="Impossible de charger les modes de paiement." />
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            {error && (
              <Alert variant="destructive">
                <AlertCircle />
                <span>{error}</span>
              </Alert>
            )}
            <Field id="pay-supplier" label="Fournisseur">
              {preset ? (
                <Input id="pay-supplier" value={preset.supplier.name} disabled />
              ) : (
                <SupplierPicker
                  id="pay-supplier"
                  value={supplier}
                  onChange={(s) => {
                    setSupplier(s);
                    setInvoiceId("");
                    setAmount(s && s.balance > 0 ? s.balance : null);
                  }}
                />
              )}
            </Field>
            {preset?.invoice ? (
              <Field id="pay-invoice" label="Facture réglée">
                <Input id="pay-invoice" value={`${preset.invoice.number} (reste ${formatGnf(preset.invoice.due)})`} disabled />
              </Field>
            ) : (
              supplier &&
              unpaid.length > 0 && (
                <Field id="pay-invoice" label="Facture réglée (facultatif)">
                  <NativeSelect
                    id="pay-invoice"
                    value={invoiceId}
                    onChange={(e) => {
                      setInvoiceId(e.target.value);
                      const inv = unpaid.find((i) => i.id === e.target.value);
                      setAmount(inv ? inv.due : balance && balance > 0 ? balance : null);
                    }}
                  >
                    <option value="">Les plus anciennes d'abord</option>
                    {unpaid.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.number}
                        {i.reference ? ` (${i.reference})` : ""} · {dateOnly(i.invoiceDate)} · reste {formatGnf(i.due)}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              )
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="pay-amount" label="Montant réglé">
                <GnfInput id="pay-amount" value={amount} onChange={setAmount} />
              </Field>
              <Field id="pay-method" label="Mode de paiement">
                <NativeSelect id="pay-method" value={method?.id ?? ""} onChange={(e) => setMethodId(e.target.value)} disabled={!methods.data}>
                  {(methods.data ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              {method?.requiresReference && (
                <Field id="pay-ref" label={`Référence ${method.name}`}>
                  <Input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
                </Field>
              )}
              <Field id="pay-date" label="Date du règlement">
                <Input id="pay-date" type="date" max={today()} value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
              </Field>
            </div>
            <Field id="pay-note" label="Note (facultatif)">
              <Input id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={pay.isPending}>
                Annuler
              </Button>
              <Button type="submit" disabled={pay.isPending || !methods.data}>
                {pay.isPending ? <Loader2 className="animate-spin" /> : <Wallet />}
                Enregistrer le règlement
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Règlements : historique
// ---------------------------------------------------------------------------

export function PaymentsListPage() {
  const { hasPermission } = useAuth();
  const filters = useListFilters();
  const [paying, setPaying] = useState(false);
  const [cancelling, setCancelling] = useState<{ id: string; label: string } | null>(null);
  const { cancel } = useSupplierPaymentActions();
  const query = { q: filters.get("q"), from: filters.get("du"), to: filters.get("au"), supplierId: filters.get("fournisseur"), page: filters.page };
  const payments = useSupplierPayments(query);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">Chaque règlement est déduit du solde de son mode de paiement.</p>
        {hasPermission("purchases.pay") && (
          <Button onClick={() => setPaying(true)}>
            <Wallet />
            Régler un fournisseur
          </Button>
        )}
      </div>
      <ListToolbar placeholder="Fournisseur, n° de facture ou référence…" filters={filters} />
      {payments.data && <Summary label="Total réglé" value={formatGnf(payments.data.summary.total)} hint="hors règlements annulés" />}

      {payments.isError ? (
        <LoadError error={payments.error} fallback="Impossible de charger les règlements." />
      ) : !payments.data ? (
        <Loading />
      ) : payments.data.items.length === 0 ? (
        <Empty icon={<Wallet />} title="Aucun règlement" text="Les règlements aux fournisseurs (espèces, Orange Money, virement…) apparaîtront ici." />
      ) : (
        <>
          <Card className="divide-y">
            {payments.data.items.map((p) => (
              <div key={p.id} className={cn("flex flex-wrap items-start justify-between gap-3 p-4 text-sm", p.cancelled && "opacity-60")}>
                <div className="min-w-0">
                  <p className={cn("font-medium", p.cancelled && "line-through")}>
                    {p.supplier.name} · {p.method}
                    {p.inCashSession && (
                      <Badge variant="outline" className="ml-2">
                        Caisse
                      </Badge>
                    )}
                    {p.cancelled && (
                      <Badge variant="muted" className="ml-2">
                        Annulé
                      </Badge>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {dateOnly(p.paidAt)} · {p.createdBy}
                    {p.reference && ` · réf. ${p.reference}`}
                    {p.invoices.length > 0 ? ` · factures ${p.invoices.join(", ")}` : " · solde de départ"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold whitespace-nowrap">{formatGnf(p.amount)}</span>
                  {!p.cancelled && hasPermission("purchases.pay") && (
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setCancelling({ id: p.id, label: `${formatGnf(p.amount)} à ${p.supplier.name}` })}>
                      Annuler
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </Card>
          <Pagination page={payments.data.page} pageCount={payments.data.pageCount} total={payments.data.total} onPageChange={(p) => filters.set("page", String(p))} noun="règlement" />
        </>
      )}

      {paying && <SupplierPaymentDialog onClose={() => setPaying(false)} />}
      {cancelling && (
        <ReasonDialog
          title="Annuler ce règlement ?"
          description={<p>Règlement de {cancelling.label} : la dette et les factures concernées sont rétablies. Un règlement fait depuis une caisse déjà clôturée ne peut plus être annulé.</p>}
          confirmLabel="Annuler le règlement"
          destructive
          placeholder="Ex. virement rejeté par la banque"
          onConfirm={async (reason) => {
            await cancel.mutateAsync({ id: cancelling.id, reason });
            toast.success("Règlement annulé.");
          }}
          onClose={() => setCancelling(null)}
        />
      )}
    </div>
  );
}
