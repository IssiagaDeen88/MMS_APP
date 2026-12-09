import { formatGnf, SERVICE_ORDER_STATUS_LABELS, type ServiceOrderStatus } from "@micka/shared";
import { AlertCircle, ArrowLeft, Ban, CheckCircle2, FileText, History, Loader2, Pencil, Plus, Printer, Receipt, Search, UserCheck, Wallet, Wrench } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Field } from "@/components/form-section";
import { GnfInput } from "@/components/gnf-input";
import { Pagination } from "@/components/pagination";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-context";
import { allocationLabel, type ReceiptDoc } from "@/features/sales/api";
import { NoSessionAlert, printDocument, useActiveMethods } from "@/features/sales/sale-actions";
import { formatDateTime } from "@/lib/format";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { cn } from "@/lib/utils";
import { useAssignees, useServiceOrder, useServiceOrderActions, useServiceOrders, useServices, type ServiceOrder } from "./api";
import { CustomerPicker, dateOnly, errorText, printServiceOrder, ServiceStatusBadge, STATUS_ACTIONS, today } from "./service-bits";

// ---------------------------------------------------------------------------
// Liste
// ---------------------------------------------------------------------------

export function ServiceOrdersPage() {
  const { hasPermission } = useAuth();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [creating, setCreating] = useState(false);
  const q = useDebouncedValue(search.trim());
  const get = (k: string) => params.get(k) ?? "";
  const filters = {
    q,
    status: get("statut"),
    state: get("vue"),
    assignedToId: get("employe"),
    customerId: get("client"),
    from: get("du"),
    to: get("au"),
    page: Number(params.get("page") ?? 1),
  };
  const orders = useServiceOrders(filters);
  const assignees = useAssignees();

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next, { replace: true });
  }
  useEffect(() => {
    if (q !== get("q")) setFilter("q", q);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seule la saisie différée déclenche la recherche
  }, [q]);

  const s = orders.data?.summary;
  const chip = (label: string, count: number | undefined, key: string, value: string, tone?: boolean) => (
    <button
      type="button"
      onClick={() => setFilter(key, get(key) === value ? "" : value)}
      className={cn(
        "rounded-lg border bg-card p-3 text-left transition-colors hover:bg-accent",
        get(key) === value && "border-primary ring-1 ring-primary",
      )}
    >
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-xl font-bold", tone && count ? "text-destructive" : "")}>{count ?? "…"}</p>
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">Demandes des clients, attribution aux employés et suivi jusqu'à la livraison.</p>
        {hasPermission("services.create") && (
          <Button onClick={() => setCreating(true)}>
            <Plus />
            Nouvelle prestation
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {chip("En attente", s?.pending, "statut", "PENDING")}
        {chip("En cours", s?.inProgress, "statut", "IN_PROGRESS")}
        {chip("Terminées, à livrer", s?.done, "statut", "DONE")}
        {chip("En retard", s?.late, "vue", "late", true)}
      </div>

      <div className="flex flex-col gap-3 2xl:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" className="pl-9" placeholder="N°, client, service ou description…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:*:min-w-40 sm:*:flex-1">
          <NativeSelect value={get("statut")} onChange={(e) => setFilter("statut", e.target.value)} aria-label="Statut">
            <option value="">Tous les statuts</option>
            {(Object.keys(SERVICE_ORDER_STATUS_LABELS) as ServiceOrderStatus[]).map((st) => (
              <option key={st} value={st}>
                {SERVICE_ORDER_STATUS_LABELS[st]}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect value={get("vue")} onChange={(e) => setFilter("vue", e.target.value)} aria-label="Vue">
            <option value="">Toutes</option>
            <option value="open">Non livrées</option>
            <option value="late">En retard</option>
            <option value="unpaid">Avec un reste dû</option>
          </NativeSelect>
          <NativeSelect value={get("employe")} onChange={(e) => setFilter("employe", e.target.value)} aria-label="Employé">
            <option value="">Tous les employés</option>
            <option value="me">Mes prestations</option>
            <option value="none">Non attribuées</option>
            {assignees.data?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </NativeSelect>
          <Input type="date" aria-label="Du" value={get("du")} onChange={(e) => setFilter("du", e.target.value)} />
          <Input type="date" aria-label="Au" value={get("au")} onChange={(e) => setFilter("au", e.target.value)} />
        </div>
      </div>
      {get("client") && (
        <p className="text-sm text-muted-foreground">
          Prestations d'un client ·{" "}
          <button type="button" className="text-primary underline" onClick={() => setFilter("client", "")}>
            voir toutes les prestations
          </button>
        </p>
      )}

      {orders.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{errorText(orders.error, "Impossible de charger les prestations.")}</span>
        </Alert>
      ) : !orders.data ? (
        <Card className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" /> Chargement…
        </Card>
      ) : orders.data.items.length === 0 ? (
        <Card className="flex flex-col items-center py-16 text-center">
          <Wrench className="size-10 text-muted-foreground" />
          <p className="mt-3 font-medium">Aucune prestation</p>
          <p className="max-w-md text-sm text-muted-foreground">Enregistrez la demande d'un client : réparation, impression, transfert, installation…</p>
        </Card>
      ) : (
        <>
          <Card className="hidden overflow-hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Prestation</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Employé</TableHead>
                  <TableHead>Promise le</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Statut</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.data.items.map((o) => (
                  <TableRow key={o.id} className={o.status === "CANCELLED" ? "opacity-60" : undefined}>
                    <TableCell>
                      <Link to={`/services/prestations/${o.id}`} className="font-medium text-primary hover:underline">
                        {o.number}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{o.service.name}</span>
                      {o.description && <span className="block max-w-xs truncate text-xs text-muted-foreground">{o.description}</span>}
                    </TableCell>
                    <TableCell>{o.customer?.name ?? <span className="text-muted-foreground">Client de passage</span>}</TableCell>
                    <TableCell className={cn(!o.assignedTo && "text-muted-foreground")}>{o.assignedTo?.fullName ?? "Non attribuée"}</TableCell>
                    <TableCell className={cn("whitespace-nowrap", o.late ? "font-medium text-destructive" : "text-muted-foreground")}>{dateOnly(o.dueAt)}</TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap">
                      {formatGnf(o.total)}
                      {o.due > 0 && <span className="block text-xs font-normal text-destructive">reste {formatGnf(o.due)}</span>}
                    </TableCell>
                    <TableCell>
                      <ServiceStatusBadge status={o.status} label={o.statusLabel} late={o.late} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <div className="md:hidden">
            {orders.data.items.map((o) => (
              <Link key={o.id} to={`/services/prestations/${o.id}`}>
                <Card className={cn("mb-3 flex items-center justify-between gap-3 p-3", o.status === "CANCELLED" && "opacity-60")}>
                  <div className="min-w-0">
                    <p className="font-medium">
                      {o.number} · {o.service.name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {o.customer?.name ?? "Client de passage"} · {o.assignedTo?.fullName ?? "non attribuée"}
                    </p>
                    <div className="mt-1">
                      <ServiceStatusBadge status={o.status} label={o.statusLabel} late={o.late} />
                    </div>
                  </div>
                  <p className="text-right font-semibold whitespace-nowrap">
                    {formatGnf(o.total)}
                    {o.due > 0 && <span className="block text-xs font-normal text-destructive">reste {formatGnf(o.due)}</span>}
                  </p>
                </Card>
              </Link>
            ))}
          </div>
          <Pagination page={orders.data.page} pageCount={orders.data.pageCount} total={orders.data.total} onPageChange={(p) => setFilter("page", String(p))} noun="prestation" />
        </>
      )}

      {creating && <NewServiceOrderDialog onClose={() => setCreating(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Nouvelle prestation
// ---------------------------------------------------------------------------

export function NewServiceOrderDialog({ customer: preset, onClose }: { customer?: { id: string; name: string }; onClose: () => void }) {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const services = useServices();
  const assignees = useAssignees();
  const { create } = useServiceOrderActions();
  const [serviceId, setServiceId] = useState("");
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(preset ?? null);
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState<number | null>(null);
  const [discount, setDiscount] = useState<number | null>(0);
  const [dueAt, setDueAt] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const service = services.data?.find((s) => s.id === serviceId);
  const total = (price ?? 0) - (discount ?? 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!service) return setError("Choisissez le service demandé.");
    if (price === null) return setError("Indiquez le prix convenu.");
    if ((discount ?? 0) > price) return setError("La remise ne peut pas dépasser le prix.");
    try {
      const order = await create.mutateAsync({
        serviceId: service.id,
        customerId: customer?.id ?? null,
        description: description.trim() || null,
        price,
        discount: discount ?? 0,
        dueAt: dueAt || null,
        ...(assignedToId && { assignedToId }),
      });
      toast.success(`Prestation ${order.number} enregistrée.`);
      onClose();
      navigate(`/services/prestations/${order.id}`);
    } catch (err) {
      setError(errorText(err, "Enregistrement impossible."));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !create.isPending && onClose()}>
      <DialogContent className="max-h-[94vh] max-w-xl overflow-y-auto">
        <DialogTitle>Nouvelle prestation</DialogTitle>
        <DialogDescription>Une fiche numérotée est créée ; un bon peut être remis au client.</DialogDescription>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{error}</span>
            </Alert>
          )}
          <Field id="so-service" label="Service demandé" hint={services.data?.length === 0 ? "Aucun service au catalogue : ajoutez-en dans « Catalogue & tarifs »." : undefined}>
            <NativeSelect
              id="so-service"
              value={serviceId}
              onChange={(e) => {
                setServiceId(e.target.value);
                const s = services.data?.find((x) => x.id === e.target.value);
                if (s) setPrice(s.price);
              }}
            >
              <option value="">Choisir…</option>
              {services.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {formatGnf(s.price)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="so-customer" label="Client">
            {preset ? <Input id="so-customer" value={preset.name} disabled /> : <CustomerPicker id="so-customer" value={customer} onChange={setCustomer} />}
          </Field>
          <Field id="so-desc" label="Besoin du client (facultatif)">
            <textarea
              id="so-desc"
              rows={3}
              className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex. écran Samsung A12 cassé, coque fournie"
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field id="so-price" label="Prix convenu">
              <GnfInput id="so-price" value={price} onChange={setPrice} />
            </Field>
            <Field id="so-discount" label="Remise">
              <GnfInput id="so-discount" value={discount} onChange={setDiscount} />
            </Field>
            <Field id="so-due" label="Promise le (facultatif)">
              <Input id="so-due" type="date" min={today()} value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
            </Field>
          </div>
          {hasPermission("services.assign") && (
            <Field id="so-assign" label="Attribuer à (facultatif)">
              <NativeSelect id="so-assign" value={assignedToId} onChange={(e) => setAssignedToId(e.target.value)}>
                <option value="">Plus tard</option>
                {assignees.data?.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          <p className="flex justify-between rounded-lg bg-muted/50 p-3 text-sm font-semibold">
            <span>Total à payer</span>
            <span>{formatGnf(Math.max(0, total))}</span>
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={create.isPending}>
              Annuler
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? <Loader2 className="animate-spin" /> : <Plus />}
              Enregistrer
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Fiche d'une prestation
// ---------------------------------------------------------------------------

type DialogKind = "status" | "assign" | "edit" | "pay" | "cancel";

export function ServiceOrderDetailPage() {
  const { id = "" } = useParams();
  const order = useServiceOrder(id);
  const [dialog, setDialog] = useState<{ kind: DialogKind; status?: ServiceOrderStatus } | null>(null);

  if (order.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <span>{errorText(order.error, "Impossible de charger la prestation.")}</span>
      </Alert>
    );
  }
  if (!order.data) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Chargement…
      </div>
    );
  }
  const o = order.data;
  const close = () => setDialog(null);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon" aria-label="Retour aux prestations">
            <Link to="/services">
              <ArrowLeft />
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">
                {o.number} · {o.service.name}
              </h1>
              <ServiceStatusBadge status={o.status} label={o.statusLabel} late={o.late} />
            </div>
            <p className="text-sm text-muted-foreground">
              Enregistrée le {formatDateTime(o.createdAt)} par {o.createdBy}
              {o.service.category && ` · ${o.service.category}`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {o.nextStatuses.map((st) => (
            <Button key={st} variant={st === "PENDING" || (st === "IN_PROGRESS" && o.status === "DONE") ? "outline" : "default"} onClick={() => setDialog({ kind: "status", status: st })}>
              {st === "DELIVERED" ? <CheckCircle2 /> : <Wrench />}
              {st === "IN_PROGRESS" && o.status === "DONE" ? "Reprendre le travail" : STATUS_ACTIONS[st]}
            </Button>
          ))}
          {o.canPay && (
            <Button variant="outline" onClick={() => setDialog({ kind: "pay" })}>
              <Wallet />
              Encaisser
            </Button>
          )}
          {o.canAssign && (
            <Button variant="outline" onClick={() => setDialog({ kind: "assign" })}>
              <UserCheck />
              {o.assignedTo ? "Réattribuer" : "Attribuer"}
            </Button>
          )}
          {o.canEdit && (
            <Button variant="outline" onClick={() => setDialog({ kind: "edit" })}>
              <Pencil />
              Modifier
            </Button>
          )}
          {o.canCancel && (
            <Button variant="outline" className="text-destructive" onClick={() => setDialog({ kind: "cancel" })}>
              <Ban />
              Annuler
            </Button>
          )}
          <Button variant="outline" onClick={() => printServiceOrder(o.id)}>
            <Printer />
            Bon
          </Button>
        </div>
      </div>

      {o.sale && (
        <Alert>
          <Receipt />
          <span>
            Vendue en caisse et réglée par la facture{" "}
            <Link to={`/ventes/${o.sale.id}`} className="font-medium text-primary hover:underline">
              {o.sale.number}
            </Link>
            . Prix, client et annulation se gèrent sur la vente (annulation ou retour).
          </span>
        </Alert>
      )}
      {o.cancellation && (
        <Alert variant="destructive">
          <Ban />
          <span>
            Prestation annulée le {formatDateTime(o.cancellation.at)} par {o.cancellation.by} : {o.cancellation.reason}.
          </span>
        </Alert>
      )}
      {o.creditAmount > 0 && (
        <Alert>
          <Wallet />
          <span>
            Livrée avec {formatGnf(o.creditAmount)} à crédit : ce montant a été ajouté à la créance de {o.customer?.name}.
            {o.due > 0 ? ` Il reste ${formatGnf(o.due)} à régler.` : " Il est entièrement réglé."}
          </span>
        </Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          <Card className="p-5 text-sm">
            <h2 className="mb-3 font-semibold">Demande</h2>
            <p className={cn("whitespace-pre-line", !o.description && "text-muted-foreground")}>{o.description || "Aucune description."}</p>
            <dl className="mt-4 grid gap-3 sm:grid-cols-3">
              <div>
                <dt className="text-xs text-muted-foreground">Client</dt>
                <dd>
                  {o.customer ? (
                    <Link to={`/clients/${o.customer.id}`} className="font-medium text-primary hover:underline">
                      {o.customer.name}
                    </Link>
                  ) : (
                    "Client de passage"
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Attribuée à</dt>
                <dd className={cn(!o.assignedTo && "text-muted-foreground")}>{o.assignedTo?.fullName ?? "Personne"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Promise le</dt>
                <dd className={cn(o.late && "font-medium text-destructive")}>{dateOnly(o.dueAt)}</dd>
              </div>
            </dl>
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 flex items-center gap-2 font-semibold">
              <History className="size-4 text-primary" />
              Historique des statuts
            </h2>
            <ol className="relative space-y-4 border-l pl-5 text-sm">
              {o.history.map((h) => (
                <li key={h.id}>
                  <span className="absolute -left-1.5 mt-1.5 size-3 rounded-full border-2 border-card bg-primary" />
                  <p className="font-medium">{h.toLabel}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(h.at)} · {h.by}
                  </p>
                  {h.note && <p className="text-muted-foreground">{h.note}</p>}
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="space-y-1.5 p-5 text-sm">
            <div className="flex justify-between">
              <span>Prix</span>
              <span>{formatGnf(o.price)}</span>
            </div>
            {o.discount > 0 && (
              <div className="flex justify-between">
                <span>Remise</span>
                <span>−{formatGnf(o.discount)}</span>
              </div>
            )}
            <div className="flex justify-between border-t pt-2 text-base font-bold">
              <span>Total</span>
              <span>{formatGnf(o.total)}</span>
            </div>
            <div className="flex justify-between">
              <span>Payé</span>
              <span>{formatGnf(o.paidAmount)}</span>
            </div>
            {o.due > 0 && (
              <div className="flex justify-between font-semibold text-destructive">
                <span>Reste à payer</span>
                <span>{formatGnf(o.due)}</span>
              </div>
            )}
          </Card>
          <Card className="p-5 text-sm">
            <h2 className="mb-3 font-semibold">Paiements</h2>
            {o.payments.length === 0 ? (
              <p className="text-muted-foreground">Aucun acompte pour l'instant.</p>
            ) : (
              <ul className="space-y-2.5">
                {o.payments.map((p) => (
                  <li key={p.id} className={cn("flex justify-between gap-3", p.cancelled && "text-muted-foreground line-through")}>
                    <span>
                      {p.type === "refund" && <span className="font-medium">Remboursement · </span>}
                      {p.method}
                      <span className="block text-xs text-muted-foreground">
                        {formatDateTime(p.createdAt)} · {p.by}
                        {p.receiptNumber && ` · reçu ${p.receiptNumber}`}
                        {p.reference && ` · réf. ${p.reference}`}
                      </span>
                    </span>
                    <span className="flex items-start gap-1 font-medium whitespace-nowrap">
                      {formatGnf(p.amount)}
                      {p.receiptNumber && (
                        <button type="button" className="text-muted-foreground hover:text-foreground" aria-label="Imprimer le reçu" onClick={() => printDocument("recu", p.id, "ticket")}>
                          <Printer className="size-3.5" />
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {dialog?.kind === "status" && dialog.status && <StatusDialog order={o} status={dialog.status} onClose={close} onPay={() => setDialog({ kind: "pay" })} />}
      {dialog?.kind === "assign" && <AssignDialog order={o} onClose={close} />}
      {dialog?.kind === "edit" && <EditDialog order={o} onClose={close} />}
      {dialog?.kind === "pay" && <PayDialog order={o} onClose={close} />}
      {dialog?.kind === "cancel" && <CancelDialog order={o} onClose={close} />}
    </div>
  );
}

function ErrorBox({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertCircle />
      <span>{error}</span>
    </Alert>
  );
}

function StatusDialog({ order: o, status, onClose, onPay }: { order: ServiceOrder; status: ServiceOrderStatus; onClose: () => void; onPay: () => void }) {
  const { status: change } = useServiceOrderActions();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const delivering = status === "DELIVERED";
  const blocked = delivering && o.due > 0 && !o.canDeliverOnCredit;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await change.mutateAsync({ id: o.id, status, note: note.trim() || null });
      toast.success(`${o.number} : ${SERVICE_ORDER_STATUS_LABELS[status].toLowerCase()}.`);
      onClose();
    } catch (err) {
      setError(errorText(err, "Changement de statut impossible."));
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !change.isPending && onClose()}>
      <DialogContent>
        <DialogTitle>
          {STATUS_ACTIONS[status]} · {o.number}
        </DialogTitle>
        <DialogDescription>
          {delivering
            ? o.due > 0
              ? `Il reste ${formatGnf(o.due)} à payer.`
              : "La prestation est entièrement payée : elle peut être remise au client."
            : `Le statut passe à « ${SERVICE_ORDER_STATUS_LABELS[status]} ». Le changement est enregistré dans l'historique.`}
        </DialogDescription>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <ErrorBox error={error} />
          {delivering && o.due > 0 && (
            <Alert variant={blocked ? "destructive" : "default"}>
              <Wallet />
              <span>
                {blocked
                  ? o.customer
                    ? "Vous n'avez pas le droit de livrer à crédit : encaissez d'abord le solde."
                    : "Client de passage : encaissez d'abord le solde."
                  : `Les ${formatGnf(o.due)} restants seront ajoutés à la créance de ${o.customer?.name} (dans la limite de son plafond). Vous pouvez aussi encaisser le solde maintenant.`}
              </span>
            </Alert>
          )}
          <Field id="status-note" label="Note (facultatif)">
            <Input id="status-note" autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder={delivering ? "Ex. remis à M. Bah en personne" : "Ex. pièce commandée"} />
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={change.isPending}>
              Retour
            </Button>
            {delivering && o.due > 0 && o.canPay && (
              <Button type="button" variant={blocked ? "default" : "outline"} onClick={onPay} disabled={change.isPending}>
                <Wallet />
                Encaisser le solde
              </Button>
            )}
            {!blocked && (
              <Button type="submit" disabled={change.isPending}>
                {change.isPending && <Loader2 className="animate-spin" />}
                {delivering && o.due > 0 ? "Livrer à crédit" : STATUS_ACTIONS[status]}
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AssignDialog({ order: o, onClose }: { order: ServiceOrder; onClose: () => void }) {
  const assignees = useAssignees();
  const { assign } = useServiceOrderActions();
  const [userId, setUserId] = useState(o.assignedTo?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await assign.mutateAsync({ id: o.id, assignedToId: userId || null });
      toast.success("Attribution enregistrée.");
      onClose();
    } catch (err) {
      setError(errorText(err, "Attribution impossible."));
    }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && !assign.isPending && onClose()}>
      <DialogContent>
        <DialogTitle>Attribuer {o.number}</DialogTitle>
        <DialogDescription>L'employé retrouve la prestation dans « Mes prestations ».</DialogDescription>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <ErrorBox error={error} />
          <Field id="assignee" label="Employé">
            <NativeSelect id="assignee" value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="">Personne</option>
              {assignees.data?.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={assign.isPending}>
              Annuler
            </Button>
            <Button type="submit" disabled={assign.isPending}>
              {assign.isPending && <Loader2 className="animate-spin" />}
              Enregistrer
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({ order: o, onClose }: { order: ServiceOrder; onClose: () => void }) {
  const { update } = useServiceOrderActions();
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(o.customer);
  const [description, setDescription] = useState(o.description ?? "");
  const [price, setPrice] = useState<number | null>(o.price);
  const [discount, setDiscount] = useState<number | null>(o.discount);
  const [dueAt, setDueAt] = useState(o.dueAt?.slice(0, 10) ?? "");
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (price === null) return setError("Indiquez le prix.");
    try {
      await update.mutateAsync({
        id: o.id,
        description: description.trim() || null,
        dueAt: dueAt || null,
        // Prestation vendue en caisse : prix, remise et client suivent la facture.
        ...(o.canEditPrice && { customerId: customer?.id ?? null, price, discount: discount ?? 0 }),
      });
      toast.success("Prestation mise à jour.");
      onClose();
    } catch (err) {
      setError(errorText(err, "Modification impossible."));
    }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && !update.isPending && onClose()}>
      <DialogContent className="max-h-[94vh] max-w-xl overflow-y-auto">
        <DialogTitle>Modifier {o.number}</DialogTitle>
        <DialogDescription>
          {o.sale
            ? `Vendue sur la facture ${o.sale.number} : seuls le besoin du client et la date promise se modifient ici.`
            : o.paidAmount > 0
              ? `${formatGnf(o.paidAmount)} déjà versés : le total ne peut pas descendre en dessous.`
              : "Possible jusqu'à la livraison."}
        </DialogDescription>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <ErrorBox error={error} />
          {o.canEditPrice && (
            <Field id="edit-customer" label="Client">
              <CustomerPicker id="edit-customer" value={customer} onChange={setCustomer} />
            </Field>
          )}
          <Field id="edit-desc" label="Besoin du client">
            <textarea
              id="edit-desc"
              rows={3}
              className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            {o.canEditPrice && (
              <>
                <Field id="edit-price" label="Prix">
                  <GnfInput id="edit-price" value={price} onChange={setPrice} />
                </Field>
                <Field id="edit-discount" label="Remise">
                  <GnfInput id="edit-discount" value={discount} onChange={setDiscount} />
                </Field>
              </>
            )}
            <Field id="edit-due" label="Promise le">
              <Input id="edit-due" type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={update.isPending}>
              Annuler
            </Button>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending && <Loader2 className="animate-spin" />}
              Enregistrer
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PayDialog({ order: o, onClose }: { order: ServiceOrder; onClose: () => void }) {
  const { pay } = useServiceOrderActions();
  const methods = useActiveMethods();
  const [amount, setAmount] = useState<number | null>(o.due);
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
    if (amount === null || amount <= 0) return setError("Saisissez le montant payé.");
    if (amount > o.due) return setError(`Reste à payer ${formatGnf(o.due)} : le paiement ne peut pas dépasser ce montant.`);
    if (method.requiresReference && !reference.trim()) return setError(`Indiquez la référence de la transaction ${method.name}.`);
    if (method.kind === "CASH" && tendered !== null && tendered < amount) return setError("Le montant remis est inférieur au montant payé.");
    try {
      setReceipt(
        await pay.mutateAsync({
          id: o.id,
          amount,
          paymentMethodId: method.paymentMethodId,
          ...(method.kind === "CASH" && tendered !== null && { tendered }),
          reference: reference.trim() || null,
        }),
      );
    } catch (err) {
      setError(errorText(err, "Encaissement impossible."));
    }
  }

  if (receipt) {
    return (
      <Dialog open onOpenChange={(v) => !v && onClose()}>
        <DialogContent>
          <div className="flex flex-col items-center gap-2 pt-2 text-center">
            <CheckCircle2 className="size-12 text-success" />
            <DialogTitle className="text-xl">Paiement enregistré</DialogTitle>
            <DialogDescription>
              Reçu <strong className="text-foreground">{receipt.number}</strong> · {formatGnf(receipt.amount)} · {receipt.allocations.map(allocationLabel).join(", ")}
            </DialogDescription>
          </div>
          {receipt.change > 0 && (
            <div className="rounded-xl bg-success/10 p-4 text-center">
              <p className="text-sm text-green-800">Monnaie à rendre</p>
              <p className="text-3xl font-bold text-green-800">{formatGnf(receipt.change)}</p>
            </div>
          )}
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
    <Dialog open onOpenChange={(v) => !v && !pay.isPending && onClose()}>
      <DialogContent>
        <DialogTitle>Encaisser · {o.number}</DialogTitle>
        <DialogDescription>
          Reste à payer <strong className="text-foreground">{formatGnf(o.due)}</strong>. Un acompte partiel est possible.
        </DialogDescription>
        {methods === null ? (
          <NoSessionAlert action="Pour encaisser" />
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <ErrorBox error={error} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="sp-amount" label="Montant payé">
                <GnfInput id="sp-amount" autoFocus value={amount} onChange={setAmount} />
              </Field>
              <Field id="sp-method" label="Mode de paiement">
                <NativeSelect id="sp-method" value={method?.paymentMethodId ?? ""} onChange={(e) => setMethodId(e.target.value)}>
                  {(methods ?? []).map((m) => (
                    <option key={m.paymentMethodId} value={m.paymentMethodId}>
                      {m.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            {method?.kind === "CASH" && (
              <Field id="sp-tendered" label="Montant remis par le client (facultatif)">
                <GnfInput id="sp-tendered" value={tendered} onChange={setTendered} />
              </Field>
            )}
            {change > 0 && <p className="rounded-lg bg-success/10 px-3 py-2 text-sm font-medium text-green-800">Monnaie à rendre : {formatGnf(change)}</p>}
            {method?.requiresReference && (
              <Field id="sp-ref" label={`Référence de la transaction ${method.name}`}>
                <Input id="sp-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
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

function CancelDialog({ order: o, onClose }: { order: ServiceOrder; onClose: () => void }) {
  const { cancel } = useServiceOrderActions();
  const methods = useActiveMethods();
  const [reason, setReason] = useState("");
  const [methodId, setMethodId] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const refund = o.paidAmount;
  const method = methods?.find((m) => m.paymentMethodId === (methodId || methods?.[0]?.paymentMethodId));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (reason.trim().length < 3) return setError("Indiquez le motif de l'annulation.");
    if (refund > 0 && !method) return setError("Ouvrez votre caisse pour rembourser le client.");
    if (refund > 0 && method?.requiresReference && !reference.trim()) return setError(`Indiquez la référence du remboursement ${method.name}.`);
    try {
      await cancel.mutateAsync({ id: o.id, reason: reason.trim(), refund: refund > 0 && method ? { paymentMethodId: method.paymentMethodId, reference: reference.trim() || null } : null });
      toast.success(`Prestation ${o.number} annulée.`);
      onClose();
    } catch (err) {
      setError(errorText(err, "Annulation impossible."));
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !cancel.isPending && onClose()}>
      <DialogContent>
        <DialogTitle>Annuler la prestation {o.number} ?</DialogTitle>
        <DialogDescription>La fiche reste dans l'historique, marquée « Annulé ».</DialogDescription>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <ErrorBox error={error} />
          <Field id="cancel-reason" label="Motif (obligatoire)">
            <Input id="cancel-reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. le client ne veut plus la réparation" />
          </Field>
          {refund > 0 &&
            (methods === null ? (
              <NoSessionAlert action={`Pour rembourser les ${formatGnf(refund)} d'acompte`} />
            ) : (
              <>
                <p className="rounded-lg bg-muted/50 p-3 text-sm font-semibold text-destructive">À rembourser au client : {formatGnf(refund)}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field id="refund-method" label="Rembourser en">
                    <NativeSelect id="refund-method" value={method?.paymentMethodId ?? ""} onChange={(e) => setMethodId(e.target.value)}>
                      {(methods ?? []).map((m) => (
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
              </>
            ))}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={cancel.isPending}>
              Retour
            </Button>
            <Button type="submit" variant="destructive" disabled={cancel.isPending || (refund > 0 && methods === null)}>
              {cancel.isPending ? <Loader2 className="animate-spin" /> : <Ban />}
              Annuler la prestation
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
