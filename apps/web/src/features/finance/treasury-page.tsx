import { formatGnf } from "@micka/shared";
import { ArrowLeftRight, Banknote, ChevronRight, Landmark, Loader2, PlusCircle, Smartphone } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Field } from "@/components/form-section";
import { GnfInput } from "@/components/gnf-input";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useAuth } from "@/features/auth/auth-context";
import { cn } from "@/lib/utils";
import { useFinanceActions, useFinanceMethods, useTreasury, type TreasuryLine } from "./api";
import { errorText, FormError, LoadError, Loading, MethodSelect, PeriodBar, Summary, useFilters } from "./finance-bits";

// ---------------------------------------------------------------------------
// Trésorerie : solde par mode de paiement
// ---------------------------------------------------------------------------

export function TreasuryPage() {
  const { hasPermission } = useAuth();
  const filters = useFilters();
  const period = { from: filters.get("du") || undefined, to: filters.get("au") || undefined };
  const treasury = useTreasury(period);
  const [dialog, setDialog] = useState<"transfer" | "adjust" | null>(null);
  const canMove = hasPermission("finance.transfer");
  const hasPeriod = !!(period.from || period.to);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Chaque mode de paiement a son propre solde : tout ce qui est entré, moins tout ce qui est sorti. Il est recalculé à partir des opérations elles-mêmes.
        </p>
        {canMove && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setDialog("adjust")}>
              <PlusCircle />
              Solde de départ / correction
            </Button>
            <Button onClick={() => setDialog("transfer")}>
              <ArrowLeftRight />
              Transfert entre modes
            </Button>
          </div>
        )}
      </div>
      <PeriodBar filters={filters} />

      {treasury.isError ? (
        <LoadError error={treasury.error} fallback="Impossible de charger la trésorerie." />
      ) : !treasury.data ? (
        <Loading />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Summary label={hasPeriod ? "Solde à la fin de la période" : "Solde total disponible"} value={formatGnf(treasury.data.totals.balance)} tone={treasury.data.totals.balance < 0} />
            {hasPeriod && <Summary label="Solde au début de la période" value={formatGnf(treasury.data.totals.opening)} />}
            <Summary label={hasPeriod ? "Reçu sur la période" : "Total reçu"} value={formatGnf(treasury.data.totals.received)} />
            <Summary label={hasPeriod ? "Sorti sur la période" : "Total sorti"} value={formatGnf(treasury.data.totals.paid)} hint="Les transferts entre modes ne changent pas le total." />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {treasury.data.methods.map((line) => (
              <MethodCard key={line.paymentMethodId} line={line} hasPeriod={hasPeriod} period={period} />
            ))}
          </div>
        </>
      )}

      {dialog === "transfer" && <TransferDialog lines={treasury.data?.methods ?? []} onClose={() => setDialog(null)} />}
      {dialog === "adjust" && <AdjustmentDialog lines={treasury.data?.methods ?? []} onClose={() => setDialog(null)} />}
    </div>
  );
}

const methodIcon = (kind: TreasuryLine["kind"]) => (kind === "CASH" ? Banknote : kind === "MOBILE_MONEY" ? Smartphone : Landmark);

