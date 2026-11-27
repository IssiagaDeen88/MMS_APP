import { formatGnf } from "@micka/shared";
import { AlertCircle, AlertTriangle, Download, FileUp, Loader2, Plus, Search, Users, Wallet } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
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
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { cn } from "@/lib/utils";
import { listQueryString, partnerApiPath, usePartners, type Partner, type PartnerKind, type PartnerListParams } from "./api";
import { formatPhone, PARTNER_CONFIG } from "./config";
import { PartnerFormDialog } from "./partner-form-dialog";
import { PartnerImportDialog } from "./partner-import-dialog";

export const CustomersListPage = () => <PartnersListPage kind="customer" />;
export const SuppliersListPage = () => <PartnersListPage kind="supplier" />;

/** Solde dû, mis en évidence quand il n'est pas nul. */
export function BalanceAmount({ partner, className }: { partner: Partner; className?: string }) {
  if (partner.balance === 0) return <span className={cn("text-muted-foreground", className)}>—</span>;
  return <span className={cn("font-semibold", partner.balance > 0 ? "text-foreground" : "text-success", className)}>{formatGnf(partner.balance)}</span>;
}

function PartnersListPage({ kind }: { kind: PartnerKind }) {
  const config = PARTNER_CONFIG[kind];
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [dialog, setDialog] = useState<"new" | "import" | null>(null);
  const [exporting, setExporting] = useState(false);
  const q = useDebouncedValue(search.trim());

  const filters: PartnerListParams = {
    q,
    status: params.get("etat") || "active",
    balance: params.get("solde") ?? "",
    page: Number(params.get("page") ?? 1),
  };
  const list = usePartners(kind, filters);
  const filtered = !!(q || filters.balance || filters.status !== "active");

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
      await downloadFile(`${partnerApiPath(kind)}/export?${listQueryString({ ...filters, page: undefined })}`, config.exportName);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export impossible.");
    } finally {
      setExporting(false);
    }
  }

  const summary = list.data?.summary;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">{config.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{config.subtitle}</p>
        </div>
        <div className="flex gap-2">
          {hasPermission(config.perms.export) && (
            <Button variant="outline" onClick={exportCsv} disabled={exporting} aria-label="Exporter (CSV)">
              {exporting ? <Loader2 className="animate-spin" /> : <Download />}
              <span className="hidden lg:inline">Exporter</span>
            </Button>
          )}
          {hasPermission(config.perms.create) && (
            <>
              <Button variant="outline" onClick={() => setDialog("import")} aria-label="Importer (CSV)">
                <FileUp />
                <span className="hidden lg:inline">Importer</span>
              </Button>
              <Button onClick={() => setDialog("new")} aria-label={config.newLabel}>
                <Plus />
                <span className="hidden sm:inline">{config.newLabel}</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {summary && (
        <div className={cn("grid gap-3", kind === "customer" ? "sm:grid-cols-2" : "sm:grid-cols-1 lg:w-1/2")}>
          <button
            type="button"
            onClick={() => setFilter("solde", filters.balance === "due" ? "" : "due")}
            className={cn("rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/50", filters.balance === "due" && "border-primary ring-1 ring-primary")}
          >
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Wallet className="size-3.5" />
              {config.totalDueLabel}
            </p>
            <p className="mt-1 text-xl font-bold">{formatGnf(summary.totalDue)}</p>
            <p className="text-xs text-muted-foreground">
              {summary.dueCount} {summary.dueCount > 1 ? config.many : config.one} concerné{summary.dueCount > 1 ? "s" : ""}
            </p>
          </button>
          {kind === "customer" && (
            <button
              type="button"
              onClick={() => setFilter("solde", filters.balance === "over_limit" ? "" : "over_limit")}
              className={cn(
                "rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/50",
                filters.balance === "over_limit" && "border-primary ring-1 ring-primary",
              )}
            >
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <AlertTriangle className="size-3.5" />
                Plafond de crédit dépassé
              </p>
              <p className={cn("mt-1 text-xl font-bold", (summary.overLimitCount ?? 0) > 0 && "text-destructive")}>{summary.overLimitCount ?? 0}</p>
              <p className="text-xs text-muted-foreground">clients à relancer en priorité</p>
            </button>
          )}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            className="pl-9"
            placeholder={`Nom, téléphone${kind === "supplier" ? ", contact" : ""} ou e-mail…`}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              if (params.get("page")) setFilter("page", "");
            }}
          />
        </div>
        <NativeSelect className="sm:w-56" value={filters.balance} onChange={(e) => setFilter("solde", e.target.value)} aria-label="Solde">
          <option value="">Tous les soldes</option>
          <option value="due">{config.dueFilterLabel}</option>
          {kind === "customer" && <option value="over_limit">Plafond dépassé</option>}
        </NativeSelect>
        <NativeSelect className="sm:w-36" value={filters.status} onChange={(e) => setFilter("etat", e.target.value === "active" ? "" : e.target.value)} aria-label="État">
          <option value="active">Actifs</option>
          <option value="archived">Archivés</option>
          <option value="all">Tous</option>
        </NativeSelect>
      </div>

      {list.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{list.error instanceof ApiError ? list.error.message : `Impossible de charger les ${config.many}.`}</span>
        </Alert>
      ) : !list.data ? (
        <Card className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" /> Chargement…
        </Card>
      ) : list.data.items.length === 0 ? (
        <Card className="flex flex-col items-center py-16 text-center">
          <Users className="size-10 text-muted-foreground" />
          <p className="mt-3 font-medium">{filtered ? `Aucun ${config.one} trouvé` : `Aucun ${config.one} pour l'instant`}</p>
          <p className="text-sm text-muted-foreground">{filtered ? "Modifiez la recherche ou les filtres." : `Créez vos ${config.many} un par un, ou importez votre fichier Excel.`}</p>
          {!filtered && hasPermission(config.perms.create) && (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button onClick={() => setDialog("new")}>
                <Plus />
                {config.newLabel}
              </Button>
              <Button variant="outline" onClick={() => setDialog("import")}>
                <FileUp />
                Importer depuis Excel
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <>
          <Card className="hidden overflow-hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{kind === "customer" ? "Client" : "Fournisseur"}</TableHead>
                  <TableHead>Téléphone</TableHead>
                  <TableHead>{kind === "customer" ? "Adresse" : "Conditions de paiement"}</TableHead>
                  {kind === "customer" && <TableHead className="text-right">Plafond</TableHead>}
                  <TableHead className="text-right">{config.balanceLabel}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.data.items.map((p) => (
                  <TableRow key={p.id} className={p.archivedAt ? "opacity-60" : undefined}>
                    <TableCell>
                      <Link to={`${config.basePath}/${p.id}`} className="hover:underline">
                        <span className="block font-medium">{p.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {[p.contactName, p.email, p.archivedAt && "archivé"].filter(Boolean).join(" · ") || " "}
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{formatPhone(p.phone)}</TableCell>
                    <TableCell className="max-w-64 truncate text-muted-foreground">{(kind === "customer" ? p.address : p.paymentTerms) || "—"}</TableCell>
                    {kind === "customer" && (
                      <TableCell className="text-right whitespace-nowrap text-muted-foreground">{p.creditLimit ? formatGnf(p.creditLimit) : "Pas de crédit"}</TableCell>
                    )}
                    <TableCell className="text-right whitespace-nowrap">
                      <BalanceAmount partner={p} />
                      {p.overLimit && (
                        <Badge variant="destructive" className="ml-2">
                          Plafond dépassé
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          <div className="md:hidden">
            {list.data.items.map((p) => (
              <Link key={p.id} to={`${config.basePath}/${p.id}`}>
                <Card className={cn("mb-3 flex items-center gap-3 p-3", p.archivedAt && "opacity-60")}>
                  <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary font-semibold text-primary">
                    {p.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{p.name}</p>
                    <p className="text-xs text-muted-foreground">{formatPhone(p.phone)}</p>
                    {p.overLimit && (
                      <Badge variant="destructive" className="mt-1">
                        Plafond dépassé
                      </Badge>
                    )}
                  </div>
                  <div className="text-right text-sm">
                    {p.balance !== 0 && <p className="text-xs text-muted-foreground">{config.balanceLabel}</p>}
                    <BalanceAmount partner={p} />
                  </div>
                </Card>
              </Link>
            ))}
          </div>

          <Pagination page={list.data.page} pageCount={list.data.pageCount} total={list.data.total} onPageChange={(page) => setFilter("page", String(page))} noun={config.one} />
        </>
      )}

      {dialog === "new" && <PartnerFormDialog kind={kind} onClose={() => setDialog(null)} onCreated={(p) => navigate(`${config.basePath}/${p.id}`)} />}
      {dialog === "import" && <PartnerImportDialog kind={kind} onClose={() => setDialog(null)} />}
    </div>
  );
}
