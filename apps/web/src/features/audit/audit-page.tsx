import { AUDIT_MODULES, AUDIT_MODULE_KEYS, type AuditEntryItem } from "@micka/shared";
import { Download, Loader2, Lock, ScrollText, Search } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-context";
import { PeriodBar, useFilters } from "@/features/finance/finance-bits";
import { Empty, LoadError, Loading } from "@/features/purchases/purchase-bits";
import { downloadFile } from "@/lib/api-files";
import { formatDateTime } from "@/lib/format";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { auditQueryString, useAuditFilters, useAuditLog } from "./api";

/** Journal d'audit (sections 3.6 et 8.1) : qui a fait quoi, quand ; consultation seule. */

export function AuditPage() {
  const { hasPermission } = useAuth();
  const filters = useFilters();
  const options = useAuditFilters();
  const [search, setSearch] = useState(filters.get("q"));
  const debounced = useDebouncedValue(search.trim());
  const [selected, setSelected] = useState<AuditEntryItem | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (debounced !== filters.get("q")) filters.set("q", debounced);
  }, [debounced]);

  const query = {
    from: filters.get("du"),
    to: filters.get("au"),
    userId: filters.get("utilisateur"),
    module: filters.get("module"),
    action: filters.get("action"),
    q: filters.get("q"),
    page: filters.page,
  };
  const log = useAuditLog(query);
  const actions = (options.data?.actions ?? []).filter((a) => !query.module || a.module === query.module);

  async function exportCsv() {
    setExporting(true);
    try {
      await downloadFile(`/audit/export?${auditQueryString({ ...query, page: undefined })}`, "journal-audit.csv");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export impossible.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Journal d'audit</h1>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Lock className="size-3.5" />
            Toutes les opérations sensibles : qui, quoi, quand. Le journal ne peut être ni modifié ni supprimé.
          </p>
        </div>
        {hasPermission("audit.export") && (
          <Button variant="outline" onClick={exportCsv} disabled={exporting || !log.data?.total}>
            {exporting ? <Loader2 className="animate-spin" /> : <Download />}
            Exporter (Excel / CSV)
          </Button>
        )}
      </div>

      <Card className="space-y-3 p-4">
        <PeriodBar filters={filters} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="N° de document, nom, motif…" className="pl-8" aria-label="Rechercher" />
          </div>
          <NativeSelect value={query.userId} onChange={(e) => filters.set("utilisateur", e.target.value)} aria-label="Utilisateur">
            <option value="">Tous les utilisateurs</option>
            {options.data?.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect value={query.module} onChange={(e) => filters.setMany({ module: e.target.value, action: "" })} aria-label="Module">
            <option value="">Tous les modules</option>
            {AUDIT_MODULE_KEYS.map((m) => (
              <option key={m} value={m}>
                {AUDIT_MODULES[m].label}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect value={query.action} onChange={(e) => filters.set("action", e.target.value)} aria-label="Action">
            <option value="">Toutes les actions</option>
            {actions.map((a) => (
              <option key={a.action} value={a.action}>
                {a.label} ({a.count})
              </option>
            ))}
          </NativeSelect>
        </div>
      </Card>

      {log.isError ? (
        <LoadError error={log.error} fallback="Impossible de charger le journal d'audit." />
      ) : !log.data ? (
        <Loading />
      ) : log.data.items.length === 0 ? (
        <Empty icon={<ScrollText />} title="Aucune opération" text="Aucune opération ne correspond à ces filtres." />
      ) : (
        <>
          <Card className="hidden overflow-hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Date</TableHead>
                  <TableHead>Utilisateur</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Élément</TableHead>
                  <TableHead>Adresse IP</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {log.data.items.map((e) => (
                  <TableRow key={e.id} className="cursor-pointer" onClick={() => setSelected(e)}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(e.createdAt)}</TableCell>
                    <TableCell>{e.user?.fullName ?? <span className="text-muted-foreground">Système</span>}</TableCell>
                    <TableCell>
                      <span className="font-medium text-primary hover:underline">{e.actionLabel}</span>
                      {e.module && <span className="block text-xs text-muted-foreground">{AUDIT_MODULES[e.module].label}</span>}
                    </TableCell>
                    <TableCell>
                      {e.subject ?? "—"}
                      <span className="block text-xs text-muted-foreground">{e.entityLabel}</span>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{e.ipAddress ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <div className="md:hidden">
            {log.data.items.map((e) => (
              <button key={e.id} type="button" className="mb-3 block w-full text-left" onClick={() => setSelected(e)}>
                <Card className="p-3">
                  <p className="font-medium">{e.actionLabel}</p>
                  <p className="truncate text-sm">{e.subject ?? e.entityLabel}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatDateTime(e.createdAt)} · {e.user?.fullName ?? "Système"}
                  </p>
                </Card>
              </button>
            ))}
          </div>
          <Pagination page={log.data.page} pageCount={log.data.pageCount} total={log.data.total} onPageChange={(p) => filters.set("page", String(p))} noun="opération" />
        </>
      )}

      {selected && <AuditDetail entry={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Détail d'une opération : avant / après
// ---------------------------------------------------------------------------

/** « soldeApres » → « Solde apres », « fondDeCaisse » → « Fond de caisse ». */
const humanize = (key: string) => {
  const words = key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function Value({ value }: { value: unknown }): ReactNode {
  if (value === null || value === undefined || value === "") return <span className="text-muted-foreground">—</span>;
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  if (typeof value === "number") return value.toLocaleString("fr-FR");
  if (typeof value === "string") return /^\d{4}-\d{2}-\d{2}T/.test(value) ? formatDateTime(value) : value;
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-muted-foreground">aucun</span>;
    if (value.every((v) => typeof v !== "object" || v === null)) return value.map(String).join(", ");
    return (
      <ul className="space-y-1">
        {value.map((v, i) => (
          <li key={i} className="rounded border bg-muted/30 px-2 py-1">
            <Value value={v} />
          </li>
        ))}
      </ul>
    );
  }
  const entries = Object.entries(value as Record<string, unknown>);
  return (
    <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-3 gap-y-0.5">
      {entries.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{humanize(k)}</dt>
          <dd className="min-w-0 break-words">
            <Value value={v} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function AuditDetail({ entry, onClose }: { entry: AuditEntryItem; onClose: () => void }) {
  const hasBefore = entry.before !== null && typeof entry.before === "object" && Object.keys(entry.before as object).length > 0;
  const hasAfter = entry.after !== null && typeof entry.after === "object" && Object.keys(entry.after as object).length > 0;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogTitle>{entry.actionLabel}</DialogTitle>
        <DialogDescription>
          {formatDateTime(entry.createdAt)} · {entry.user?.fullName ?? "Système"}
          {entry.module && ` · ${AUDIT_MODULES[entry.module].label}`}
        </DialogDescription>
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-3 gap-y-0.5">
            <span className="text-muted-foreground">Élément</span>
            <span>
              {entry.entityLabel}
              {entry.subject && ` · ${entry.subject}`}
            </span>
            <span className="text-muted-foreground">Adresse IP</span>
            <span className="font-mono text-xs">{entry.ipAddress ?? "—"}</span>
            {entry.userAgent && (
              <>
                <span className="text-muted-foreground">Appareil</span>
                <span className="text-xs break-words text-muted-foreground">{entry.userAgent}</span>
              </>
            )}
          </div>
          {hasBefore && (
            <section>
              <h3 className="mb-1.5 font-semibold">Avant</h3>
              <div className="rounded-lg border p-3">
                <Value value={entry.before} />
              </div>
            </section>
          )}
          {hasAfter && (
            <section>
              <h3 className="mb-1.5 font-semibold">{hasBefore ? "Après" : "Détail"}</h3>
              <div className="rounded-lg border p-3">
                <Value value={entry.after} />
              </div>
            </section>
          )}
          {!hasBefore && !hasAfter && <p className="text-muted-foreground">Aucun détail enregistré pour cette opération.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
