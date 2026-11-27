import { formatGnf } from "@micka/shared";
import { AlertCircle, AlertTriangle, CheckCircle2, Loader2, Plus, Trash2, Wallet } from "lucide-react";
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

/** Billets proposés pour le montant remis (au-dessus du montant à payer). */
function tenderSuggestions(amount: number): number[] {
  const steps = [5000, 10000, 20000, 50000, 100000];
  const values = new Set<number>([amount]);
  for (const step of steps) values.add(Math.ceil(amount / step) * step);
  return [...values].filter((v) => v >= amount).sort((a, b) => a - b).slice(0, 4);
}

/**
 * Encaissement : un ou plusieurs modes, monnaie à rendre pour les espèces, reste dû en crédit (client
 * identifié et droit « Vendre à crédit »). La somme des paiements ne dépasse jamais le total.
 */
export function PaymentDialog({ cart, methods, onDone, onClose }: { cart: Cart; methods: SessionMethod[]; onDone: (sale: Sale) => void; onClose: () => void }) {
  const { hasPermission } = useAuth();
  const { checkout } = useCartMutations();
  const active = methods.filter((m) => m.isActive);
  const cash = active.find((m) => m.kind === "CASH") ?? active[0];
  const total = cart.totals.total;
  const nextKey = useRef(1);
  const [rows, setRows] = useState<Row[]>(cash ? [{ key: 0, methodId: cash.paymentMethodId, amount: total, tendered: null, reference: "" }] : []);
  const [error, setError] = useState<string | null>(null);

  const methodOf = (id: string) => active.find((m) => m.paymentMethodId === id);
  const paid = rows.reduce((s, r) => s + (r.amount ?? 0), 0);
  const remaining = total - paid;
  const change = rows.reduce((s, r) => s + (methodOf(r.methodId)?.kind === "CASH" && r.tendered !== null && r.amount !== null ? Math.max(0, r.tendered - r.amount) : 0), 0);
  const credit = remaining > 0 ? remaining : 0;
  const creditProblem =
    credit === 0
      ? null
      : !cart.customer
        ? "Une vente à crédit exige un client identifié : choisissez le client dans le panier."
        : !hasPermission("sales.credit")
          ? "Vous n'avez pas le droit de vendre à crédit : encaissez la totalité."
          : credit > cart.customer.availableCredit
            ? `Crédit disponible pour ${cart.customer.name} : ${formatGnf(cart.customer.availableCredit)}.`
            : null;

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  function addRow() {
    const used = new Set(rows.map((r) => r.methodId));
    const method = active.find((m) => !used.has(m.paymentMethodId)) ?? active[0];
    if (!method) return;
    setRows((rs) => [...rs, { key: nextKey.current++, methodId: method.paymentMethodId, amount: Math.max(0, remaining), tendered: null, reference: "" }]);
  }

  async function submit() {
    setError(null);
    for (const r of rows) {
      const m = methodOf(r.methodId);
      if (r.amount === null || r.amount <= 0) return setError("Chaque paiement doit avoir un montant supérieur à 0 (retirez les lignes vides).");
      if (m?.requiresReference && !r.reference.trim()) return setError(`Indiquez la référence de la transaction ${m.name}.`);
      if (m?.kind === "CASH" && r.tendered !== null && r.tendered < r.amount) return setError("Le montant remis en espèces est inférieur au montant payé.");
    }
    if (remaining < 0) return setError(`Les paiements dépassent le total de ${formatGnf(-remaining)}. Pour les espèces, saisissez le montant remis : la monnaie est calculée.`);
    if (creditProblem) return setError(creditProblem);
    try {
      const sale = await checkout.mutateAsync({
        cartId: cart.id,
        expectedTotal: total,
        payments: rows.map((r) => ({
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

  return (
    <Dialog open onOpenChange={(o) => !o && !checkout.isPending && onClose()}>
      <DialogContent className="max-h-[94vh] max-w-xl grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogTitle>Encaissement</DialogTitle>
        <DialogDescription>
          {cart.customer ? cart.customer.name : "Client comptoir"} · {cart.totals.linesCount} article{cart.totals.linesCount > 1 ? "s" : ""}
        </DialogDescription>

        <div className="rounded-xl bg-primary px-5 py-4 text-primary-foreground">
          <p className="text-sm opacity-85">Total à payer</p>
          <p className="text-3xl font-bold tracking-tight">{formatGnf(total)}</p>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertCircle />
            <span>{error}</span>
          </Alert>
        )}

        <div className="space-y-3">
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
                  <GnfInput aria-label={`Montant ${m?.name ?? ""}`} value={r.amount} onChange={(v) => update(r.key, { amount: v })} />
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
            Ajouter un mode de paiement
          </Button>
        </div>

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

        {credit > 0 &&
          (creditProblem ? (
            <Alert className="border-warning/40 bg-warning/10">
              <AlertTriangle className="text-amber-700" />
              <span>
                Reste {formatGnf(credit)} non payé. {creditProblem}
              </span>
            </Alert>
          ) : (
            <Alert>
              <Wallet />
              <span>
                {formatGnf(credit)} seront ajoutés à la créance de <strong>{cart.customer!.name}</strong> (vente à crédit).
              </span>
            </Alert>
          ))}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose} disabled={checkout.isPending}>
            Retour au panier
          </Button>
          <Button size="lg" onClick={submit} disabled={checkout.isPending || remaining < 0 || !!creditProblem}>
            {checkout.isPending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
            {credit > 0 ? "Valider la vente à crédit" : "Valider la vente"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
