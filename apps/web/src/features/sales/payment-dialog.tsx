import { formatGnf } from "@micka/shared";
import { AlertCircle, AlertTriangle, Banknote, CheckCircle2, HandCoins, Loader2, Plus, Trash2, Wallet } from "lucide-react";
import { useRef, useState } from "react";
import { GnfInput } from "@/components/gnf-input";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { useCartMutations, type Cart, type Sale, type SessionMethod } from "./api";

interface Row {
  key: number;
  methodId: string;
  amount: number | null;
  tendered: number | null;
  reference: string;
}

type Mode = "cash" | "credit";

/** Billets proposés pour le montant remis (au-dessus du montant à payer). */
function tenderSuggestions(amount: number): number[] {
  const steps = [5000, 10000, 20000, 50000, 100000];
  const values = new Set<number>([amount]);
  for (const step of steps) values.add(Math.ceil(amount / step) * step);
  return [...values].filter((v) => v >= amount).sort((a, b) => a - b).slice(0, 4);
}

/**
 * Encaissement en deux modes :
 * - « Paiement comptant » : le client règle la totalité (un ou plusieurs modes, monnaie à rendre) ;
 * - « Vente à crédit » : le client verse un acompte (facultatif), le reste devient sa créance. Exige un client
 *   identifié, le droit « Vendre à crédit » et un plafond de crédit suffisant.
 * La somme des paiements ne dépasse jamais le total.
 */
