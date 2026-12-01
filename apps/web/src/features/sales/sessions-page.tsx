import { formatGnf } from "@micka/shared";
import { AlertCircle, ArrowLeft, Calculator, CheckCircle2, Clock, Landmark, Loader2, Lock, Receipt } from "lucide-react";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Field } from "@/components/form-section";
import { Pagination } from "@/components/pagination";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useMe } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useSession, useSessionMutations, useSessions } from "./api";
import { CloseSessionDialog, SessionStatusBadge } from "./session-components";

const signed = (n: number) => `${n > 0 ? "+" : ""}${formatGnf(n)}`;

/** Sessions de caisse : ouvertes, clôturées avec écart (à valider), validées. */
export function SessionsPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get("etat") ?? "";
  const page = Number(params.get("page") ?? 1);
  const sessions = useSessions({ page, status });

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <NativeSelect className="sm:w-56" value={status} onChange={(e) => setParams(e.target.value ? { etat: e.target.value } : {}, { replace: true })} aria-label="État">
          <option value="">Toutes les sessions</option>
          <option value="OPEN">Ouvertes</option>
          <option value="CLOSED">À compter ou écart à valider</option>
          <option value="VALIDATED">Validées</option>
        </NativeSelect>
      </div>
      {sessions.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{sessions.error instanceof ApiError ? sessions.error.message : "Impossible de charger les sessions."}</span>
        </Alert>
      ) : !sessions.data ? (
        <Card className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" /> Chargement…
        </Card>
      ) : sessions.data.items.length === 0 ? (
        <Card className="flex flex-col items-center py-16 text-center">
          <Landmark className="size-10 text-muted-foreground" />
          <p className="mt-3 font-medium">Aucune session de caisse</p>
        </Card>
      ) : (
        <>
          <Card className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Caisse</TableHead>
                  <TableHead>Ouverte</TableHead>
                  <TableHead>Clôturée</TableHead>
                  <TableHead className="text-right">Ventes</TableHead>
                  <TableHead className="text-right">Encaissé</TableHead>
                  <TableHead className="text-right">Écart</TableHead>
                  <TableHead>État</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sessions.data.items.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      <Link to={`/ventes/sessions/${s.id}`} className="font-medium text-primary hover:underline">
                        {s.cashRegister.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{s.openedBy.fullName}</span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(s.openedAt)}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(s.closedAt)}</TableCell>
                    <TableCell className="text-right">{s.salesCount}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">{formatGnf(s.receivedTotal)}</TableCell>
                    <TableCell className={cn("text-right whitespace-nowrap", s.differenceTotal ? "font-medium text-destructive" : "text-muted-foreground")}>
                      {s.differenceTotal === null ? "—" : s.differenceTotal === 0 ? "Aucun" : signed(s.differenceTotal)}
                    </TableCell>
                    <TableCell>
                      <SessionStatusBadge status={s.status} needsCount={s.needsCount} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Pagination
            page={sessions.data.page}
            pageCount={sessions.data.pageCount}
            total={sessions.data.total}
            onPageChange={(p) => setParams({ ...(status && { etat: status }), page: String(p) }, { replace: true })}
            noun="session"
          />
        </>
      )}
    </div>
  );
}

