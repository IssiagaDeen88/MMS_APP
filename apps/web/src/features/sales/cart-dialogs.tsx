import { formatGnf, type DiscountInput } from "@micka/shared";
import { AlertCircle, Loader2, Percent, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Field } from "@/components/form-section";
import { GnfInput } from "@/components/gnf-input";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";

/** Remise d'une ligne ou du total : en % ou en montant. */
export function DiscountDialog({
  title,
  base,
  current,
  onSave,
  onClose,
}: {
  title: string;
  /** Montant sur lequel s'applique la remise (pour l'aperçu). */
  base: number;
  current: DiscountInput | null;
  onSave: (discount: DiscountInput | null) => Promise<unknown>;
  onClose: () => void;
}) {
  const [type, setType] = useState<DiscountInput["type"]>(current?.type ?? "percent");
  const [pct, setPct] = useState(current?.type === "percent" ? String(current.value).replace(".", ",") : "");
  const [amount, setAmount] = useState<number | null>(current?.type === "amount" ? current.value : null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const pctValue = Number(pct.replace(",", "."));
  const preview = type === "percent" ? (pct && !Number.isNaN(pctValue) ? Math.round((base * pctValue) / 100) : 0) : Math.min(amount ?? 0, base);

  async function save(discount: DiscountInput | null) {
    setError(null);
    setPending(true);
    try {
      await onSave(discount);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Remise impossible.");
    } finally {
      setPending(false);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (type === "percent") {
      if (!pct.trim() || Number.isNaN(pctValue) || pctValue < 0 || pctValue > 100) return setError("Saisissez un pourcentage entre 0 et 100.");
      void save(pctValue === 0 ? null : { type: "percent", value: pctValue });
    } else {
      if (amount === null) return setError("Saisissez un montant entier en GNF.");
      void save(amount === 0 ? null : { type: "amount", value: amount });
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>Sur {formatGnf(base)}.</DialogDescription>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{error}</span>
            </Alert>
          )}
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm">
            {(["percent", "amount"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                className={cn("rounded-md py-1.5 font-medium", type === t ? "bg-card shadow-sm" : "text-muted-foreground")}
              >
                {t === "percent" ? "En %" : "En GNF"}
              </button>
            ))}
          </div>
          {type === "percent" ? (
            <Field id="discount-pct" label="Pourcentage">
              <div className="relative">
                <Input id="discount-pct" inputMode="decimal" autoFocus value={pct} onChange={(e) => setPct(e.target.value)} className="pr-9" />
                <Percent className="absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
              </div>
            </Field>
          ) : (
            <Field id="discount-amount" label="Montant">
              <GnfInput id="discount-amount" autoFocus value={amount} onChange={setAmount} />
            </Field>
          )}
          <p className="text-sm text-muted-foreground">
            Remise : <strong className="text-foreground">{formatGnf(preview)}</strong> · reste {formatGnf(Math.max(0, base - preview))}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            {current ? (
              <Button type="button" variant="ghost" className="text-destructive" onClick={() => save(null)} disabled={pending}>
                Retirer la remise
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
                Annuler
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="animate-spin" />}
                Appliquer
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Un responsable autorise sur place une remise au-delà du plafond. */
export function ApprovalDialog({
  pct,
  maxPct,
  onApprove,
  onClose,
}: {
  pct: number;
  maxPct: number;
  onApprove: (login: string, password: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!login.trim() || !password) return setError("Le responsable saisit son identifiant et son mot de passe.");
    setPending(true);
    try {
      await onApprove(login.trim(), password);
      onClose();
    } catch (err) {
      setPassword("");
      setError(err instanceof ApiError ? err.message : "Autorisation impossible.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent>
        <div className="flex size-11 items-center justify-center rounded-xl bg-warning/15 text-amber-700">
          <ShieldCheck className="size-6" />
        </div>
        <DialogTitle>Autorisation d'un responsable</DialogTitle>
        <DialogDescription>
          Remise de {pct.toLocaleString("fr-FR")} % pour un plafond de {maxPct.toLocaleString("fr-FR")} %. Un responsable autorisé saisit ses identifiants sur cet écran ; son nom
          sera enregistré avec la vente.
        </DialogDescription>
        <form onSubmit={submit} className="space-y-4" noValidate autoComplete="off">
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{error}</span>
            </Alert>
          )}
          <Field id="approver-login" label="Identifiant du responsable">
            <Input id="approver-login" autoFocus autoComplete="off" value={login} onChange={(e) => setLogin(e.target.value)} />
          </Field>
          <Field id="approver-password" label="Mot de passe">
            <Input id="approver-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Annuler
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
              Autoriser la remise
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
