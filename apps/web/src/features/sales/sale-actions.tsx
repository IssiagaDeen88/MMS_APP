import { formatGnf } from "@micka/shared";
import { AlertCircle, Ban, CheckCircle2, FileText, Loader2, LockOpen, Printer, Undo2, Wallet } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Field } from "@/components/form-section";
import { GnfInput } from "@/components/gnf-input";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { useCurrentSession, useCustomerPayment, useSaleActions, type ReceiptDoc, type Sale, type SessionMethod } from "./api";

const qty = (q: number) => q.toLocaleString("fr-FR", { maximumFractionDigits: 3 });
const toNumber = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));
const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

/** Ouvre un document dans un nouvel onglet, prêt à imprimer. */
export function printDocument(kind: "vente" | "avoir" | "recu" | "devis", id: string, format: "ticket" | "a4") {
  window.open(`/impression/${kind}/${id}?format=${format}`, "_blank", "noopener");
}

/** Modes de paiement actifs de la caisse ouverte (null : aucune caisse ouverte). */
function useActiveMethods(): SessionMethod[] | null | undefined {
  const session = useCurrentSession();
  if (session.isLoading) return undefined;
  return session.data ? session.data.methods.filter((m) => m.isActive) : null;
}

function NoSessionAlert({ action }: { action: string }) {
  return (
    <Alert>
      <LockOpen />
      <span>
        {action} : ouvrez d'abord votre caisse dans{" "}
        <Link to="/ventes" className="font-medium text-primary underline">
          Ventes › Caisse
        </Link>
        .
      </span>
    </Alert>
  );
}

// ---------------------------------------------------------------------------
// Annulation
// ---------------------------------------------------------------------------

