import { EXPENSE_ATTACHMENT_MAX_BYTES, EXPENSE_ATTACHMENT_TYPES, formatGnf } from "@micka/shared";
import { Ban, CheckCircle2, FileText, Loader2, Paperclip, Plus, Receipt, Upload, XCircle } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/form-section";
import { GnfInput } from "@/components/gnf-input";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-context";
import { ListToolbar } from "@/features/purchases/purchase-bits";
import { openFile } from "@/lib/api-files";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useExpense, useExpenseCategories, useExpenses, useFinanceActions, useFinanceMethods, type Expense } from "./api";
import { dateOnly, Empty, errorText, ExpenseStatusBadge, FormError, LoadError, Loading, MethodSelect, ReasonDialog, Summary, today, useFilters } from "./finance-bits";

const MAX_MB = EXPENSE_ATTACHMENT_MAX_BYTES / 1024 / 1024;

/** Contrôle du justificatif avant l'envoi (le serveur vérifie aussi le contenu réel du fichier). */
function attachmentError(file: File): string | null {
  if (!(EXPENSE_ATTACHMENT_TYPES as readonly string[]).includes(file.type)) return "Justificatif : photo (JPEG, PNG, WebP) ou PDF uniquement.";
  if (file.size > EXPENSE_ATTACHMENT_MAX_BYTES) return `Justificatif : ${MAX_MB} Mo au maximum.`;
  return null;
}

// ---------------------------------------------------------------------------
// Liste
// ---------------------------------------------------------------------------