/** Rapport d'une session : attendu, constaté et écart par mode ; validation d'un écart. */
export function SessionDetailPage() {
  const { id = "" } = useParams();
  // Comptage et validation des clôtures : réservés à l'administrateur.
  const me = useMe();
  const isAdmin = me.isSystemAdmin;
  const session = useSession(id);
  const [closing, setClosing] = useState(false);
  const [validating, setValidating] = useState(false);
  const [counting, setCounting] = useState(false);

  if (session.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <span>{session.error instanceof ApiError ? session.error.message : "Impossible de charger la session."}</span>
      </Alert>
    );
  }
  if (!session.data) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Chargement…
      </div>
    );
  }
  const s = session.data;
  const counted = s.status !== "OPEN";
  const hasOut = s.methods.some((m) => m.paidOut);
  const hasTransfers = s.methods.some((m) => m.transfers);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon" aria-label="Retour aux sessions">
            <Link to="/ventes/sessions">
              <ArrowLeft />
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">{s.cashRegister.name}</h1>
              <SessionStatusBadge status={s.status} needsCount={s.needsCount} />
            </div>
            <p className="text-sm text-muted-foreground">
              Ouverte par {s.openedBy.fullName} le {formatDateTime(s.openedAt)}
              {s.closedBy && ` · clôturée par ${s.closedBy.fullName} le ${formatDateTime(s.closedAt)}`}
              {s.autoClosed && ` · clôturée automatiquement le ${formatDateTime(s.closedAt)}`}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link to={`/ventes/historique?session=${s.id}`}>
              <Receipt />
              Ventes de la session
            </Link>
          </Button>
          {/* Caisse d'un employé restée ouverte : l'administrateur peut la clôturer à sa place. */}
          {s.status === "OPEN" && isAdmin && s.openedBy.id !== me.user.id && (
            <Button onClick={() => setClosing(true)}>
              <Lock />
              Clôturer la caisse
            </Button>
          )}
          {s.needsCount && isAdmin && (
            <Button onClick={() => setCounting(true)}>
              <Calculator />
              Saisir le comptage
            </Button>
          )}
          {s.status === "CLOSED" && !s.needsCount && isAdmin && (
            <Button onClick={() => setValidating(true)}>
              <CheckCircle2 />
              Valider l'écart
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Ventes" value={String(s.salesCount)} />
        <Stat label="Chiffre d'affaires" value={formatGnf(s.salesTotal)} />
        <Stat label="Laissé à crédit" value={formatGnf(s.creditTotal)} />
        <Stat label="Écart total" value={s.differenceTotal === null ? "—" : s.differenceTotal === 0 ? "Aucun" : signed(s.differenceTotal)} danger={!!s.differenceTotal} />
      </div>

      <Card className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Mode de paiement</TableHead>
              <TableHead className="text-right">Fond</TableHead>
              <TableHead className="text-right">Encaissé</TableHead>
              {hasOut && <TableHead className="text-right">Sorties</TableHead>}
              {hasTransfers && <TableHead className="text-right">Transferts</TableHead>}
              <TableHead className="text-right">Attendu</TableHead>
              <TableHead className="text-right">Constaté</TableHead>
              <TableHead className="text-right">Écart</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {s.methods.map((m) => (
              <TableRow key={m.paymentMethodId}>
                <TableCell className="font-medium">{m.name}</TableCell>
                <TableCell className="text-right text-muted-foreground">{m.openingFloat ? formatGnf(m.openingFloat) : "—"}</TableCell>
                <TableCell className="text-right">{formatGnf(m.received)}</TableCell>
                {hasOut && <TableCell className="text-right text-muted-foreground">{m.paidOut ? `− ${formatGnf(m.paidOut)}` : "—"}</TableCell>}
                {hasTransfers && <TableCell className="text-right text-muted-foreground">{m.transfers ? signed(m.transfers) : "—"}</TableCell>}
                <TableCell className="text-right">{formatGnf(m.expected)}</TableCell>
                <TableCell className="text-right">{m.declared === null ? "—" : formatGnf(m.declared)}</TableCell>
                <TableCell className={cn("text-right", m.difference ? "font-medium text-destructive" : "text-muted-foreground")}>
                  {m.difference === null ? "—" : m.difference === 0 ? "Juste" : signed(m.difference)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      {!counted && <p className="text-sm text-muted-foreground">Session en cours : les montants constatés seront saisis à la clôture.</p>}
      {s.needsCount && (
        <Alert className="border-warning/40 bg-warning/10">
          <Clock className="text-amber-700" />
          <span>
            Caisse clôturée automatiquement à 23 h 55 sans comptage. L'administrateur doit compter le tiroir et les soldes, puis saisir les montants réels : l'écart
            éventuel sera justifié et la session validée.
          </span>
        </Alert>
      )}
      {(s.closingNote || s.validationNote) && (
        <Card className="space-y-2 p-5 text-sm">
          {s.closingNote && (
            <p>
              <span className="text-muted-foreground">Note de clôture :</span> {s.closingNote}
            </p>
          )}
          {s.validationNote && (
            <p>
              <span className="text-muted-foreground">
                Validation par {s.validatedBy?.fullName} le {formatDateTime(s.validatedAt)} :
              </span>{" "}
              {s.validationNote}
            </p>
          )}
        </Card>
      )}
      {closing && <CloseSessionDialog session={s} onClose={() => setClosing(false)} />}
      {counting && <CloseSessionDialog session={s} mode="count" onClose={() => setCounting(false)} />}
      {validating && <ValidateDialog id={s.id} difference={s.differenceTotal ?? 0} onClose={() => setValidating(false)} />}
    </div>
  );
}

function Stat({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <Card className="p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-xl font-bold", danger && "text-destructive")}>{value}</p>
    </Card>
  );
}

function ValidateDialog({ id, difference, onClose }: { id: string; difference: number; onClose: () => void }) {
  const { validate } = useSessionMutations();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && !validate.isPending && onClose()}>
      <DialogContent>
        <DialogTitle>Valider l'écart de caisse</DialogTitle>
        <DialogDescription>Écart de {signed(difference)}. Votre nom et votre note seront enregistrés avec la clôture.</DialogDescription>
        {error && (
          <Alert variant="destructive">
            <AlertCircle />
            <span>{error}</span>
          </Alert>
        )}
        <Field id="validate-note" label="Note (ex. décision prise)">
          <Input id="validate-note" value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={validate.isPending}>
            Annuler
          </Button>
          <Button
            disabled={validate.isPending}
            onClick={async () => {
              try {
                await validate.mutateAsync({ id, note: note.trim() || null });
                toast.success("Clôture validée.");
                onClose();
              } catch (err) {
                setError(err instanceof ApiError ? err.message : "Validation impossible.");
              }
            }}
          >
            {validate.isPending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
            Valider
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
