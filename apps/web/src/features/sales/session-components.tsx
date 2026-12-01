import { formatGnf } from "@micka/shared";
import { AlertCircle, CheckCircle2, Clock, Landmark, Loader2, Lock, LockOpen, MoonStar, Settings } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Field } from "@/components/form-section";
import { GnfInput } from "@/components/gnf-input";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAuth, useMe } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useCurrentSessionInfo, useRegisters, useSessionMutations, type CashSession } from "./api";

const timeFormat = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });

/** Heure de la clôture automatique quotidienne des caisses (fixée côté serveur). */
export const AUTO_CLOSE_LABEL = "23 h 55";

export function SessionStatusBadge({ status, needsCount }: { status: CashSession["status"]; needsCount?: boolean }) {
  if (status === "OPEN") return <Badge variant="success">Ouverte</Badge>;
  if (needsCount) return <Badge variant="warning">Clôture auto · à compter</Badge>;
  if (status === "CLOSED") return <Badge variant="warning">Écart à valider</Badge>;
  return <Badge variant="muted">Validée</Badge>;
}

/** Ouverture de session : choix de la caisse et fond de caisse. */
export function OpenSessionCard() {
  const { hasPermission } = useAuth();
  const isAdmin = useMe().isSystemAdmin;
  const registers = useRegisters();
  const { open } = useSessionMutations();
  const info = useCurrentSessionInfo();
  const dayOver = info.data?.cashDayOver ?? false;
  const lastAuto = info.data?.lastAutoClosed ?? null;
  const [registerId, setRegisterId] = useState<string>("");
  const [float, setFloat] = useState<number | null>(0);
  const [error, setError] = useState<string | null>(null);
  const free = registers.data?.filter((r) => !r.openSession) ?? [];
  const selected = registerId || free[0]?.id || "";

  const autoClosedNotice = lastAuto && (
    <Alert className="border-warning/40 bg-warning/10">
      <Clock className="text-amber-700" />
      <span>
        Votre session sur « {lastAuto.cashRegister} » a été clôturée automatiquement le {formatDateTime(lastAuto.closedAt)}. L'administrateur comptera cette caisse.
        {hasPermission("cash.open_close") && !dayOver && " Ouvrez une nouvelle session pour commencer la journée."}
      </span>
    </Alert>
  );

  if (!hasPermission("cash.open_close")) {
    return (
      <div className="space-y-3">
        {autoClosedNotice}
        <Alert>
          <Lock />
          <span>Aucune session de caisse ouverte à votre nom. Demandez à un responsable de vous donner le droit d'ouvrir une caisse.</span>
        </Alert>
      </div>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!selected) return setError("Choisissez une caisse.");
    if (float === null) return setError("Saisissez le fond de caisse (0 s'il n'y en a pas).");
    try {
      await open.mutateAsync({ cashRegisterId: selected, openingFloat: float });
      toast.success("Session de caisse ouverte.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Ouverture impossible.");
    }
  }

  return (
    <div className="mx-auto max-w-lg space-y-3">
      {autoClosedNotice}
      <Card className="p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-xl bg-secondary text-primary">
            <LockOpen className="size-6" />
          </div>
          <div>
            <h2 className="text-lg font-semibold">Ouvrir la caisse</h2>
            <p className="text-sm text-muted-foreground">
              Toutes vos ventes seront rattachées à cette session jusqu'à sa clôture (automatique à {AUTO_CLOSE_LABEL} chaque soir).
            </p>
          </div>
        </div>
        {dayOver ? (
          <Alert>
            <MoonStar />
            <span>Les caisses sont clôturées automatiquement à {AUTO_CLOSE_LABEL}. Vous pourrez ouvrir une nouvelle session à partir de minuit.</span>
          </Alert>
        ) : registers.isLoading ? (
          <div className="flex justify-center py-6 text-muted-foreground">
            <Loader2 className="animate-spin" />
          </div>
        ) : (registers.data?.length ?? 0) === 0 && !isAdmin ? (
          <Alert>
            <Settings />
            <span>Aucune caisse ne vous est attribuée : demandez à l'administrateur de vous en attribuer une (Paramètres → Caisses).</span>
          </Alert>
        ) : (registers.data?.length ?? 0) === 0 ? (
          <Alert>
            <Settings />
            <span>
              Aucune caisse n'est configurée.{" "}
              {hasPermission("settings.update") ? (
                <Link to="/parametres" className="font-medium text-primary underline">
                  Créez-en une dans les Paramètres
                </Link>
              ) : (
                "Demandez à l'administrateur d'en créer une dans les Paramètres."
              )}
              .
            </span>
          </Alert>
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            {error && (
              <Alert variant="destructive">
                <AlertCircle />
                <span>{error}</span>
              </Alert>
            )}
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium">Caisse</legend>
              {registers.data!.map((r) => (
                <label
                  key={r.id}
                  className={cn(
                    "flex cursor-pointer items-center justify-between rounded-lg border p-3 text-sm",
                    r.openSession ? "cursor-not-allowed opacity-60" : selected === r.id && "border-primary ring-1 ring-primary",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <input type="radio" name="register" value={r.id} disabled={!!r.openSession} checked={selected === r.id} onChange={() => setRegisterId(r.id)} className="accent-primary" />
                    <Landmark className="size-4 text-muted-foreground" />
                    <span className="font-medium">{r.name}</span>
                  </span>
                  {r.openSession && <span className="text-xs text-muted-foreground">Ouverte par {r.openSession.openedBy.fullName}</span>}
                </label>
              ))}
            </fieldset>
            <Field id="opening-float" label="Fond de caisse (espèces)" hint="Les espèces présentes dans le tiroir au moment de l'ouverture.">
              <GnfInput id="opening-float" value={float} onChange={setFloat} />
            </Field>
            <Button type="submit" className="w-full" disabled={open.isPending || free.length === 0}>
              {open.isPending ? <Loader2 className="animate-spin" /> : <LockOpen />}
              Ouvrir la caisse
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}

/** Bandeau de la session en cours. */
export function SessionBar({ session, onClose }: { session: CashSession; onClose: () => void }) {
  const { hasPermission } = useAuth();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="flex items-center gap-2 font-medium">
          <span className="size-2 rounded-full bg-success" />
          {session.cashRegister.name}
        </span>
        <span className="text-muted-foreground">
          ouverte à {timeFormat.format(new Date(session.openedAt))} · clôture auto à {AUTO_CLOSE_LABEL}
        </span>
        <span>
          {session.salesCount} vente{session.salesCount > 1 ? "s" : ""} · <strong>{formatGnf(session.salesTotal)}</strong>
        </span>
      </div>
      {hasPermission("cash.open_close") && (
        <Button variant="outline" size="sm" onClick={onClose}>
          <Lock />
          Clôturer la caisse
        </Button>
      )}
    </div>
  );
}

/**
 * Clôture : montant constaté par mode, écart calculé en direct.
 * Mode « count » : comptage par l'administrateur d'une session clôturée automatiquement (validée dans la foulée).
 * L'administrateur peut aussi clôturer la session encore ouverte d'un employé (absent, parti sans clôturer…).
 */
export function CloseSessionDialog({ session, onClose, mode = "close" }: { session: CashSession; onClose: () => void; mode?: "close" | "count" }) {
  const { close: closeMutation, count } = useSessionMutations();
  const close = mode === "count" ? count : closeMutation;
  const counting = mode === "count";
  // Clôture de la caisse d'un employé par l'administrateur.
  const me = useMe();
  const forEmployee = !counting && session.openedBy.id !== me.user.id;
  const [declared, setDeclared] = useState<Record<string, number | null>>({});
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const lines = session.methods.map((m) => {
    const value = declared[m.paymentMethodId] ?? null;
    return { ...m, value, diff: value === null ? null : value - m.expected };
  });
  const complete = lines.every((l) => l.value !== null);
  const totalDiff = lines.reduce((s, l) => s + (l.diff ?? 0), 0);

  async function submit() {
    setError(null);
    if (!complete) return setError("Saisissez le montant constaté pour chaque mode (0 s'il n'y a rien).");
    if (totalDiff !== 0 && !note.trim()) return setError(counting ? "Expliquez l'écart dans la note." : "Expliquez l'écart dans la note : l'administrateur devra le valider.");
    try {
      const result = await close.mutateAsync({ id: session.id, counts: lines.map((l) => ({ paymentMethodId: l.paymentMethodId, declaredAmount: l.value! })), note: note.trim() || null });
      toast.success(
        counting ? "Comptage enregistré : session validée." : result.status === "VALIDATED" ? "Caisse clôturée, sans écart." : "Caisse clôturée : l'écart doit être validé par l'administrateur.",
      );
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : counting ? "Comptage impossible." : "Clôture impossible.");
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !close.isPending && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogTitle>{counting ? `Compter « ${session.cashRegister.name} »` : `Clôturer « ${session.cashRegister.name} »`}</DialogTitle>
        <DialogDescription>
          {counting && `Session de ${session.openedBy.fullName}, clôturée automatiquement le ${formatDateTime(session.closedAt)}. `}
          {forEmployee && `Session de ${session.openedBy.fullName} : une fois clôturée, cet employé ne pourra plus encaisser sur cette session et devra en rouvrir une. `}
          Comptez ce qui se trouve réellement dans chaque mode (espèces du tiroir, solde affiché sur le téléphone Orange Money…). Ouverte le {formatDateTime(session.openedAt)} ·{" "}
          {session.salesCount} vente(s).
        </DialogDescription>
        {error && (
          <Alert variant="destructive">
            <AlertCircle />
            <span>{error}</span>
          </Alert>
        )}
        <div className="divide-y rounded-lg border">
          {lines.map((l) => (
            <div key={l.paymentMethodId} className="grid items-center gap-3 p-3 sm:grid-cols-[1fr_170px_120px]">
              <div>
                <p className="font-medium">{l.name}</p>
                <p className="text-xs text-muted-foreground">
                  Attendu {formatGnf(l.expected)}
                  {(l.openingFloat > 0 || l.paidOut > 0 || l.transfers !== 0) &&
                    ` (${[
                      l.openingFloat > 0 && `fond ${formatGnf(l.openingFloat)}`,
                      `encaissé ${formatGnf(l.received)}`,
                      l.paidOut > 0 && `sorti ${formatGnf(l.paidOut)}`,
                      l.transfers !== 0 && `transferts ${l.transfers > 0 ? "+" : "−"} ${formatGnf(Math.abs(l.transfers))}`,
                    ]
                      .filter(Boolean)
                      .join(", ")})`}
                </p>
              </div>
              <GnfInput
                aria-label={`Montant constaté : ${l.name}`}
                value={l.value}
                onChange={(v) => setDeclared((d) => ({ ...d, [l.paymentMethodId]: v }))}
              />
              <p className={cn("text-right text-sm font-medium", l.diff === null ? "text-muted-foreground" : l.diff === 0 ? "text-success" : "text-destructive")}>
                {l.diff === null ? "—" : l.diff === 0 ? "Juste" : `${l.diff > 0 ? "+" : ""}${formatGnf(l.diff)}`}
              </p>
            </div>
          ))}
        </div>
        {complete && (
          <div className={cn("flex items-center gap-2 rounded-lg p-3 text-sm", totalDiff === 0 ? "bg-success/10 text-green-800" : "bg-destructive/10 text-destructive")}>
            {totalDiff === 0 ? <CheckCircle2 className="size-4" /> : <AlertCircle className="size-4" />}
            {totalDiff === 0
              ? "Aucun écart : la clôture sera validée directement."
              : counting
                ? `Écart total ${totalDiff > 0 ? "+" : ""}${formatGnf(totalDiff)} : justifiez-le ; la session sera validée avec votre nom.`
                : `Écart total ${totalDiff > 0 ? "+" : ""}${formatGnf(totalDiff)} : l'administrateur devra le valider.`}
          </div>
        )}
        <Field id="close-note" label={totalDiff !== 0 ? "Explication de l'écart (obligatoire)" : "Note (facultative)"}>
          <Input id="close-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose} disabled={close.isPending}>
            Annuler
          </Button>
          <Button onClick={submit} disabled={close.isPending}>
            {close.isPending ? <Loader2 className="animate-spin" /> : counting ? <CheckCircle2 /> : <Lock />}
            {counting ? "Enregistrer le comptage" : "Clôturer la caisse"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