function MethodCard({ line, hasPeriod, period }: { line: TreasuryLine; hasPeriod: boolean; period: { from?: string; to?: string } }) {
  const Icon = methodIcon(line.kind);
  const journal = new URLSearchParams({ mode: line.paymentMethodId, ...(period.from && { du: period.from }), ...(period.to && { au: period.to }) });
  const noOpening = !hasPeriod && !line.detail.some((d) => d.kind === "opening_balance");
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Icon className="size-5" />
          </span>
          <div>
            <p className="font-semibold">
              {line.name}
              {!line.isActive && <span className="ml-2 text-xs font-normal text-muted-foreground">(désactivé)</span>}
            </p>
            <p className={cn("text-2xl font-bold", line.balance < 0 && "text-destructive")}>{formatGnf(line.balance)}</p>
          </div>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link to={`/finances/journal?${journal}`}>
            Journal
            <ChevronRight />
          </Link>
        </Button>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-muted/50 p-3 text-sm">
        <div>
          <p className="text-xs text-muted-foreground">{hasPeriod ? "Au début" : "Départ"}</p>
          <p className="font-medium">{formatGnf(hasPeriod ? line.opening : (line.detail.find((d) => d.kind === "opening_balance")?.received ?? 0))}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Reçu</p>
          <p className="font-medium text-success">{formatGnf(line.received)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Sorti</p>
          <p className="font-medium text-destructive">{formatGnf(line.paid)}</p>
        </div>
      </div>
      {line.detail.length > 0 ? (
        <ul className="mt-3 divide-y text-sm">
          {line.detail.map((d) => (
            <li key={d.kind} className="flex items-center justify-between gap-3 py-1.5">
              <span className="text-muted-foreground">
                {d.label} <span className="text-xs">({d.count})</span>
              </span>
              <span className="whitespace-nowrap">
                {d.received > 0 && <span className="text-success">+ {formatGnf(d.received)}</span>}
                {d.received > 0 && d.paid > 0 && " · "}
                {d.paid > 0 && <span className="text-destructive">− {formatGnf(d.paid)}</span>}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">Aucune opération{hasPeriod ? " sur la période" : ""}.</p>
      )}
      {noOpening && <p className="mt-3 text-xs text-amber-700">Solde de départ non saisi : les sorties sur ce mode seront refusées tant que le solde est insuffisant.</p>}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Transfert entre modes
// ---------------------------------------------------------------------------

function TransferDialog({ lines, onClose }: { lines: TreasuryLine[]; onClose: () => void }) {
  const methods = useFinanceMethods();
  const { transfer } = useFinanceActions();
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const list = methods.data ?? [];
  const from = list.find((m) => m.id === fromId);
  const to = list.find((m) => m.id === toId);
  const fromBalance = lines.find((l) => l.paymentMethodId === fromId)?.balance;
  const needsRef = !!(from?.requiresReference || to?.requiresReference);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!from || !to) return setError("Choisissez le mode de départ et le mode d'arrivée.");
    if (from.id === to.id) return setError("Choisissez deux modes de paiement différents.");
    if (amount === null || amount <= 0) return setError("Saisissez le montant transféré.");
    if (fromBalance !== undefined && amount > fromBalance) return setError(`Solde insuffisant : « ${from.name} » ne contient que ${formatGnf(Math.max(0, fromBalance))}.`);
    if (needsRef && !reference.trim()) return setError(`Indiquez la référence de l'opération ${from.requiresReference ? from.name : to.name}.`);
    try {
      const t = await transfer.mutateAsync({ fromPaymentMethodId: from.id, toPaymentMethodId: to.id, amount, reference: reference.trim() || null, note: note.trim() || null });
      toast.success(`${formatGnf(t.amount)} transférés de ${t.from.name} vers ${t.to.name}${t.cashRegister ? ` (caisse « ${t.cashRegister} »)` : ""}.`);
      onClose();
    } catch (err) {
      setError(errorText(err, "Transfert impossible."));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !transfer.isPending && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto">
        <DialogTitle>Transfert entre modes</DialogTitle>
        <DialogDescription>
          Exemple : retrait Orange Money converti en espèces. Un mode baisse, l'autre monte ; le total ne change pas. Si votre caisse est ouverte, elle est concernée.
        </DialogDescription>
        {methods.isError ? (
          <LoadError error={methods.error} fallback="Impossible de charger les modes de paiement." />
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <FormError error={error} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="tr-from" label="Depuis" hint={fromBalance !== undefined ? `Solde : ${formatGnf(fromBalance)}` : undefined}>
                <MethodSelect id="tr-from" methods={list} value={fromId} onChange={setFromId} placeholder="Choisir…" />
              </Field>
              <Field id="tr-to" label="Vers">
                <MethodSelect id="tr-to" methods={list} value={toId} onChange={setToId} placeholder="Choisir…" exclude={fromId} />
              </Field>
            </div>
            <Field id="tr-amount" label="Montant">
              <GnfInput id="tr-amount" value={amount} onChange={setAmount} />
            </Field>
            <Field id="tr-ref" label={needsRef ? "Référence de l'opération" : "Référence (facultatif)"}>
              <Input id="tr-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} />
            </Field>
            <Field id="tr-note" label="Note (facultatif)">
              <Input id="tr-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={transfer.isPending}>
                Annuler
              </Button>
              <Button type="submit" disabled={transfer.isPending}>
                {transfer.isPending ? <Loader2 className="animate-spin" /> : <ArrowLeftRight />}
                Transférer
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Solde de départ et corrections
// ---------------------------------------------------------------------------

function AdjustmentDialog({ lines, onClose }: { lines: TreasuryLine[]; onClose: () => void }) {
  const methods = useFinanceMethods();
  const { adjust } = useFinanceActions();
  const [methodId, setMethodId] = useState("");
  const [type, setType] = useState<"opening_balance" | "adjustment">("opening_balance");
  const [direction, setDirection] = useState<"in" | "out">("in");
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState("Argent présent au démarrage");
  const [error, setError] = useState<string | null>(null);
  const method = (methods.data ?? []).find((m) => m.id === methodId);
  const balance = lines.find((l) => l.paymentMethodId === methodId)?.balance;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!method) return setError("Choisissez le mode de paiement.");
    if (amount === null || amount <= 0) return setError("Saisissez le montant.");
    if (reason.trim().length < 3) return setError("Indiquez le motif (3 caractères au moins).");
    const dir = type === "opening_balance" ? "in" : direction;
    try {
      await adjust.mutateAsync({ paymentMethodId: method.id, type, direction: dir, amount, reason: reason.trim() });
      toast.success(type === "opening_balance" ? `Solde de départ de « ${method.name} » enregistré.` : `Correction de « ${method.name} » enregistrée.`);
      onClose();
    } catch (err) {
      setError(errorText(err, "Enregistrement impossible."));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !adjust.isPending && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto">
        <DialogTitle>Solde de départ / correction</DialogTitle>
        <DialogDescription>
          Le <strong className="text-foreground">solde de départ</strong> est l'argent déjà présent sur un mode quand vous commencez à utiliser l'application (une seule fois par mode). Une{" "}
          <strong className="text-foreground">correction</strong> rectifie un écart constaté (frais bancaires, oubli…). Toutes deux sont tracées avec leur motif.
        </DialogDescription>
        {methods.isError ? (
          <LoadError error={methods.error} fallback="Impossible de charger les modes de paiement." />
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <FormError error={error} />
            <Field id="adj-method" label="Mode de paiement" hint={balance !== undefined ? `Solde actuel : ${formatGnf(balance)}` : undefined}>
              <MethodSelect id="adj-method" methods={methods.data ?? []} value={methodId} onChange={setMethodId} placeholder="Choisir…" />
            </Field>
            <Field id="adj-type" label="Nature">
              <NativeSelect
                id="adj-type"
                value={type}
                onChange={(e) => {
                  const t = e.target.value as typeof type;
                  setType(t);
                  setReason(t === "opening_balance" ? "Argent présent au démarrage" : "");
                }}
              >
                <option value="opening_balance">Solde de départ</option>
                <option value="adjustment">Correction</option>
              </NativeSelect>
            </Field>
            {type === "adjustment" && (
              <Field id="adj-dir" label="Sens">
                <NativeSelect id="adj-dir" value={direction} onChange={(e) => setDirection(e.target.value as "in" | "out")}>
                  <option value="in">Entrée (le solde augmente)</option>
                  <option value="out">Sortie (le solde baisse)</option>
                </NativeSelect>
              </Field>
            )}
            <Field id="adj-amount" label="Montant">
              <GnfInput id="adj-amount" value={amount} onChange={setAmount} />
            </Field>
            <Field id="adj-reason" label="Motif">
              <Input id="adj-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Ex. frais de tenue de compte de novembre" />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={adjust.isPending}>
                Annuler
              </Button>
              <Button type="submit" disabled={adjust.isPending}>
                {adjust.isPending && <Loader2 className="animate-spin" />}
                Enregistrer
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
