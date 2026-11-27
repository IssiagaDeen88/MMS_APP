import { formatGnf, type QuoteState } from "@micka/shared";
import { AlertCircle, ArrowLeft, Ban, FileText, Loader2, Printer, Search, ShoppingCart, XCircle } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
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
import { formatDateTime } from "@/lib/format";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { useAbandonedCarts, useQuote, useQuoteActions, useQuotes } from "./api";
import { printDocument } from "./sale-actions";

const qty = (q: number) => q.toLocaleString("fr-FR", { maximumFractionDigits: 3 });
const dateOnly = (v: string | null) => (v ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "short" }).format(new Date(v)) : "—");

export function QuoteStateBadge({ state, label }: { state: QuoteState; label: string }) {
  const variant = state === "valid" ? "success" : state === "converted" ? "default" : state === "expired" ? "warning" : "muted";
  return <Badge variant={variant}>{label}</Badge>;
}

/** Devis / proformas : valables, expirés, transformés, refusés. */
export function QuotesPage() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  const q = useDebouncedValue(search.trim());
  const state = params.get("etat") ?? "";
  const page = Number(params.get("page") ?? 1);
  const quotes = useQuotes({ q, state, page });

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next, { replace: true });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" className="pl-9" placeholder="N° de devis ou client…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <NativeSelect className="sm:w-56" value={state} onChange={(e) => set("etat", e.target.value)} aria-label="État">
          <option value="">Tous les devis</option>
          <option value="valid">Valables</option>
          <option value="expired">Expirés</option>
          <option value="converted">Transformés en vente</option>
          <option value="refused">Refusés</option>
        </NativeSelect>
      </div>
      <p className="text-sm text-muted-foreground">Pour créer un devis : remplissez un panier à la caisse, puis « Devis ».</p>
      {quotes.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{quotes.error instanceof ApiError ? quotes.error.message : "Impossible de charger les devis."}</span>
        </Alert>
      ) : !quotes.data ? (
        <Card className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" /> Chargement…
        </Card>
      ) : quotes.data.items.length === 0 ? (
        <Card className="flex flex-col items-center py-16 text-center">
          <FileText className="size-10 text-muted-foreground" />
          <p className="mt-3 font-medium">Aucun devis</p>
        </Card>
      ) : (
        <>
          <Card className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Devis</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Valable jusqu'au</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>État</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {quotes.data.items.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>
                      <Link to={`/ventes/devis/${d.id}`} className="font-medium text-primary hover:underline">
                        {d.number}
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(d.createdAt)}</TableCell>
                    <TableCell>{d.customer?.name ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="whitespace-nowrap">{dateOnly(d.validUntil)}</TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap">{formatGnf(d.total)}</TableCell>
                    <TableCell>
                      <QuoteStateBadge state={d.state} label={d.stateLabel} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Pagination page={quotes.data.page} pageCount={quotes.data.pageCount} total={quotes.data.total} onPageChange={(p) => set("page", String(p))} noun="devis" />
        </>
      )}
    </div>
  );
}