export function ExpensesPage() {
  const { hasPermission } = useAuth();
  const filters = useFilters();
  const categories = useExpenseCategories();
  const methods = useFinanceMethods();
  const [creating, setCreating] = useState(false);
  const query = {
    q: filters.get("q"),
    from: filters.get("du"),
    to: filters.get("au"),
    status: filters.get("etat"),
    categoryId: filters.get("categorie"),
    paymentMethodId: filters.get("mode"),
    page: filters.page,
  };
  const expenses = useExpenses(query);
  const viewing = filters.get("voir");
  const ownOnly = !hasPermission("finance.view");

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {ownOnly ? "Vos dépenses. " : ""}Au-delà du seuil fixé dans les paramètres, une dépense attend d'être validée avant de sortir de la caisse ou du compte.
        </p>
        {hasPermission("finance.expense_create") && (
          <Button onClick={() => setCreating(true)}>
            <Plus />
            Nouvelle dépense
          </Button>
        )}
      </div>
      <ListToolbar
        placeholder="N° de dépense, description, catégorie…"
        filters={filters}
        query={query}
        canExport={hasPermission("finance.export")}
        exportPath="/finance/expenses/export"
        exportName="depenses.csv"
        extra={
          <>
            <NativeSelect value={query.status} onChange={(e) => filters.set("etat", e.target.value)} aria-label="État">
              <option value="">Tous les états</option>
              <option value="PENDING_APPROVAL">À valider</option>
              <option value="APPROVED">Payées</option>
              <option value="REJECTED">Rejetées</option>
              <option value="CANCELLED">Annulées</option>
            </NativeSelect>
            <NativeSelect value={query.categoryId} onChange={(e) => filters.set("categorie", e.target.value)} aria-label="Catégorie">
              <option value="">Toutes les catégories</option>
              {(categories.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
            <MethodSelect methods={methods.data ?? []} value={query.paymentMethodId} onChange={(v) => filters.set("mode", v)} placeholder="Tous les modes" />
          </>
        }
      />

      {expenses.data && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Summary label="Dépenses payées (selon les filtres)" value={formatGnf(expenses.data.summary.paid)} />
          <button type="button" className="text-left" onClick={() => filters.set("etat", "PENDING_APPROVAL")} disabled={expenses.data.summary.pendingCount === 0}>
            <Summary
              label="En attente de validation"
              value={`${expenses.data.summary.pendingCount} · ${formatGnf(expenses.data.summary.pendingTotal)}`}
              hint={expenses.data.summary.pendingCount ? "Cliquez pour les afficher." : undefined}
              tone={expenses.data.summary.pendingCount > 0}
            />
          </button>
        </div>
      )}

      {expenses.isError ? (
        <LoadError error={expenses.error} fallback="Impossible de charger les dépenses." />
      ) : !expenses.data ? (
        <Loading />
      ) : expenses.data.items.length === 0 ? (
        <Empty icon={<Receipt />} title="Aucune dépense" text="Enregistrez les frais de l'entreprise : loyer, électricité, carburant, transport…" />
      ) : (
        <>
          <Card className="hidden overflow-hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Dépense</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Catégorie</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                  <TableHead>État</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {expenses.data.items.map((e) => (
                  <TableRow key={e.id} className={cn("cursor-pointer", (e.status === "CANCELLED" || e.status === "REJECTED") && "opacity-60")} onClick={() => filters.set("voir", e.id)}>
                    <TableCell>
                      <span className="flex items-center gap-1.5 font-medium text-primary">
                        {e.number}
                        {e.attachment && <Paperclip className="size-3.5 text-muted-foreground" aria-label="Justificatif joint" />}
                      </span>
                      <span className="block max-w-xs truncate text-xs text-muted-foreground">{e.description}</span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{dateOnly(e.expenseDate)}</TableCell>
                    <TableCell>{e.category.name}</TableCell>
                    <TableCell>{e.method}</TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap">{formatGnf(e.amount)}</TableCell>
                    <TableCell>
                      <ExpenseStatusBadge status={e.status} label={e.statusLabel} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <div className="md:hidden">
            {expenses.data.items.map((e) => (
              <button key={e.id} type="button" className="block w-full text-left" onClick={() => filters.set("voir", e.id)}>
                <Card className={cn("mb-3 flex items-center justify-between gap-3 p-3", (e.status === "CANCELLED" || e.status === "REJECTED") && "opacity-60")}>
                  <div className="min-w-0">
                    <p className="font-medium">
                      {e.number} · {e.category.name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {dateOnly(e.expenseDate)} · {e.description}
                    </p>
                    <div className="mt-1">
                      <ExpenseStatusBadge status={e.status} label={e.statusLabel} />
                    </div>
                  </div>
                  <p className="font-semibold whitespace-nowrap">{formatGnf(e.amount)}</p>
                </Card>
              </button>
            ))}
          </div>
          <Pagination page={expenses.data.page} pageCount={expenses.data.pageCount} total={expenses.data.total} onPageChange={(p) => filters.set("page", String(p))} noun="dépense" />
        </>
      )}

      {creating && <ExpenseFormDialog onClose={() => setCreating(false)} onCreated={(e) => filters.set("voir", e.id)} />}
      {viewing && <ExpenseDetailDialog id={viewing} onClose={() => filters.setMany({ voir: "", page: String(filters.page) })} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Saisie
// ---------------------------------------------------------------------------

function ExpenseFormDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (e: Expense) => void }) {
  const categories = useExpenseCategories();
  const methods = useFinanceMethods();
  const { createExpense, attach } = useFinanceActions();
  const [categoryId, setCategoryId] = useState("");
  const [methodId, setMethodId] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [expenseDate, setExpenseDate] = useState(today());
  const [description, setDescription] = useState("");
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = (categories.data ?? []).filter((c) => c.isActive);
  const method = (methods.data ?? []).find((m) => m.id === methodId);
  const pending = createExpense.isPending || attach.isPending;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!categoryId) return setError("Choisissez la catégorie.");
    if (!method) return setError("Choisissez le mode de paiement.");
    if (amount === null || amount <= 0) return setError("Saisissez le montant.");
    if (!description.trim()) return setError("Décrivez la dépense.");
    if (expenseDate > today()) return setError("La date de la dépense ne peut pas être dans le futur.");
    if (method.requiresReference && !reference.trim()) return setError(`Indiquez la référence de la transaction ${method.name}.`);
    if (file && attachmentError(file)) return setError(attachmentError(file));
    let created: Expense;
    try {
      created = await createExpense.mutateAsync({ categoryId, paymentMethodId: method.id, amount, description: description.trim(), expenseDate, reference: reference.trim() || null });
    } catch (err) {
      return setError(errorText(err, "Enregistrement impossible."));
    }
    if (file) {
      try {
        await attach.mutateAsync({ id: created.id, file });
      } catch (err) {
        toast.error(`Dépense enregistrée, mais le justificatif n'a pas pu être joint : ${errorText(err, "envoi impossible")}. Réessayez depuis la fiche.`);
      }
    }
    toast.success(
      created.status === "PENDING_APPROVAL"
        ? `Dépense ${created.number} enregistrée : elle attend d'être validée.`
        : `Dépense ${created.number} payée${created.cashRegister ? ` depuis la caisse « ${created.cashRegister} »` : ` (${created.method})`}.`,
    );
    onCreated(created);
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto">
        <DialogTitle>Nouvelle dépense</DialogTitle>
        <DialogDescription>Si votre caisse est ouverte et que la dépense est payée en espèces, l'argent sort de cette caisse.</DialogDescription>
        {categories.isError || methods.isError ? (
          <LoadError error={categories.error ?? methods.error} fallback="Impossible de charger le formulaire." />
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <FormError error={error} />
            {categories.data && active.length === 0 && (
              <FormError error="Aucune catégorie de dépense active : demandez à un responsable d'en créer (onglet « Catégories de dépenses »)." />
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="exp-cat" label="Catégorie">
                <NativeSelect id="exp-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">Choisir…</option>
                  {active.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="exp-date" label="Date">
                <Input id="exp-date" type="date" value={expenseDate} max={today()} onChange={(e) => setExpenseDate(e.target.value)} />
              </Field>
            </div>
            <Field id="exp-desc" label="Description">
              <Input id="exp-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="Ex. gasoil pour le groupe électrogène" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="exp-amount" label="Montant">
                <GnfInput id="exp-amount" value={amount} onChange={setAmount} />
              </Field>
              <Field id="exp-method" label="Payée par">
                <MethodSelect id="exp-method" methods={methods.data ?? []} value={methodId} onChange={setMethodId} placeholder="Choisir…" />
              </Field>
            </div>
            <Field id="exp-ref" label={method?.requiresReference ? "Référence de la transaction" : "Référence (facultatif)"}>
              <Input id="exp-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} />
            </Field>
            <Field id="exp-file" label="Justificatif (facultatif)" hint={`Photo du reçu ou PDF, ${MAX_MB} Mo au maximum.`}>
              <Input id="exp-file" type="file" accept={EXPENSE_ATTACHMENT_TYPES.join(",")} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
                Annuler
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="animate-spin" />}
                Enregistrer
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Fiche : justificatif, validation, rejet, annulation
// ---------------------------------------------------------------------------

function ExpenseDetailDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const expense = useExpense(id);
  const { approveExpense, rejectExpense, cancelExpense, attach } = useFinanceActions();
  const [action, setAction] = useState<"reject" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const e = expense.data;

  async function approve() {
    if (!e) return;
    setError(null);
    try {
      const done = await approveExpense.mutateAsync(e.id);
      toast.success(`Dépense ${done.number} validée et payée${done.cashRegister ? ` depuis la caisse « ${done.cashRegister} »` : ""}.`);
    } catch (err) {
      setError(errorText(err, "Validation impossible."));
    }
  }

  async function upload(file: File | undefined) {
    if (!e || !file) return;
    setError(null);
    const invalid = attachmentError(file);
    if (invalid) return setError(invalid);
    try {
      await attach.mutateAsync({ id: e.id, file });
      toast.success("Justificatif joint.");
    } catch (err) {
      setError(errorText(err, "Envoi du justificatif impossible."));
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function view() {
    if (!e) return;
    try {
      await openFile(`/finance/expenses/${e.id}/attachment`);
    } catch (err) {
      toast.error(errorText(err, "Ouverture du justificatif impossible."));
    }
  }

  return (
    <>
      <Dialog open={!action} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[94vh] overflow-y-auto">
          {expense.isError ? (
            <>
              <DialogTitle>Dépense</DialogTitle>
              <LoadError error={expense.error} fallback="Impossible de charger la dépense." />
            </>
          ) : !e ? (
            <>
              <DialogTitle>Dépense</DialogTitle>
              <div className="flex justify-center py-8">
                <Loader2 className="size-6 animate-spin text-muted-foreground" />
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 pr-8">
                <DialogTitle>Dépense {e.number}</DialogTitle>
                <ExpenseStatusBadge status={e.status} label={e.statusLabel} />
              </div>
              <DialogDescription>{e.description}</DialogDescription>
              <FormError error={error} />
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-muted-foreground">Montant</dt>
                <dd className="text-right text-lg font-bold">{formatGnf(e.amount)}</dd>
                <dt className="text-muted-foreground">Catégorie</dt>
                <dd className="text-right">{e.category.name}</dd>
                <dt className="text-muted-foreground">Date</dt>
                <dd className="text-right">{dateOnly(e.expenseDate)}</dd>
                <dt className="text-muted-foreground">Payée par</dt>
                <dd className="text-right">
                  {e.method}
                  {e.reference && <span className="block text-xs text-muted-foreground">réf. {e.reference}</span>}
                </dd>
                {e.cashRegister && (
                  <>
                    <dt className="text-muted-foreground">Caisse</dt>
                    <dd className="text-right">{e.cashRegister}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">Saisie</dt>
                <dd className="text-right">
                  {e.createdBy}
                  <span className="block text-xs text-muted-foreground">{formatDateTime(e.createdAt)}</span>
                </dd>
                {e.decision && (
                  <>
                    <dt className="text-muted-foreground">{e.status === "REJECTED" ? "Rejetée par" : "Validée par"}</dt>
                    <dd className="text-right">
                      {e.decision.by}
                      {e.decision.at && <span className="block text-xs text-muted-foreground">{formatDateTime(e.decision.at)}</span>}
                      {e.decision.reason && <span className="block text-xs text-muted-foreground">Motif : {e.decision.reason}</span>}
                    </dd>
                  </>
                )}
                {e.cancellation && (
                  <>
                    <dt className="text-muted-foreground">Annulée par</dt>
                    <dd className="text-right">
                      {e.cancellation.by}
                      <span className="block text-xs text-muted-foreground">{formatDateTime(e.cancellation.at)}</span>
                      {e.cancellation.reason && <span className="block text-xs text-muted-foreground">Motif : {e.cancellation.reason}</span>}
                    </dd>
                  </>
                )}
              </dl>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                {e.attachment ? (
                  <button type="button" onClick={view} className="flex min-w-0 items-center gap-2 text-primary hover:underline">
                    <FileText className="size-4 shrink-0" />
                    <span className="truncate">{e.attachment.fileName}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">({Math.max(1, Math.round(e.attachment.size / 1024))} Ko)</span>
                  </button>
                ) : (
                  <span className="text-muted-foreground">Aucun justificatif</span>
                )}
                {e.canAttach && (
                  <>
                    <input ref={fileInput} type="file" className="hidden" accept={EXPENSE_ATTACHMENT_TYPES.join(",")} onChange={(ev) => upload(ev.target.files?.[0])} />
                    <Button size="sm" variant="outline" onClick={() => fileInput.current?.click()} disabled={attach.isPending}>
                      {attach.isPending ? <Loader2 className="animate-spin" /> : <Upload />}
                      {e.attachment ? "Remplacer" : "Joindre"}
                    </Button>
                  </>
                )}
              </div>

              {(e.canApprove || e.canCancel) && (
                <div className="flex flex-wrap justify-end gap-2">
                  {e.canCancel && (
                    <Button variant="outline" onClick={() => setAction("cancel")}>
                      <Ban />
                      Annuler la dépense
                    </Button>
                  )}
                  {e.canApprove && (
                    <>
                      <Button variant="outline" onClick={() => setAction("reject")}>
                        <XCircle />
                        Rejeter
                      </Button>
                      <Button onClick={approve} disabled={approveExpense.isPending}>
                        {approveExpense.isPending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
                        Valider et payer
                      </Button>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {e && action === "reject" && (
        <ReasonDialog
          title={`Rejeter la dépense ${e.number}`}
          description="La dépense ne sera pas payée. Le motif est communiqué à la personne qui l'a saisie."
          confirmLabel="Rejeter"
          destructive
          placeholder="Ex. pas prévu au budget"
          onConfirm={async (reason) => {
            await rejectExpense.mutateAsync({ id: e.id, reason });
            toast.success(`Dépense ${e.number} rejetée.`);
          }}
          onClose={() => setAction(null)}
        />
      )}
      {e && action === "cancel" && (
        <ReasonDialog
          title={`Annuler la dépense ${e.number}`}
          description={
            e.status === "APPROVED"
              ? `${formatGnf(e.amount)} reviennent sur « ${e.method} »${e.cashRegister ? ` (caisse « ${e.cashRegister} »)` : ""}. La dépense reste visible, marquée annulée.`
              : "La dépense ne sera pas payée. Elle reste visible, marquée annulée."
          }
          confirmLabel="Annuler la dépense"
          destructive
          placeholder="Ex. saisie en double"
          onConfirm={async (reason) => {
            await cancelExpense.mutateAsync({ id: e.id, reason });
            toast.success(`Dépense ${e.number} annulée.`);
          }}
          onClose={() => setAction(null)}
        />
      )}
    </>
  );
}
