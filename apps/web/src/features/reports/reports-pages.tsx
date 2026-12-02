import {
  CASH_CLOSING_FILTERS,
  INVENTORY_REPORT_VIEWS,
  PAYABLES_FILTERS,
  RECEIVABLES_FILTERS,
  REPORT_GROUPS,
  REPORT_KEYS,
  REPORTS,
  SALES_GROUPINGS,
  SALES_ITEM_KINDS,
  SALES_JOURNAL_FILTERS,
  SERVICE_JOURNAL_FILTERS,
  SERVICE_REPORT_GROUPINGS,
  STOCK_ALERT_FILTERS,
  STOCK_MOVEMENT_LABELS,
  STOCK_MOVEMENT_TYPES,
  STOCK_VALUATION_FILTERS,
  formatGnf,
  isReportKey,
  type ReportCell,
  type ReportData,
  type ReportGroup,
  type ReportKey,
  type ReportValueType,
} from "@micka/shared";
import {
  ArrowLeft,
  ArrowLeftRight,
  Banknote,
  Calculator,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Coins,
  HandCoins,
  Landmark,
  FileSpreadsheet,
  FileText,
  Loader2,
  PackageCheck,
  PackageSearch,
  PackageX,
  ReceiptText,
  ShoppingBag,
  Truck,
  UserCheck,
  Wallet,
  Warehouse,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-context";
import { periodPresets } from "@/features/finance/finance-bits";
import { useCategories } from "@/features/products/api";
import { LoadError, Loading, SupplierPicker } from "@/features/purchases/purchase-bits";
import { downloadFile } from "@/lib/api-files";
import { cn } from "@/lib/utils";
import { useReport } from "./api";

/** Rapports (section 4.9) : choix du rapport, filtres, aperçu, téléchargement en PDF ou en Excel. */

const ICONS: Record<ReportKey, LucideIcon> = {
  "ventes-periode": CalendarDays,
  "ventes-produits": ShoppingBag,
  "ventes-paiements": Wallet,
  "ventes-journal": ReceiptText,
  "stock-alertes": PackageX,
  "stock-valorisation": Warehouse,
  "stock-mouvements": ArrowLeftRight,
  "stock-inventaires": ClipboardCheck,
  "achats-fournisseurs": Truck,
  "achats-receptions": PackageCheck,
  "prestations-journal": ClipboardList,
  "prestations-services": Wrench,
  "finances-recettes-depenses": Calculator,
  "finances-modes": Coins,
  "finances-clotures": Banknote,
  "tiers-creances": HandCoins,
  "tiers-dettes": Landmark,
  "employes-performances": UserCheck,
};

/** Lignes affichées dans l'aperçu ; le fichier téléchargé contient tout. */
const PREVIEW_ROWS = 200;

// ---------------------------------------------------------------------------
// Liste des rapports
// ---------------------------------------------------------------------------

export function ReportsIndexPage() {
  const groups = Object.keys(REPORT_GROUPS) as ReportGroup[];
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Rapports</h1>
        <p className="text-sm text-muted-foreground">Choisissez un rapport, ajustez les filtres, puis téléchargez-le en PDF ou en Excel.</p>
      </div>
      {groups.map((group) => (
        <section key={group} className="space-y-2">
          <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">{REPORT_GROUPS[group]}</h2>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {REPORT_KEYS.filter((k) => REPORTS[k].group === group).map((key) => {
              const Icon = ICONS[key];
              return (
                <Link key={key} to={`/rapports/${key}`} className="group">
                  <Card className="flex h-full items-start gap-3 p-4 transition-colors group-hover:border-primary/50 group-hover:bg-secondary/40">
                    <span className="rounded-md bg-secondary p-2 text-primary">
                      <Icon className="size-5" />
                    </span>
                    <span className="flex-1">
                      <span className="block font-medium">{REPORTS[key].title}</span>
                      <span className="mt-0.5 block text-sm text-muted-foreground">{REPORTS[key].description}</span>
                    </span>
                    <ChevronRight className="mt-1 size-4 text-muted-foreground" />
                  </Card>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Un rapport
// ---------------------------------------------------------------------------

export function ReportPage() {
  const { key = "" } = useParams();
  if (!isReportKey(key)) return <Navigate to="/rapports" replace />;
  return <Report key={key} reportKey={key} />;
}

function Report({ reportKey }: { reportKey: ReportKey }) {
  const { hasPermission } = useAuth();
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) ?? "";
  const setMany = (values: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(values)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const query = new URLSearchParams(filterKeys(reportKey).flatMap((k) => (get(k) ? [[k, get(k)]] : []))).toString();
  const report = useReport(reportKey, query);
  const canExport = hasPermission("reports.export");
  const [downloading, setDownloading] = useState<"pdf" | "xlsx" | null>(null);

  async function download(format: "pdf" | "xlsx") {
    setDownloading(format);
    try {
      await downloadFile(`/reports/${reportKey}?${new URLSearchParams([...new URLSearchParams(query), ["format", format]])}`, `${REPORTS[reportKey].file}.${format}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Téléchargement impossible.");
    } finally {
      setDownloading(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Link to="/rapports" className="mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> Rapports
          </Link>
          <h1 className="text-2xl font-bold">{REPORTS[reportKey].title}</h1>
          <p className="text-sm text-muted-foreground">{REPORTS[reportKey].description}</p>
        </div>
        {canExport ? (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => download("pdf")} disabled={downloading !== null || !report.data}>
              {downloading === "pdf" ? <Loader2 className="animate-spin" /> : <FileText />} PDF
            </Button>
            <Button variant="outline" onClick={() => download("xlsx")} disabled={downloading !== null || !report.data}>
              {downloading === "xlsx" ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />} Excel
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Le téléchargement en PDF ou en Excel demande le droit « Exporter les rapports ».</p>
        )}
      </div>

      <Card className="p-4">
        <ReportFilters reportKey={reportKey} get={get} setMany={setMany} />
      </Card>

      {report.isError ? (
        <LoadError error={report.error} fallback="Impossible de préparer le rapport." />
      ) : !report.data ? (
        <Loading />
      ) : (
        <ReportPreview report={report.data} fetching={report.isFetching} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Filtres
// ---------------------------------------------------------------------------

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

interface SelectFilter {
  key: string;
  label: string;
  options: Record<string, string>;
  /** Valeur par défaut de l'API : absente de l'adresse. */
  fallback: string;
}

const MOVEMENT_TYPES: Record<string, string> = { "": "Tous les types", ...Object.fromEntries(STOCK_MOVEMENT_TYPES.map((t) => [t, STOCK_MOVEMENT_LABELS[t]])) };

/** Filtres proposés pour chaque rapport. */
const FILTERS: Record<ReportKey, { period?: boolean; selects?: SelectFilter[]; category?: boolean; supplier?: boolean }> = {
  "ventes-periode": { period: true, selects: [{ key: "regroupement", label: "Regroupement", options: SALES_GROUPINGS, fallback: "jour" }] },
  "ventes-produits": { period: true, selects: [{ key: "type", label: "Articles", options: SALES_ITEM_KINDS, fallback: "tous" }], category: true },
  "ventes-paiements": { period: true },
  "ventes-journal": { period: true, selects: [{ key: "etat", label: "Ventes", options: SALES_JOURNAL_FILTERS, fallback: "toutes" }] },
  "stock-alertes": { selects: [{ key: "etat", label: "Produits", options: STOCK_ALERT_FILTERS, fallback: "tous" }], category: true },
  "stock-valorisation": { selects: [{ key: "etat", label: "Produits", options: STOCK_VALUATION_FILTERS, fallback: "tous" }], category: true },
  "stock-mouvements": { period: true, selects: [{ key: "type", label: "Type", options: MOVEMENT_TYPES, fallback: "" }] },
  "stock-inventaires": { period: true, selects: [{ key: "affichage", label: "Affichage", options: INVENTORY_REPORT_VIEWS, fallback: "inventaires" }] },
  "achats-fournisseurs": { period: true },
  "achats-receptions": { period: true, supplier: true },
  "prestations-journal": { period: true, selects: [{ key: "etat", label: "Prestations", options: SERVICE_JOURNAL_FILTERS, fallback: "toutes" }] },
  "prestations-services": { period: true, selects: [{ key: "regroupement", label: "Regroupement", options: SERVICE_REPORT_GROUPINGS, fallback: "service" }] },
  "finances-recettes-depenses": { period: true },
  "finances-modes": { period: true },
  "finances-clotures": { period: true, selects: [{ key: "etat", label: "Clôtures", options: CASH_CLOSING_FILTERS, fallback: "toutes" }] },
  "tiers-creances": { selects: [{ key: "etat", label: "Clients", options: RECEIVABLES_FILTERS, fallback: "toutes" }] },
  "tiers-dettes": { selects: [{ key: "etat", label: "Fournisseurs", options: PAYABLES_FILTERS, fallback: "toutes" }] },
  "employes-performances": { period: true },
};

/** Filtres envoyés à l'API, déduits de la liste ci-dessus. */
const filterKeys = (key: ReportKey) => [
  ...(FILTERS[key].period ? ["from", "to"] : []),
  ...(FILTERS[key].selects ?? []).map((f) => f.key),
  ...(FILTERS[key].category ? ["categoryId"] : []),
  ...(FILTERS[key].supplier ? ["supplierId"] : []),
];

function ReportFilters({ reportKey, get, setMany }: { reportKey: ReportKey; get: (k: string) => string; setMany: (v: Record<string, string>) => void }) {
  const config = FILTERS[reportKey];
  const from = get("from");
  const to = get("to");
  return (
    <div className="space-y-3">
      {config.period && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Période">
          {periodPresets()
            .filter((p) => p.key !== "tout")
            .map((p) => (
              <Button key={p.key} type="button" size="sm" variant={p.from === from && p.to === to ? "default" : "outline"} onClick={() => setMany({ from: p.from, to: p.to })}>
                {p.label}
              </Button>
            ))}
          <Button type="button" size="sm" variant={!from && !to ? "default" : "outline"} onClick={() => setMany({ from: "", to: "" })}>
            30 derniers jours
          </Button>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {config.period && (
          <>
            <Field id="r-from" label="Du">
              <Input id="r-from" type="date" value={from} onChange={(e) => setMany({ from: e.target.value })} />
            </Field>
            <Field id="r-to" label="Au">
              <Input id="r-to" type="date" value={to} onChange={(e) => setMany({ to: e.target.value })} />
            </Field>
          </>
        )}
        {config.selects?.map((f) => (
          <Field key={f.key} id={`r-${f.key}`} label={f.label}>
            <NativeSelect id={`r-${f.key}`} value={get(f.key) || f.fallback} onChange={(e) => setMany({ [f.key]: e.target.value === f.fallback ? "" : e.target.value })}>
              {Object.entries(f.options).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        ))}
        {config.category && <CategoryField value={get("categoryId")} onChange={(v) => setMany({ categoryId: v })} />}
        {config.supplier && (
          <Field id="r-supplier" label="Fournisseur">
            {/* Le nom reste dans l'adresse pour l'afficher sans nouvelle recherche ; seul l'identifiant est envoyé à l'API. */}
            <SupplierPicker
              id="r-supplier"
              value={get("supplierId") ? { id: get("supplierId"), name: get("fournisseur") } : null}
              onChange={(s) => setMany({ supplierId: s?.id ?? "", fournisseur: s?.name ?? "" })}
            />
          </Field>
        )}
      </div>
    </div>
  );
}

function CategoryField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const categories = useCategories();
  const all = categories.data ?? [];
  const roots = all.filter((c) => !c.parentId);
  return (
    <Field id="r-category" label="Catégorie">
      <NativeSelect id="r-category" value={value} onChange={(e) => onChange(e.target.value)} disabled={categories.isLoading}>
        <option value="">Toutes les catégories</option>
        {roots.map((root) => [
          <option key={root.id} value={root.id}>
            {root.name}
          </option>,
          ...all
            .filter((c) => c.parentId === root.id)
            .map((child) => (
              <option key={child.id} value={child.id}>
                {`   ${child.name}`}
              </option>
            )),
        ])}
      </NativeSelect>
    </Field>
  );
}

// ---------------------------------------------------------------------------
// Aperçu
// ---------------------------------------------------------------------------

const TZ = "Africa/Conakry";
function formatValue(type: ReportValueType, value: ReportCell): string {
  if (value === null || value === "") return "";
  switch (type) {
    case "money":
      return formatGnf(Math.round(Number(value)), { withCurrency: false });
    case "quantity":
      return Number(value).toLocaleString("fr-FR", { maximumFractionDigits: 3 });
    case "count":
      return Number(value).toLocaleString("fr-FR");
    case "date":
      return new Date(String(value).length === 10 ? `${value}T00:00:00Z` : String(value)).toLocaleDateString("fr-FR", { timeZone: TZ });
    case "datetime":
      return new Date(String(value)).toLocaleString("fr-FR", { timeZone: TZ, dateStyle: "short", timeStyle: "short" });
    default:
      return String(value);
  }
}

const STATE_TONES: Record<string, string> = {
  Rupture: "bg-destructive/10 text-destructive",
  "Stock faible": "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  "En retard": "bg-destructive/10 text-destructive",
  Livré: "bg-green-500/15 text-green-800 dark:text-green-300",
  Annulé: "bg-muted text-muted-foreground",
  Validée: "bg-green-500/15 text-green-800 dark:text-green-300",
  "À valider": "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  "Comptage à faire": "bg-destructive/10 text-destructive",
};

function ReportPreview({ report, fetching }: { report: ReportData; fetching: boolean }) {
  const shown = report.rows.slice(0, PREVIEW_ROWS);
  const numeric = (type: ReportValueType) => type === "money" || type === "quantity" || type === "count";
  return (
    <div className={cn("space-y-4 transition-opacity", fetching && "opacity-60")}>
      {report.summary.length > 0 && (
        <div className={cn("grid gap-3 sm:grid-cols-2", report.summary.length === 3 ? "lg:grid-cols-3" : report.summary.length === 5 ? "lg:grid-cols-3 xl:grid-cols-5" : "xl:grid-cols-4")}>
          {report.summary.map((s) => (
            <Card key={s.label} className="p-4">
              <p className="text-sm text-muted-foreground">{s.label}</p>
              <p className="mt-1 text-xl font-semibold">{s.type === "money" ? formatGnf(s.value) : formatValue(s.type, s.value)}</p>
            </Card>
          ))}
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 text-sm text-muted-foreground">
          <span>{report.filters.map((f) => `${f.label} : ${f.value}`).join(" · ")}</span>
          <span>
            {report.rows.length.toLocaleString("fr-FR")} ligne{report.rows.length > 1 ? "s" : ""}
            {fetching && <Loader2 className="ml-2 inline size-4 animate-spin" aria-label="Mise à jour…" />}
          </span>
        </div>
        {report.rows.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-14 text-center text-muted-foreground">
            <PackageSearch className="size-9" />
            <p className="mt-2">{report.emptyMessage}</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {report.columns.map((c) => (
                  <TableHead key={c.key} className={cn("whitespace-nowrap", numeric(c.type) && "text-right")}>
                    {c.header}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((row, i) => (
                <TableRow key={i}>
                  {report.columns.map((c) => {
                    const text = formatValue(c.type, row[c.key] ?? null);
                    return (
                      <TableCell key={c.key} className={cn(numeric(c.type) ? "text-right whitespace-nowrap tabular-nums" : c.type === "date" || c.type === "datetime" ? "whitespace-nowrap tabular-nums" : c.width && c.width > 1 ? "min-w-48" : "whitespace-nowrap")}>
                        {(c.key === "state" || c.key === "status") && STATE_TONES[text] ? <span className={cn("rounded px-1.5 py-0.5 text-xs font-medium", STATE_TONES[text])}>{text}</span> : text}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
            {report.totals && (
              <TableFooter>
                <TableRow>
                  {report.columns.map((c, i) => (
                    <TableCell key={c.key} className={cn("font-semibold", numeric(c.type) && "text-right whitespace-nowrap tabular-nums")}>
                      {i === 0 && report.totals![c.key] == null ? "Total" : formatValue(c.type, report.totals![c.key] ?? null)}
                    </TableCell>
                  ))}
                </TableRow>
              </TableFooter>
            )}
          </Table>
        )}
        {(report.rows.length > PREVIEW_ROWS || report.truncated) && (
          <p className="border-t px-4 py-2.5 text-sm text-muted-foreground">
            {report.rows.length > PREVIEW_ROWS && `Aperçu des ${PREVIEW_ROWS} premières lignes : le PDF et l'Excel contiennent les ${report.rows.length.toLocaleString("fr-FR")} lignes. `}
            {report.truncated && "Le rapport est limité à 5 000 lignes : réduisez la période ou ajoutez un filtre."}
          </p>
        )}
      </Card>
    </div>
  );
}