/** Détail d'un devis : impression, transformation en vente, refus. */
export function QuoteDetailPage() {
  const { id = "" } = useParams();
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const quote = useQuote(id);
  const { convert, refuse } = useQuoteActions();
  const [confirmRefuse, setConfirmRefuse] = useState(false);

  if (quote.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <span>{quote.error instanceof ApiError ? quote.error.message : "Impossible de charger le devis."}</span>
      </Alert>
    );
  }
  if (!quote.data) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Chargement…
      </div>
    );
  }
  const d = quote.data;

  async function toCart() {
    try {
      await convert.mutateAsync(d.id);
      toast.success(`Devis ${d.number} chargé dans la caisse.`);
      navigate("/ventes");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Transformation impossible.");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon" aria-label="Retour aux devis">
            <Link to="/ventes/devis">
              <ArrowLeft />
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">Devis {d.number}</h1>
              <QuoteStateBadge state={d.state} label={d.stateLabel} />
            </div>
            <p className="text-sm text-muted-foreground">
              {formatDateTime(d.createdAt)} · {d.createdBy} · valable jusqu'au {dateOnly(d.validUntil)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {d.state === "valid" && hasPermission("sales.create") && (
            <>
              <Button onClick={toCart} disabled={convert.isPending}>
                {convert.isPending ? <Loader2 className="animate-spin" /> : <ShoppingCart />}
                Transformer en vente
              </Button>
              <Button variant="outline" onClick={() => setConfirmRefuse(true)}>
                <XCircle />
                Refusé par le client
              </Button>
            </>
          )}
          <Button variant="outline" onClick={() => printDocument("devis", d.id, "a4")}>
            <Printer />
            Imprimer
          </Button>
        </div>
      </div>
      {d.sale && (
        <Alert>
          <ShoppingCart />
          <span>
            Transformé en vente :{" "}
            <Link to={`/ventes/${d.sale.id}`} className="font-medium text-primary underline">
              facture {d.sale.number}
            </Link>
            .
          </span>
        </Alert>
      )}
      {d.state === "expired" && (
        <Alert className="border-warning/40 bg-warning/10">
          <Ban className="text-amber-700" />
          <span>Ce devis a expiré : ses prix ne sont plus garantis. Refaites un devis aux prix actuels depuis la caisse.</span>
        </Alert>
      )}
      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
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
              {d.items.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="font-medium">
                    {i.description}
                    {i.reference && <span className="block text-xs font-normal text-muted-foreground">{i.reference}</span>}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {qty(i.quantity)} {i.unit}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">{formatGnf(i.unitPrice)}</TableCell>
                  <TableCell className="text-right whitespace-nowrap text-muted-foreground">{i.discountAmount ? `−${formatGnf(i.discountAmount)}` : "—"}</TableCell>
                  <TableCell className="text-right font-medium whitespace-nowrap">{formatGnf(i.lineTotal)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        <div className="space-y-4">
          <Card className="space-y-1.5 p-5 text-sm">
            <div className="flex justify-between">
              <span>Sous-total</span>
              <span>{formatGnf(d.subtotal)}</span>
            </div>
            {d.discountTotal > 0 && (
              <div className="flex justify-between">
                <span>Remises</span>
                <span>−{formatGnf(d.discountTotal)}</span>
              </div>
            )}
            <div className="flex justify-between border-t pt-2 text-base font-bold">
              <span>Total</span>
              <span>{formatGnf(d.total)}</span>
            </div>
          </Card>
          <Card className="p-5 text-sm">
            <h2 className="mb-2 font-semibold">Client</h2>
            {d.customer ? (
              <Link to={`/clients/${d.customer.id}`} className="font-medium text-primary hover:underline">
                {d.customer.name}
              </Link>
            ) : (
              <p className="text-muted-foreground">Non précisé</p>
            )}
            {d.note && <p className="mt-3 text-muted-foreground">{d.note}</p>}
          </Card>
        </div>
      </div>
      <ConfirmDialog
        open={confirmRefuse}
        onOpenChange={setConfirmRefuse}
        title="Le client refuse ce devis ?"
        description={<p>Le devis est conservé, marqué « Refusé », et ne pourra plus être transformé en vente.</p>}
        confirmLabel="Marquer comme refusé"
        destructive
        pending={refuse.isPending}
        onConfirm={async () => {
          try {
            await refuse.mutateAsync(d.id);
            toast.success("Devis marqué comme refusé.");
            setConfirmRefuse(false);
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : "Action impossible.");
          }
        }}
      />
    </div>
  );
}

/** Paniers abandonnés : contrôle des ventes non conclues. */
export function AbandonedCartsPage() {
  const [page, setPage] = useState(1);
  const carts = useAbandonedCarts(page);
  if (carts.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <span>{carts.error instanceof ApiError ? carts.error.message : "Impossible de charger les paniers."}</span>
      </Alert>
    );
  }
  if (!carts.data) {
    return (
      <Card className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Chargement…
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Paniers remplis puis abandonnés à la caisse (le client n'a rien pris). Ils sont conservés pour contrôle.</p>
      {carts.data.items.length === 0 ? (
        <Card className="flex flex-col items-center py-16 text-center">
          <ShoppingCart className="size-10 text-muted-foreground" />
          <p className="mt-3 font-medium">Aucun panier abandonné</p>
        </Card>
      ) : (
        <>
          <div className="space-y-3">
            {carts.data.items.map((c) => (
              <Card key={c.id} className="p-4 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">
                      {c.user.fullName}
                      {c.customer && <span className="font-normal text-muted-foreground"> · client {c.customer}</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">Abandonné le {formatDateTime(c.abandonedAt)}</p>
                  </div>
                  <span className="font-semibold">{formatGnf(c.total)}</span>
                </div>
                <p className="mt-2 text-muted-foreground">{c.lines.map((l) => `${qty(l.quantity)} × ${l.name}`).join(" · ")}</p>
              </Card>
            ))}
          </div>
          <Pagination page={carts.data.page} pageCount={carts.data.pageCount} total={carts.data.total} onPageChange={setPage} noun="panier" />
        </>
      )}
    </div>
  );
}