export function PaymentDialog({ cart, methods, onDone, onClose }: { cart: Cart; methods: SessionMethod[]; onDone: (sale: Sale) => void; onClose: () => void }) {
  const { hasPermission } = useAuth();
  const { checkout } = useCartMutations();
  const active = methods.filter((m) => m.isActive);
  const cash = active.find((m) => m.kind === "CASH") ?? active[0];
  const total = cart.totals.total;
  const customer = cart.customer;
  const nextKey = useRef(1);
  const [mode, setMode] = useState<Mode>("cash");
  const [rows, setRows] = useState<Row[]>(cash ? [{ key: 0, methodId: cash.paymentMethodId, amount: total, tendered: null, reference: "" }] : []);
  const [error, setError] = useState<string | null>(null);

  const methodOf = (id: string) => active.find((m) => m.paymentMethodId === id);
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
  const unpaidInCash = mode === "cash" && remaining > 0;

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
    const method = active.find((m) => !used.has(m.paymentMethodId)) ?? active[0];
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
    if (unpaidInCash) return setError(`Il reste ${formatGnf(remaining)} à payer. Si le client ne paie pas tout, choisissez « Vente à crédit ».`);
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
      onDone(sale);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "La vente n'a pas pu être enregistrée.");
    }
  }

  const modeClass = (m: Mode) =>
    cn(
      "flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4",
      mode === m ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground",
    );

  return (
    <Dialog open onOpenChange={(o) => !o && !checkout.isPending && onClose()}>
      <DialogContent className="max-h-[94vh] max-w-xl grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogTitle>Encaissement</DialogTitle>
        <DialogDescription>
          {customer ? customer.name : "Client comptoir"} · {cart.totals.linesCount} article{cart.totals.linesCount > 1 ? "s" : ""}
        </DialogDescription>

        <div className="rounded-xl bg-primary px-5 py-4 text-primary-foreground">
          <p className="text-sm opacity-85">Total à payer</p>
          <p className="text-3xl font-bold tracking-tight">{formatGnf(total)}</p>
        </div>

        <div>
          <div role="radiogroup" aria-label="Type de vente" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
            <button type="button" role="radio" aria-checked={mode === "cash"} className={modeClass("cash")} onClick={() => switchMode("cash")}>
              <Banknote />
              Paiement comptant
            </button>
            <button type="button" role="radio" aria-checked={mode === "credit"} className={modeClass("credit")} disabled={!!creditBlocker} onClick={() => switchMode("credit")}>
              <HandCoins />
              Vente à crédit
            </button>
          </div>
          {creditBlocker && <p className="mt-1.5 text-xs text-muted-foreground">Vente à crédit indisponible : {creditBlocker}</p>}
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertCircle />
            <span>{error}</span>
          </Alert>
        )}

        <div className="space-y-3">
          {mode === "credit" && <p className="text-sm font-medium">Le client verse maintenant (acompte, facultatif : 0 = tout à crédit)</p>}
          {rows.map((r) => {
            const m = methodOf(r.methodId);
            const isCash = m?.kind === "CASH";
            const rowChange = isCash && r.tendered !== null && r.amount !== null ? r.tendered - r.amount : null;
            return (
              <div key={r.key} className="space-y-3 rounded-lg border p-3">
                <div className="grid gap-2 sm:grid-cols-[1fr_180px_auto]">
                  <NativeSelect aria-label="Mode de paiement" value={r.methodId} onChange={(e) => update(r.key, { methodId: e.target.value, tendered: null })}>
                    {active.map((am) => (
                      <option key={am.paymentMethodId} value={am.paymentMethodId}>
                        {am.name}
                      </option>
                    ))}
                  </NativeSelect>
                  <GnfInput
                    aria-label={mode === "credit" ? `Acompte ${m?.name ?? ""}` : `Montant ${m?.name ?? ""}`}
                    placeholder={mode === "credit" ? "0" : undefined}
                    value={r.amount}
                    onChange={(v) => update(r.key, { amount: v })}
                  />
                  <Button variant="ghost" size="icon" aria-label="Retirer ce paiement" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                    <Trash2 />
                  </Button>
                </div>
                {isCash && r.amount !== null && r.amount > 0 && (
                  <div className="space-y-2">
                    <div className="grid items-center gap-2 sm:grid-cols-[1fr_180px]">
                      <span className="text-sm text-muted-foreground">Montant remis par le client</span>
                      <GnfInput aria-label="Montant remis" value={r.tendered} onChange={(v) => update(r.key, { tendered: v })} />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {tenderSuggestions(r.amount).map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => update(r.key, { tendered: v })}
                          className={cn("rounded-full border px-3 py-1 text-xs font-medium hover:border-primary", r.tendered === v && "border-primary bg-primary/10 text-primary")}
                        >
                          {v === r.amount ? "Compte juste" : formatGnf(v)}
                        </button>
                      ))}
                    </div>
                    {rowChange !== null && rowChange > 0 && (
                      <p className="rounded-lg bg-success/10 px-3 py-2 text-sm font-medium text-green-800">Monnaie à rendre : {formatGnf(rowChange)}</p>
                    )}
                  </div>
                )}
                {m?.requiresReference && (
                  <Input aria-label={`Référence ${m.name}`} placeholder={`Référence de la transaction ${m.name}`} value={r.reference} onChange={(e) => update(r.key, { reference: e.target.value })} />
                )}
              </div>
            );
          })}
          <Button variant="outline" size="sm" onClick={addRow} disabled={rows.length >= active.length * 2}>
            <Plus />
            {mode === "credit" && rows.length === 0 ? "Ajouter un acompte" : "Ajouter un mode de paiement"}
          </Button>
        </div>

        {mode === "credit" && customer ? (
          <dl className="space-y-1.5 rounded-lg bg-muted/50 p-4 text-sm">
            <div className="flex justify-between">
              <dt>Total de la vente</dt>
              <dd className="font-medium">{formatGnf(total)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Versé aujourd'hui</dt>
              <dd className="font-medium">− {formatGnf(paid)}</dd>
            </div>
            <div className="flex justify-between border-t pt-1.5 text-base">
              <dt className="font-semibold">{remaining < 0 ? "Trop versé" : "Reste → devient créance"}</dt>
              <dd className={cn("font-bold", remaining < 0 ? "text-destructive" : "text-amber-700")}>{formatGnf(Math.abs(remaining))}</dd>
            </div>
            {change > 0 && (
              <div className="flex justify-between text-green-800">
                <dt>Monnaie à rendre</dt>
                <dd className="font-semibold">{formatGnf(change)}</dd>
              </div>
            )}
            <div className="mt-2 space-y-1.5 border-t pt-2 text-muted-foreground">
              <div className="flex justify-between gap-3">
                <dt>Créance actuelle de {customer.name}</dt>
                <dd>{formatGnf(customer.balance)}</dd>
              </div>
              <div className="flex justify-between text-foreground">
                <dt>Nouvelle créance</dt>
                <dd className="font-semibold">{formatGnf(customer.balance + credit)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Crédit disponible après</dt>
                <dd className={cn(creditOver && "font-medium text-destructive")}>{formatGnf(customer.availableCredit - credit)}</dd>
              </div>
            </div>
          </dl>
        ) : (
          <dl className="space-y-1.5 rounded-lg bg-muted/50 p-4 text-sm">
            <div className="flex justify-between">
              <dt>Total payé</dt>
              <dd className="font-medium">{formatGnf(paid)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{remaining < 0 ? "Trop payé" : "Reste à payer"}</dt>
              <dd className={cn("font-medium", remaining !== 0 && "text-destructive")}>{formatGnf(Math.abs(remaining))}</dd>
            </div>
            {change > 0 && (
              <div className="flex justify-between text-green-800">
                <dt>Monnaie à rendre</dt>
                <dd className="font-semibold">{formatGnf(change)}</dd>
              </div>
            )}
          </dl>
        )}

        {unpaidInCash && (
          <Alert className="border-warning/40 bg-warning/10">
            <AlertTriangle className="text-amber-700" />
            <span>
              Il reste {formatGnf(remaining)} à payer. {creditBlocker ? "Le client doit payer la totalité." : "Si le client ne paie pas tout, choisissez « Vente à crédit »."}
            </span>
          </Alert>
        )}
        {creditOver && (
          <Alert variant="destructive">
            <AlertCircle />
            <span>{creditOver}</span>
          </Alert>
        )}
        {credit > 0 && !creditOver && (
          <Alert>
            <Wallet />
            <span>
              {formatGnf(credit)} seront ajoutés à la créance de <strong>{customer!.name}</strong>, qu'il pourra régler petit à petit (« Encaisser un règlement »).
            </span>
          </Alert>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose} disabled={checkout.isPending}>
            Retour au panier
          </Button>
          <Button size="lg" onClick={submit} disabled={checkout.isPending || remaining < 0 || unpaidInCash || !!creditOver}>
            {checkout.isPending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
            {credit > 0 ? "Valider la vente à crédit" : "Valider la vente"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
