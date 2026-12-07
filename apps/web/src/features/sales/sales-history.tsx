import { formatGnf, type PaymentStatus, type SaleStatus } from "@micka/shared";
import { AlertCircle, ArrowLeft, Ban, Download, FileText, Loader2, Printer, Receipt, Search, ShieldCheck, Undo2, Wallet } from "lucide-react";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Pagination } from "@/components/pagination";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { downloadFile } from "@/lib/api-files";
import { formatDateTime } from "@/lib/format";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { cn } from "@/lib/utils";
import { saleQueryString, useSale, useSales, type SaleListParams } from "./api";
import { CancelSaleDialog, CustomerPaymentDialog, printDocument, ReturnDialog } from "./sale-actions";

const qty = (q: number) => q.toLocaleString("fr-FR", { maximumFractionDigits: 3 });

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  if (status === "PAID") return <Badge variant="success">Payée</Badge>;
  if (status === "PARTIAL") return <Badge variant="warning">Payée en partie</Badge>;
  return <Badge variant="destructive">Non payée</Badge>;
}

/** État du paiement, ou état de la vente si elle a été annulée ou retournée. */
export function SaleBadge({ status, paymentStatus }: { status: SaleStatus; paymentStatus: PaymentStatus }) {
  if (status === "CANCELLED") return <Badge variant="muted">Annulée</Badge>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      <PaymentStatusBadge status={paymentStatus} />
      {status === "RETURNED" && <Badge variant="outline">Retournée</Badge>}
      {status === "PARTIALLY_RETURNED" && <Badge variant="outline">Retour partiel</Badge>}
    </span>
  );
}

/** Historique des ventes : recherche, période, état du paiement, export. */
export function SalesListPage() {
  const { hasPermission } = useAuth();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [exporting, setExporting] = useState(false);
  const q = useDebouncedValue(search.trim());
  const filters: SaleListParams = {
    q,
    from: params.get("du") ?? "",
    to: params.get("au") ?? "",
    paymentStatus: params.get("paiement") ?? "",
    cashSessionId: params.get("session") ?? "",
    page: Number(params.get("page") ?? 1),
  };
  const sales = useSales(filters);

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next, { replace: true });
  }

  async function exportCsv() {
    setExporting(true);
    try {
      await downloadFile(`/sales/export?${saleQueryString({ ...filters, page: undefined })}`, "ventes.csv");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export impossible.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" className="pl-9" placeholder="N° de facture ou client…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Input type="date" aria-label="Du" value={filters.from} onChange={(e) => setFilter("du", e.target.value)} />
        <Input type="date" aria-label="Au" value={filters.to} onChange={(e) => setFilter("au", e.target.value)} />
        <NativeSelect value={filters.paymentStatus} onChange={(e) => setFilter("paiement", e.target.value)} aria-label="Paiement">
          <option value="">Tous les paiements</option>
          <option value="PAID">Payées</option>
          <option value="PARTIAL">Payées en partie</option>
          <option value="UNPAID">Non payées</option>
        </NativeSelect>
        {hasPermission("sales.export") && (
          <Button variant="outline" onClick={exportCsv} disabled={exporting} aria-label="Exporter (CSV)">
            {exporting ? <Loader2 className="animate-spin" /> : <Download />}
            <span className="hidden lg:inline">Exporter</span>
          </Button>
        )}
      </div>
      {filters.cashSessionId && (
        <p className="text-sm text-muted-foreground">
          Ventes d'une session de caisse ·{" "}
          <button type="button" className="text-primary underline" onClick={() => setFilter("session", "")}>
            voir toutes les ventes
          </button>
        </p>
      )}

      {sales.data && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Summary label="Ventes (nettes des retours)" value={formatGnf(sales.data.summary.total)} hint={`${sales.data.total} vente${sales.data.total > 1 ? "s" : ""}`} />
          <Summary label="Encaissé" value={formatGnf(sales.data.summary.paid)} />
          <Summary label="Reste dû (crédit)" value={formatGnf(sales.data.summary.due)} tone={sales.data.summary.due > 0} />
        </div>
      )}

      {sales.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{sales.error instanceof ApiError ? sales.error.message : "Impossible de charger les ventes."}</span>
        </Alert>
      ) : !sales.data ? (
        <Card className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" /> Chargement…
        </Card>
      ) : sales.data.items.length === 0 ? (
        <Card className="flex flex-col items-center py-16 text-center">
          <Receipt className="size-10 text-muted-foreground" />
          <p className="mt-3 font-medium">Aucune vente</p>
          <p className="text-sm text-muted-foreground">Les ventes validées à la caisse apparaissent ici.</p>
        </Card>
      ) : (
        <>
          <Card className="hidden overflow-hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Facture</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Vendeur</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>État</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sales.data.items.map((s) => (
                  <TableRow key={s.id} className={s.status === "CANCELLED" ? "opacity-60" : undefined}>
                    <TableCell>
                      <Link to={`/ventes/${s.id}`} className={cn("font-medium text-primary hover:underline", s.status === "CANCELLED" && "line-through")}>
                        {s.number}
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(s.createdAt)}</TableCell>
                    <TableCell>{s.customer?.name ?? <span className="text-muted-foreground">Client comptoir</span>}</TableCell>
                    <TableCell className="text-muted-foreground">{s.seller.fullName}</TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap">
                      {formatGnf(s.total)}
                      {s.returnedAmount > 0 && <span className="block text-xs font-normal text-muted-foreground">avoirs −{formatGnf(s.returnedAmount)}</span>}
                      {s.due > 0 && <span className="block text-xs font-normal text-destructive">reste {formatGnf(s.due)}</span>}
                    </TableCell>
                    <TableCell>
                      <SaleBadge status={s.status} paymentStatus={s.paymentStatus} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <div className="md:hidden">
            {sales.data.items.map((s) => (
              <Link key={s.id} to={`/ventes/${s.id}`}>
                <Card className={cn("mb-3 flex items-center justify-between gap-3 p-3", s.status === "CANCELLED" && "opacity-60")}>
                  <div>
                    <p className="font-medium">{s.number}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(s.createdAt)} · {s.customer?.name ?? "Client comptoir"}
                    </p>
                    <div className="mt-1">
                      <SaleBadge status={s.status} paymentStatus={s.paymentStatus} />
                    </div>
                  </div>
                  <p className="font-semibold whitespace-nowrap">{formatGnf(s.total)}</p>
                </Card>
              </Link>
            ))}
          </div>
          <Pagination page={sales.data.page} pageCount={sales.data.pageCount} total={sales.data.total} onPageChange={(p) => setFilter("page", String(p))} noun="vente" />
        </>
      )}
    </div>
  );
}

