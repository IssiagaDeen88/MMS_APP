import { formatGnf, MONEY_FLOW_LABELS } from "@micka/shared";
import { Download, Loader2, ScrollText } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-context";
import { downloadFile } from "@/lib/api-files";
import { formatDateTime } from "@/lib/format";
import { financeQueryString, useFinanceMethods, useJournal, type JournalEntry } from "./api";
import { Amount, Empty, LoadError, Loading, MethodSelect, PeriodBar, Summary, useFilters } from "./finance-bits";

/** Lien vers l'opération d'origine, quand elle a sa propre page. */
function sourceLink(e: JournalEntry): string | null {
  switch (e.sourceType) {
    case "sale":
      return `/ventes/${e.sourceId}`;
    case "service_order":
      return `/services/prestations/${e.sourceId}`;
    case "expense":
      return `/finances/depenses?voir=${e.sourceId}`;
    case "cash_session":
      return `/ventes/sessions/${e.sourceId}`;
    case "supplier_payment":
      return "/achats/reglements";
    case "fund_transfer":
      return "/finances/transferts";
    default:
      return null;
  }
}

function Operation({ e }: { e: JournalEntry }) {
  const to = sourceLink(e);
  const text = e.label || e.kindLabel;
  return (
    <div className="min-w-0">
      {to ? (
        <Link to={to} className="font-medium text-primary hover:underline">
          {text}
        </Link>
      ) : (
        <span className="font-medium">{text}</span>
      )}
      <span className="block text-xs text-muted-foreground">
        {e.kindLabel}
        {e.reference && ` · réf. ${e.reference}`}
      </span>
    </div>
  );
}

export function JournalPage() {
  const { hasPermission } = useAuth();
  const filters = useFilters();
  const methods = useFinanceMethods();
  const [exporting, setExporting] = useState(false);
  const query = {
    from: filters.get("du"),
    to: filters.get("au"),
    paymentMethodId: filters.get("mode"),
    kind: filters.get("nature"),
    direction: filters.get("sens"),
    page: filters.page,
  };
  const journal = useJournal(query);

  async function exportCsv() {
    setExporting(true);
    try {
      await downloadFile(`/finance/journal/export?${financeQueryString({ ...query, page: undefined })}`, "journal-tresorerie.csv");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export impossible.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Toutes les entrées et sorties d'argent, de la plus récente à la plus ancienne. Cliquez sur une opération pour l'ouvrir.</p>
      <PeriodBar filters={filters}>
        <MethodSelect methods={methods.data ?? []} value={query.paymentMethodId} onChange={(v) => filters.set("mode", v)} placeholder="Tous les modes" />
        <NativeSelect value={query.kind} onChange={(e) => filters.set("nature", e.target.value)} aria-label="Nature">
          <option value="">Toutes les natures</option>
          {Object.entries(MONEY_FLOW_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect value={query.direction} onChange={(e) => filters.set("sens", e.target.value)} aria-label="Sens">
          <option value="">Entrées et sorties</option>
          <option value="in">Entrées</option>
          <option value="out">Sorties</option>
        </NativeSelect>
        {hasPermission("finance.export") && (
          <Button variant="outline" onClick={exportCsv} disabled={exporting} aria-label="Exporter (CSV)">
            {exporting ? <Loader2 className="animate-spin" /> : <Download />}
            Exporter
          </Button>
        )}
      </PeriodBar>

      {journal.data && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Summary label="Entrées" value={formatGnf(journal.data.summary.received)} />
          <Summary label="Sorties" value={formatGnf(journal.data.summary.paid)} />
          <Summary label="Différence" value={formatGnf(journal.data.summary.received - journal.data.summary.paid)} tone={journal.data.summary.received - journal.data.summary.paid < 0} />
        </div>
      )}

      {journal.isError ? (
        <LoadError error={journal.error} fallback="Impossible de charger le journal." />
      ) : !journal.data ? (
        <Loading />
      ) : journal.data.items.length === 0 ? (
        <Empty icon={<ScrollText />} title="Aucune opération" text="Aucune entrée ni sortie d'argent ne correspond à ces filtres." />
      ) : (
        <>
          <Card className="hidden overflow-hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Date</TableHead>
                  <TableHead>Opération</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>Par</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {journal.data.items.map((e, i) => (
                  <TableRow key={`${e.sourceType}-${e.sourceId}-${e.paymentMethodId}-${i}`}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(e.at)}</TableCell>
                    <TableCell>
                      <Operation e={e} />
                    </TableCell>
                    <TableCell>{e.method}</TableCell>
                    <TableCell className="text-muted-foreground">{e.by}</TableCell>
                    <TableCell className="text-right font-medium">
                      <Amount value={e.amount} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <div className="md:hidden">
            {journal.data.items.map((e, i) => (
              <Card key={`${e.sourceType}-${e.sourceId}-${e.paymentMethodId}-${i}`} className="mb-3 flex items-start justify-between gap-3 p-3">
                <div className="min-w-0">
                  <Operation e={e} />
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatDateTime(e.at)} · {e.method}
                  </p>
                </div>
                <Amount value={e.amount} className="font-semibold" />
              </Card>
            ))}
          </div>
          <Pagination page={journal.data.page} pageCount={journal.data.pageCount} total={journal.data.total} onPageChange={(p) => filters.set("page", String(p))} noun="opération" />
        </>
      )}
    </div>
  );
}
