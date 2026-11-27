import { formatGnf, type PaymentStatus } from "@micka/shared";
import { AlertCircle, ArrowLeft, FileText, Loader2, Printer, Receipt, Search, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { Pagination } from "@/components/pagination";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { useSale, useSales, type SaleListParams } from "./api";
import { printSale } from "./pos-page";

const qty = (q: number) => q.toLocaleString("fr-FR", { maximumFractionDigits: 3 });

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  if (status === "PAID") return <Badge variant="success">Payée</Badge>;
  if (status === "PARTIAL") return <Badge variant="warning">Payée en partie</Badge>;
  return <Badge variant="destructive">Non payée</Badge>;
}

/** Historique des ventes : recherche, période, état du paiement. */
export function SalesListPage() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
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

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto]">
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
          <Summary label="Ventes" value={formatGnf(sales.data.summary.total)} hint={`${sales.data.total} vente${sales.data.total > 1 ? "s" : ""}`} />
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
                  <TableHead>Paiement</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sales.data.items.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      <Link to={`/ventes/${s.id}`} className="font-medium text-primary hover:underline">
                        {s.number}
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(s.createdAt)}</TableCell>
                    <TableCell>{s.customer?.name ?? <span className="text-muted-foreground">Client comptoir</span>}</TableCell>
                    <TableCell className="text-muted-foreground">{s.seller.fullName}</TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap">
                      {formatGnf(s.total)}
                      {s.due > 0 && <span className="block text-xs font-normal text-destructive">reste {formatGnf(s.due)}</span>}
                    </TableCell>
                    <TableCell>
                      <PaymentStatusBadge status={s.paymentStatus} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <div className="md:hidden">
            {sales.data.items.map((s) => (
              <Link key={s.id} to={`/ventes/${s.id}`}>
                <Card className="mb-3 flex items-center justify-between gap-3 p-3">
                  <div>
                    <p className="font-medium">{s.number}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(s.createdAt)} · {s.customer?.name ?? "Client comptoir"}
                    </p>
                    <div className="mt-1">
                      <PaymentStatusBadge status={s.paymentStatus} />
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

/** Détail d'une vente, avec réimpression. */
export function SaleDetailPage() {
  const { id = "" } = useParams();
  const sale = useSale(id);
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
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon" aria-label="Retour aux ventes">
            <Link to="/ventes/historique">
              <ArrowLeft />
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">Facture {s.number}</h1>
              <PaymentStatusBadge status={s.paymentStatus} />
            </div>
            <p className="text-sm text-muted-foreground">
              {formatDateTime(s.createdAt)} · {s.seller.fullName}
              {s.cashRegister && ` · ${s.cashRegister}`}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => printSale(s.id, "ticket")}>
            <Printer />
            Ticket
          </Button>
          <Button variant="outline" onClick={() => printSale(s.id, "a4")}>
            <FileText />
            Facture A4
          </Button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <Card className="overflow-hidden">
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
                    {i.reference && <span className="block text-xs text-muted-foreground">{i.reference}</span>}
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

        <div className="space-y-4">
          <Card className="space-y-1.5 p-5 text-sm">
            <Line label="Sous-total" value={formatGnf(s.subtotal)} />
            {s.discountTotal > 0 && <Line label="Remises" value={`−${formatGnf(s.discountTotal)}`} />}
            <div className="flex justify-between border-t pt-2 text-base font-bold">
              <span>Total</span>
              <span>{formatGnf(s.total)}</span>
            </div>
            {s.vatTotal > 0 && <Line label="dont TVA" value={formatGnf(s.vatTotal)} muted />}
            <Line label="Payé" value={formatGnf(s.paidAmount)} />
            {s.due > 0 && <Line label="Reste dû (crédit)" value={formatGnf(s.due)} danger />}
            {s.margin !== undefined && <Line label="Marge (sur coût figé)" value={formatGnf(s.margin)} muted />}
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
              <Link to={`/clients/${s.customer.id}`} className="font-medium text-primary hover:underline">
                {s.customer.name}
              </Link>
            ) : (
              <p className="text-muted-foreground">Client comptoir</p>
            )}
          </Card>
          <Card className="p-5 text-sm">
            <h2 className="mb-3 font-semibold">Paiements</h2>
            {s.payments.length === 0 ? (
              <p className="text-muted-foreground">Aucun : vente entièrement à crédit.</p>
            ) : (
              <ul className="space-y-2">
                {s.payments.map((p) => (
                  <li key={p.id} className="flex justify-between gap-3">
                    <span>
                      {p.method}
                      {p.reference && <span className="block text-xs text-muted-foreground">Réf. {p.reference}</span>}
                      {p.change > 0 && <span className="block text-xs text-muted-foreground">Remis {formatGnf(p.tendered ?? 0)}, rendu {formatGnf(p.change)}</span>}
                    </span>
                    <span className="font-medium whitespace-nowrap">{formatGnf(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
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