function Summary({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: boolean }) {
  return (
    <Card className="p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-xl font-bold ${tone ? "text-destructive" : ""}`}>{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}

const PAYMENT_TYPE_LABELS = { sale: "", receipt: "Règlement", refund: "Remboursement" } as const;

/** Détail d'une vente : réimpression, retour, annulation, règlement du reste dû. */
export function SaleDetailPage() {
  const { id = "" } = useParams();
  const { hasPermission } = useAuth();
  const sale = useSale(id);
  const [dialog, setDialog] = useState<"cancel" | "return" | "payment" | null>(null);
  if (sale.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <span>{sale.error instanceof ApiError ? sale.error.message : "Impossible de charger la vente."}</span>
      </Alert>
    );
  }
  if (!sale.data) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Chargement…
      </div>
    );
  }
  const s = sale.data;
  const canCollect = s.due > 0 && s.customer && hasPermission("cash.collect");
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon" aria-label="Retour aux ventes">
            <Link to="/ventes/historique">
              <ArrowLeft />
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">Facture {s.number}</h1>
              <SaleBadge status={s.status} paymentStatus={s.paymentStatus} />
            </div>
            <p className="text-sm text-muted-foreground">
              {formatDateTime(s.createdAt)} · {s.seller.fullName}
              {s.cashRegister && ` · ${s.cashRegister}`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCollect && (
            <Button onClick={() => setDialog("payment")}>
              <Wallet />
              Encaisser un règlement
            </Button>
          )}
          {hasPermission("sales.cancel") && s.canReturn && (
            <Button variant="outline" onClick={() => setDialog("return")}>
              <Undo2 />
              Retour / avoir
            </Button>
          )}
          {hasPermission("sales.cancel") && s.canCancel && (
            <Button variant="outline" className="text-destructive" onClick={() => setDialog("cancel")}>
              <Ban />
              Annuler
            </Button>
          )}
          <Button variant="outline" onClick={() => printDocument("vente", s.id, "ticket")}>
            <Printer />
            Ticket
          </Button>
          <Button variant="outline" onClick={() => printDocument("vente", s.id, "a4")}>
            <FileText />
            Facture A4
          </Button>
        </div>
      </div>

      {s.cancellation && (
        <Alert variant="destructive">
          <Ban />
          <span>
            Vente annulée le {formatDateTime(s.cancellation.at)} par {s.cancellation.by} : {s.cancellation.reason}. Le stock, la caisse et la créance du client ont été régularisés.
          </span>
        </Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          <Card className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Article</TableHead>
                  <TableHead className="text-right">Qté</TableHead>
                  <TableHead className="text-right">Prix</TableHead>
                  <TableHead className="text-right">Remise</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {s.items.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell>
                      {i.productId ? (
                        <Link to={`/produits/${i.productId}`} className="font-medium hover:underline">
                          {i.description}
                        </Link>
                      ) : (
                        i.description
                      )}
                      {i.serviceOrder && (
                        <Link to={`/services/prestations/${i.serviceOrder.id}`} className="block text-xs text-primary hover:underline">
                          Prestation {i.serviceOrder.number}
                        </Link>
                      )}
                      {i.reference && <span className="block text-xs text-muted-foreground">{i.reference}</span>}
                      {i.returnedQuantity > 0 && (
                        <span className="block text-xs text-amber-700">
                          {qty(i.returnedQuantity)} {i.unit} retourné(s)
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {qty(i.quantity)} {i.unit}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">{formatGnf(i.unitPrice)}</TableCell>
                    <TableCell className="text-right whitespace-nowrap text-muted-foreground">{i.discountAmount > 0 ? `−${formatGnf(i.discountAmount)}` : "—"}</TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap">{formatGnf(i.lineTotal)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          {s.returns.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-3 font-semibold">Avoirs (retours)</h2>
              <ul className="divide-y text-sm">
                {s.returns.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <div>
                      <p className="font-medium">{r.number}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(r.createdAt)} · {r.createdBy} · {r.reason}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {r.creditAmount > 0 && `${formatGnf(r.creditAmount)} déduits du reste dû`}
                        {r.creditAmount > 0 && r.refundAmount > 0 && " · "}
                        {r.refundAmount > 0 && `${formatGnf(r.refundAmount)} remboursés`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">−{formatGnf(r.total)}</span>
                      <Button variant="ghost" size="icon" aria-label={`Imprimer l'avoir ${r.number}`} onClick={() => printDocument("avoir", r.id, "ticket")}>
                        <Printer />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card className="space-y-1.5 p-5 text-sm">
            <Line label="Sous-total" value={formatGnf(s.subtotal)} />
            {s.discountTotal > 0 && <Line label="Remises" value={`−${formatGnf(s.discountTotal)}`} />}
            <div className="flex justify-between border-t pt-2 text-base font-bold">
              <span>Total</span>
              <span>{formatGnf(s.total)}</span>
            </div>
            {s.vatTotal > 0 && <Line label="dont TVA" value={formatGnf(s.vatTotal)} muted />}
            {s.returnedAmount > 0 && <Line label="Avoirs (retours)" value={`−${formatGnf(s.returnedAmount)}`} />}
            <Line label="Encaissé (net)" value={formatGnf(s.paidAmount)} />
            {s.due > 0 && <Line label="Reste dû (crédit)" value={formatGnf(s.due)} danger />}
            {s.margin !== undefined && s.status !== "CANCELLED" && <Line label="Marge (sur coût figé)" value={formatGnf(s.margin)} muted />}
            {s.discountApprovedBy && (
              <p className="flex items-center gap-1.5 pt-2 text-xs text-muted-foreground">
                <ShieldCheck className="size-3.5" />
                Remise autorisée par {s.discountApprovedBy}
              </p>
            )}
          </Card>
          <Card className="p-5 text-sm">
            <h2 className="mb-3 font-semibold">Client</h2>
            {s.customer ? (
              <>
                <Link to={`/clients/${s.customer.id}`} className="font-medium text-primary hover:underline">
                  {s.customer.name}
                </Link>
                {s.customer.balance > 0 && <p className="text-xs text-muted-foreground">Doit au total {formatGnf(s.customer.balance)}</p>}
              </>
            ) : (
              <p className="text-muted-foreground">Client comptoir</p>
            )}
          </Card>
          <Card className="p-5 text-sm">
            <h2 className="mb-3 font-semibold">Paiements</h2>
            {s.payments.length === 0 ? (
              <p className="text-muted-foreground">Aucun : vente entièrement à crédit.</p>
            ) : (
              <ul className="space-y-2.5">
                {s.payments.map((p) => (
                  <li key={p.id} className={cn("flex justify-between gap-3", p.cancelled && "text-muted-foreground line-through")}>
                    <span>
                      {PAYMENT_TYPE_LABELS[p.type] && <span className="font-medium">{PAYMENT_TYPE_LABELS[p.type]} · </span>}
                      {p.method}
                      <span className="block text-xs text-muted-foreground no-underline">
                        {formatDateTime(p.createdAt)}
                        {p.receiptNumber && ` · reçu ${p.receiptNumber}`}
                        {p.returnNumber && ` · avoir ${p.returnNumber}`}
                        {p.reference && ` · réf. ${p.reference}`}
                      </span>
                      {p.change > 0 && <span className="block text-xs text-muted-foreground">Remis {formatGnf(p.tendered ?? 0)}, rendu {formatGnf(p.change)}</span>}
                    </span>
                    <span className="flex items-start gap-1 font-medium whitespace-nowrap">
                      {formatGnf(p.amount)}
                      {p.type === "receipt" && (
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

      {dialog === "cancel" && <CancelSaleDialog sale={s} onClose={() => setDialog(null)} />}
      {dialog === "return" && <ReturnDialog sale={s} onClose={() => setDialog(null)} />}
      {dialog === "payment" && s.customer && <CustomerPaymentDialog customer={s.customer} suggested={s.due} onClose={() => setDialog(null)} />}
    </div>
  );
}

function Line({ label, value, muted, danger }: { label: string; value: string; muted?: boolean; danger?: boolean }) {
  return (
    <div className={`flex justify-between ${muted ? "text-muted-foreground" : ""} ${danger ? "font-semibold text-destructive" : ""}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