export function CancelSaleDialog({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const { cancel } = useSaleActions();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const paid = sale.payments.filter((p) => !p.cancelled).reduce((s, p) => s + p.amount, 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (reason.trim().length < 3) return setError("Indiquez le motif de l'annulation.");
    try {
      await cancel.mutateAsync({ id: sale.id, reason: reason.trim() });
      toast.success(`Vente ${sale.number} annulée.`);
      onClose();
    } catch (err) {
      setError(errorText(err, "Annulation impossible."));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !cancel.isPending && onClose()}>
      <DialogContent>
        <DialogTitle>Annuler la vente {sale.number} ?</DialogTitle>
        <DialogDescription>Pour corriger une erreur de saisie. La vente reste dans l'historique, marquée « Annulée ».</DialogDescription>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>Les articles reviennent en stock.</li>
          {paid > 0 && <li>Les paiements ({formatGnf(paid)}) sont annulés : rendez cet argent au client.</li>}
          {sale.due > 0 && sale.customer && (
            <li>
              La créance de {sale.customer.name} baisse de {formatGnf(sale.due)}.
            </li>
          )}
        </ul>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{error}</span>
            </Alert>
          )}
          <Field id="cancel-reason" label="Motif (obligatoire)">
            <Input id="cancel-reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. erreur de quantité" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={cancel.isPending}>
              Retour
            </Button>
            <Button type="submit" variant="destructive" disabled={cancel.isPending}>
              {cancel.isPending ? <Loader2 className="animate-spin" /> : <Ban />}
              Annuler la vente
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Retour (avoir)
// ---------------------------------------------------------------------------

export function ReturnDialog({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const { createReturn } = useSaleActions();
  const methods = useActiveMethods();
  const returnable = sale.items.filter((i) => i.quantity > i.returnedQuantity);
  const [lines, setLines] = useState<Record<string, { qty: string; restock: boolean }>>(() =>
    Object.fromEntries(returnable.map((i) => [i.id, { qty: "", restock: true }])),
  );
  const [reason, setReason] = useState("");
  const [methodId, setMethodId] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Montant estimé (l'API fait le calcul exact, au franc près).
  const preview = returnable.map((i) => {
    const value = lines[i.id]?.qty.trim() ? toNumber(lines[i.id]!.qty) : 0;
    const remaining = Math.round((i.quantity - i.returnedQuantity) * 1000) / 1000;
    const invalid = Number.isNaN(value) || value < 0 || value > remaining || (!i.allowsDecimal && !Number.isInteger(value));
    return { item: i, value, remaining, invalid, amount: invalid ? 0 : Math.round((i.lineTotal * value) / i.quantity) };
  });
  const total = preview.reduce((s, l) => s + l.amount, 0);
  const credit = Math.min(total, sale.due);
  const refund = total - credit;
  const method = methods?.find((m) => m.paymentMethodId === (methodId || methods?.[0]?.paymentMethodId));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const chosen = preview.filter((l) => l.value > 0);
    if (preview.some((l) => l.invalid)) return setError("Vérifiez les quantités (au plus ce qui reste à retourner).");
    if (chosen.length === 0) return setError("Indiquez la quantité retournée pour au moins un article.");
    if (reason.trim().length < 3) return setError("Indiquez le motif du retour.");
    if (refund > 0 && !method) return setError("Ouvrez votre caisse pour rembourser le client.");
    if (refund > 0 && method?.requiresReference && !reference.trim()) return setError(`Indiquez la référence du remboursement ${method.name}.`);
    try {
      const doc = await createReturn.mutateAsync({
        id: sale.id,
        reason: reason.trim(),
        items: chosen.map((l) => ({ saleItemId: l.item.id, quantity: l.value, restock: lines[l.item.id]!.restock })),
        refund: refund > 0 && method ? { paymentMethodId: method.paymentMethodId, reference: reference.trim() || null } : null,
      });
      toast.success(`Avoir ${doc.number} enregistré.`);
      printDocument("avoir", doc.id, "ticket");
      onClose();
    } catch (err) {
      setError(errorText(err, "Retour impossible."));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !createReturn.isPending && onClose()}>
      <DialogContent className="max-h-[94vh] max-w-2xl grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogTitle>Retour d'articles · {sale.number}</DialogTitle>
        <DialogDescription>Un avoir numéroté est créé. Décochez « Remettre en stock » pour un article abîmé.</DialogDescription>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{error}</span>
            </Alert>
          )}
          <div className="divide-y rounded-lg border">
            {preview.map((l) => (
              <div key={l.item.id} className="grid items-center gap-2 p-3 sm:grid-cols-[1fr_110px_150px]">
                <div className="min-w-0">
                  <p className="truncate font-medium">{l.item.description}</p>
                  <p className="text-xs text-muted-foreground">
                    Vendu {qty(l.item.quantity)} {l.item.unit} · retournable {qty(l.remaining)} · {formatGnf(Math.round(l.item.lineTotal / l.item.quantity))} l'unité (remises comprises)
                  </p>
                </div>
                <Input
                  aria-label={`Quantité retournée : ${l.item.description}`}
                  inputMode="decimal"
                  placeholder="0"
                  className={cn("text-right", l.invalid && "border-destructive")}
                  value={lines[l.item.id]?.qty ?? ""}
                  onChange={(e) => setLines((s) => ({ ...s, [l.item.id]: { ...s[l.item.id]!, qty: e.target.value } }))}
                />
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={lines[l.item.id]?.restock ?? true}
                    onChange={(e) => setLines((s) => ({ ...s, [l.item.id]: { ...s[l.item.id]!, restock: e.target.checked } }))}
                  />
                  Remettre en stock
                </label>
              </div>
            ))}
          </div>
          <Field id="return-reason" label="Motif (obligatoire)">
            <Input id="return-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. produit défectueux, erreur de commande" />
          </Field>

          {total > 0 && (
            <div className="space-y-1.5 rounded-lg bg-muted/50 p-4 text-sm">
              <div className="flex justify-between font-medium">
                <span>Montant de l'avoir (environ)</span>
                <span>{formatGnf(total)}</span>
              </div>
              {credit > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Déduit du reste dû{sale.customer ? ` par ${sale.customer.name}` : ""}</span>
                  <span>{formatGnf(credit)}</span>
                </div>
              )}
              {refund > 0 && (
                <div className="flex justify-between font-semibold text-destructive">
                  <span>À rembourser au client</span>
                  <span>{formatGnf(refund)}</span>
                </div>
              )}
            </div>
          )}
          {refund > 0 &&
            (methods === null ? (
              <NoSessionAlert action="Pour rembourser" />
            ) : methods ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id="refund-method" label="Rembourser en">
                  <NativeSelect id="refund-method" value={method?.paymentMethodId ?? ""} onChange={(e) => setMethodId(e.target.value)}>
                    {methods.map((m) => (
                      <option key={m.paymentMethodId} value={m.paymentMethodId}>
                        {m.name}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                {method?.requiresReference && (
                  <Field id="refund-ref" label="Référence du remboursement">
                    <Input id="refund-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
                  </Field>
                )}
              </div>
            ) : null)}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={createReturn.isPending}>
              Annuler
            </Button>
            <Button type="submit" disabled={createReturn.isPending || (refund > 0 && methods === null)}>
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
// Règlement d'une créance
// ---------------------------------------------------------------------------

export function CustomerPaymentDialog({
  customer,
  suggested,
  onClose,
}: {
  customer: { id: string; name: string; balance: number };
  /** Montant proposé (ex. reste dû d'une facture) ; par défaut, tout le solde. */
  suggested?: number;
  onClose: () => void;
}) {
  const pay = useCustomerPayment();
  const methods = useActiveMethods();
  const [amount, setAmount] = useState<number | null>(Math.min(suggested ?? customer.balance, customer.balance));
  const [methodId, setMethodId] = useState("");
  const [tendered, setTendered] = useState<number | null>(null);
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ReceiptDoc | null>(null);
  const method = methods?.find((m) => m.paymentMethodId === (methodId || methods?.find((x) => x.kind === "CASH")?.paymentMethodId || methods?.[0]?.paymentMethodId));
  const change = method?.kind === "CASH" && tendered !== null && amount !== null ? tendered - amount : 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!method) return setError("Ouvrez votre caisse pour encaisser.");
    if (amount === null || amount <= 0) return setError("Saisissez le montant réglé.");
    if (amount > customer.balance) return setError(`${customer.name} doit ${formatGnf(customer.balance)} : le règlement ne peut pas dépasser ce montant.`);
    if (method.requiresReference && !reference.trim()) return setError(`Indiquez la référence de la transaction ${method.name}.`);
    if (method.kind === "CASH" && tendered !== null && tendered < amount) return setError("Le montant remis est inférieur au montant réglé.");
    try {
      setReceipt(
        await pay.mutateAsync({
          customerId: customer.id,
          amount,
          paymentMethodId: method.paymentMethodId,
          ...(method.kind === "CASH" && tendered !== null && { tendered }),
          reference: reference.trim() || null,
        }),
      );
    } catch (err) {
      setError(errorText(err, "Règlement impossible."));
    }
  }

  if (receipt) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent>
          <div className="flex flex-col items-center gap-2 pt-2 text-center">
            <CheckCircle2 className="size-12 text-success" />
            <DialogTitle className="text-xl">Règlement enregistré</DialogTitle>
            <DialogDescription>
              Reçu <strong className="text-foreground">{receipt.number}</strong> · {formatGnf(receipt.amount)} · reste dû {formatGnf(receipt.balanceAfter ?? 0)}
            </DialogDescription>
          </div>
          {receipt.change > 0 && (
            <div className="rounded-xl bg-success/10 p-4 text-center">
              <p className="text-sm text-green-800">Monnaie à rendre</p>
              <p className="text-3xl font-bold text-green-800">{formatGnf(receipt.change)}</p>
            </div>
          )}
          <ul className="space-y-1 text-sm">
            {receipt.allocations.map((a, i) => (
              <li key={i} className="flex justify-between">
                <span className="text-muted-foreground">{a.number ? `Facture ${a.number}` : "Solde de départ"}</span>
                <span>{formatGnf(a.amount)}</span>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => printDocument("recu", receipt.id, "ticket")}>
              <Printer />
              Ticket
            </Button>
            <Button variant="outline" onClick={() => printDocument("recu", receipt.id, "a4")}>
              <FileText />
              Reçu A4
            </Button>
          </div>
          <Button onClick={onClose}>Terminé</Button>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pay.isPending && onClose()}>
      <DialogContent>
        <DialogTitle>Encaisser un règlement</DialogTitle>
        <DialogDescription>
          {customer.name} doit <strong className="text-foreground">{formatGnf(customer.balance)}</strong>. Le règlement solde d'abord les factures les plus anciennes.
        </DialogDescription>
        {methods === null ? (
          <NoSessionAlert action="Pour encaisser" />
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            {error && (
              <Alert variant="destructive">
                <AlertCircle />
                <span>{error}</span>
              </Alert>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="pay-amount" label="Montant réglé">
                <GnfInput id="pay-amount" autoFocus value={amount} onChange={setAmount} />
              </Field>
              <Field id="pay-method" label="Mode de paiement">
                <NativeSelect id="pay-method" value={method?.paymentMethodId ?? ""} onChange={(e) => setMethodId(e.target.value)}>
                  {(methods ?? []).map((m) => (
                    <option key={m.paymentMethodId} value={m.paymentMethodId}>
                      {m.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            {method?.kind === "CASH" && (
              <Field id="pay-tendered" label="Montant remis par le client (facultatif)">
                <GnfInput id="pay-tendered" value={tendered} onChange={setTendered} />
              </Field>
            )}
            {change > 0 && <p className="rounded-lg bg-success/10 px-3 py-2 text-sm font-medium text-green-800">Monnaie à rendre : {formatGnf(change)}</p>}
            {method?.requiresReference && (
              <Field id="pay-ref" label={`Référence de la transaction ${method.name}`}>
                <Input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
              </Field>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={pay.isPending}>
                Annuler
              </Button>
              <Button type="submit" disabled={pay.isPending || !method}>
                {pay.isPending ? <Loader2 className="animate-spin" /> : <Wallet />}
                Encaisser
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
