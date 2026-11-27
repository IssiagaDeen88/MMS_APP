import { STOCK_MOVEMENT_LABELS, STOCK_MOVEMENT_TYPES } from "@micka/shared";
import { Download, Loader2 } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useAuth } from "@/features/auth/auth-context";
import { downloadFile } from "@/lib/api-files";
import { MovementsTable } from "./movements-table";
import { useMovements } from "./stock-api";

/** Journal général des mouvements de stock (filtres gardés dans l'adresse). */
export function MovementsPage() {
  const { hasPermission } = useAuth();
  const [params, setParams] = useSearchParams();
  const [exporting, setExporting] = useState(false);
  const filters = { type: params.get("type") ?? "", from: params.get("du") ?? "", to: params.get("au") ?? "", page: Number(params.get("page") ?? 1) };
  const movements = useMovements(filters);

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next, { replace: true });
  };

  async function exportCsv() {
    setExporting(true);
    try {
      const query = new URLSearchParams({ ...(filters.type && { type: filters.type }), ...(filters.from && { from: filters.from }), ...(filters.to && { to: filters.to }) });
      await downloadFile(`/stock/movements/export?${query}`, "mouvements-stock.csv");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export impossible.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <div className="grid flex-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="mv-type">Type</Label>
            <NativeSelect id="mv-type" value={filters.type} onChange={(e) => set("type", e.target.value)}>
              <option value="">Tous les types</option>
              {STOCK_MOVEMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {STOCK_MOVEMENT_LABELS[t]}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mv-from">Du</Label>
            <Input id="mv-from" type="date" value={filters.from} onChange={(e) => set("du", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mv-to">Au</Label>
            <Input id="mv-to" type="date" value={filters.to} onChange={(e) => set("au", e.target.value)} />
          </div>
        </div>
        {hasPermission("stock.export") && (
          <Button variant="outline" onClick={exportCsv} disabled={exporting}>
            {exporting ? <Loader2 className="animate-spin" /> : <Download />}
            Exporter
          </Button>
        )}
      </div>
      <MovementsTable data={movements.data} loading={movements.isLoading} onPageChange={(page) => set("page", String(page))} />
    </div>
  );
}
