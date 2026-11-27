import { formatGnf, type PurchaseOrderStatus, type SupplierInvoiceStatus } from "@micka/shared";
import { AlertCircle, Download, Loader2, Search, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { Field } from "@/components/form-section";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api-client";
import { downloadFile } from "@/lib/api-files";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { cn } from "@/lib/utils";
import { purchaseQueryString, useProductLookup, useSupplierLookup, type LookupProduct, type LookupSupplier, type PurchaseListParams } from "./api";

export const qty = (q: number) => q.toLocaleString("fr-FR", { maximumFractionDigits: 3 });
export const toNumber = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));
export const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);
export const today = () => new Date().toISOString().slice(0, 10);
export const dateOnly = (v: string | null | undefined) => (v ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "short" }).format(new Date(v)) : "—");

/** Ouvre un bon de commande ou de réception, prêt à imprimer (A4). */
export function printPurchase(kind: "commande" | "reception", id: string) {
  window.open(`/impression-achat/${kind}/${id}`, "_blank", "noopener");
}

// ---------------------------------------------------------------------------
// États
// ---------------------------------------------------------------------------

export function OrderStatusBadge({ status }: { status: PurchaseOrderStatus }) {
  const map: Record<PurchaseOrderStatus, [string, "muted" | "default" | "warning" | "success" | "outline"]> = {
    DRAFT: ["Brouillon", "outline"],
    ORDERED: ["Commandée", "default"],
    PARTIALLY_RECEIVED: ["Reçue en partie", "warning"],
    RECEIVED: ["Reçue", "success"],
    CANCELLED: ["Annulée", "muted"],
  };
  const [label, variant] = map[status];
  return <Badge variant={variant}>{label}</Badge>;
}

export function InvoiceStatusBadge({ status, overdue }: { status: SupplierInvoiceStatus; overdue?: boolean }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {status === "PAID" && <Badge variant="success">Payée</Badge>}
      {status === "PARTIAL" && <Badge variant="warning">Payée en partie</Badge>}
      {status === "UNPAID" && <Badge variant="destructive">Non payée</Badge>}
      {status === "CANCELLED" && <Badge variant="muted">Annulée</Badge>}
      {overdue && <Badge variant="destructive">Échue</Badge>}
    </span>
  );
}

export function Loading() {
  return (
    <Card className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
      <Loader2 className="size-5 animate-spin" /> Chargement…
    </Card>
  );
}

export function LoadError({ error, fallback }: { error: unknown; fallback: string }) {
  return (
    <Alert variant="destructive">
      <AlertCircle />
      <span>{errorText(error, fallback)}</span>
    </Alert>
  );
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <Card className="flex flex-col items-center py-16 text-center [&>svg]:size-10 [&>svg]:text-muted-foreground">
      {icon}
      <p className="mt-3 font-medium">{title}</p>
      <p className="max-w-md text-sm text-muted-foreground">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </Card>
  );
}

export function Summary({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: boolean }) {
  return (
    <Card className="p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-xl font-bold", tone && "text-destructive")}>{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}

export function Line({ label, value, muted, danger, bold }: { label: string; value: ReactNode; muted?: boolean; danger?: boolean; bold?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3", muted && "text-muted-foreground", danger && "font-semibold text-destructive", bold && "border-t pt-2 text-base font-bold")}>
      <span>{label}</span>
      <span className="text-right">{value}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Filtres des listes (dans l'adresse de la page : partageable, conservé au retour)
// ---------------------------------------------------------------------------

/** Lit et modifie les filtres de l'URL ; tout changement de filtre revient à la page 1. */
export function useListFilters() {
  const [params, setParams] = useSearchParams();
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next, { replace: true });
  };
  return { get: (key: string) => params.get(key) ?? "", set, page: Number(params.get("page") ?? 1) };
}

/** Recherche + période + filtres propres à la liste + export CSV. */
export function ListToolbar({
  placeholder,
  filters,
  extra,
  exportPath,
  exportName,
  canExport,
  query,
}: {
  placeholder: string;
  filters: ReturnType<typeof useListFilters>;
  extra?: ReactNode;
  exportPath?: string;
  exportName?: string;
  canExport?: boolean;
  /** Filtres envoyés à l'export (sans la page). */
  query?: PurchaseListParams;
}) {
  const [exporting, setExporting] = useState(false);
  async function exportCsv() {
    setExporting(true);
    try {
      await downloadFile(`${exportPath}?${purchaseQueryString({ ...query, page: undefined })}`, exportName ?? "export.csv");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export impossible.");
    } finally {
      setExporting(false);
    }
  }
  return (
    <div className="flex flex-col gap-3 lg:flex-row">
      <SearchInput placeholder={placeholder} value={filters.get("q")} onChange={(v) => filters.set("q", v)} />
      <div className="grid grid-cols-2 gap-3 sm:flex">
        <Input type="date" aria-label="Du" value={filters.get("du")} onChange={(e) => filters.set("du", e.target.value)} />
        <Input type="date" aria-label="Au" value={filters.get("au")} onChange={(e) => filters.set("au", e.target.value)} />
        {extra}
        {canExport && exportPath && (
          <Button variant="outline" onClick={exportCsv} disabled={exporting} aria-label="Exporter (CSV)">
            {exporting ? <Loader2 className="animate-spin" /> : <Download />}
            <span className="hidden xl:inline">Exporter</span>
          </Button>
        )}
      </div>
    </div>
  );
}

/** Champ de recherche à saisie différée (la liste n'est rechargée qu'après une pause). */
function SearchInput({ placeholder, value, onChange }: { placeholder: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  const debounced = useDebouncedValue(text.trim());
  useEffect(() => {
    if (debounced !== value) onChange(debounced);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seule la saisie différée déclenche la recherche
  }, [debounced]);
  return (
    <div className="relative flex-1">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" className="pl-9" placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sélecteurs
// ---------------------------------------------------------------------------

function Picker<T extends { id: string }>({
  id,
  placeholder,
  results,
  loading,
  search,
  onSearch,
  onPick,
  render,
}: {
  id: string;
  placeholder: string;
  results: T[] | undefined;
  loading: boolean;
  search: string;
  onSearch: (v: string) => void;
  onPick: (item: T) => void;
  render: (item: T) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        id={id}
        className="pl-9"
        autoComplete="off"
        placeholder={placeholder}
        value={search}
        onChange={(e) => {
          onSearch(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && (
        <div className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-md border bg-popover p-1 shadow-lg">
          {loading && !results ? (
            <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Recherche…
            </p>
          ) : !results || results.length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">Aucun résultat.</p>
          ) : (
            results.map((item) => (
              <button
                key={item.id}
                type="button"
                className="flex w-full items-center justify-between gap-3 rounded px-3 py-2 text-left text-sm hover:bg-accent"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(item);
                  setOpen(false);
                }}
              >
                {render(item)}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/** Choix d'un fournisseur (fiches non archivées). */
export function SupplierPicker({ id, value, onChange }: { id: string; value: { id: string; name: string } | null; onChange: (s: LookupSupplier | null) => void }) {
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim());
  const results = useSupplierLookup(q, !value);
  if (value) {
    return (
      <div className="flex h-10 items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 text-sm">
        <span className="truncate font-medium">{value.name}</span>
        <button type="button" className="text-muted-foreground hover:text-foreground" aria-label="Changer de fournisseur" onClick={() => onChange(null)}>
          <X className="size-4" />
        </button>
      </div>
    );
  }
  return (
    <Picker
      id={id}
      placeholder="Rechercher un fournisseur…"
      results={results.data}
      loading={results.isFetching}
      search={search}
      onSearch={setSearch}
      onPick={(s) => {
        onChange(s);
        setSearch("");
      }}
      render={(s) => (
        <>
          <span className="truncate font-medium">{s.name}</span>
          {s.balance > 0 && <span className="text-xs whitespace-nowrap text-muted-foreground">dette {formatGnf(s.balance)}</span>}
        </>
      )}
    />
  );
}

/** Ajout d'un produit à une commande ou à un achat direct (produits à stock suivi). */
export function ProductPicker({ id, onPick, exclude }: { id: string; onPick: (p: LookupProduct) => void; exclude: string[] }) {
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim());
  const results = useProductLookup(q);
  return (
    <Picker
      id={id}
      placeholder="Ajouter un produit : nom, référence ou code-barres…"
      results={results.data?.filter((p) => !exclude.includes(p.id))}
      loading={results.isFetching}
      search={search}
      onSearch={setSearch}
      onPick={(p) => {
        onPick(p);
        setSearch("");
      }}
      render={(p) => (
        <>
          <span className="min-w-0">
            <span className="block truncate font-medium">{p.name}</span>
            <span className="block text-xs text-muted-foreground">
              {p.reference} · stock {qty(p.stock)} {p.unit}
            </span>
          </span>
          <span className="text-xs whitespace-nowrap text-muted-foreground">{formatGnf(p.purchasePrice)}</span>
        </>
      )}
    />
  );
}

// ---------------------------------------------------------------------------
// Motif obligatoire (annulation, clôture…)
// ---------------------------------------------------------------------------

export function ReasonDialog({
  title,
  description,
  confirmLabel,
  destructive,
  placeholder,
  onConfirm,
  onClose,
}: {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  placeholder?: string;
  onConfirm: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (reason.trim().length < 3) return setError("Indiquez le motif (3 caractères au moins).");
    setPending(true);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (err) {
      setError(errorText(err, "Opération impossible."));
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription asChild>
          <div>{description}</div>
        </DialogDescription>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{error}</span>
            </Alert>
          )}
          <Field id="reason" label="Motif (obligatoire)">
            <Input id="reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={placeholder} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Retour
            </Button>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {confirmLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
