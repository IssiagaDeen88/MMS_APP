import { formatGnf } from "@micka/shared";
import { AlertCircle, AlertTriangle, Boxes, Coins, Loader2, XCircle } from "lucide-react";
import { Link } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { useStockSummary } from "./stock-api";

function Stat({ icon: Icon, label, value, tone, to }: { icon: typeof Coins; label: string; value: string; tone: string; to?: string }) {
  const content = (
    <Card className={cn("flex items-center gap-4 p-5", to && "transition-colors hover:border-primary/40")}>
      <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-xl", tone)}>
        <Icon className="size-6" />
      </span>
      <span>
        <span className="block text-sm text-muted-foreground">{label}</span>
        <span className="block text-2xl font-bold">{value}</span>
      </span>
    </Card>
  );
  return to ? <Link to={to}>{content}</Link> : content;
}

/** Alertes de stock et valeur du stock au CUMP, par catégorie. */
export function StockOverviewPage() {
  const summary = useStockSummary();

  if (summary.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <span>{summary.error instanceof ApiError ? summary.error.message : "Impossible de charger la synthèse du stock."}</span>
      </Alert>
    );
  }
  if (!summary.data) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Chargement…
      </div>
    );
  }
  const s = summary.data;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Coins} label="Valeur du stock (CUMP)" value={formatGnf(s.totalValue)} tone="bg-secondary text-primary" />
        <Stat icon={Boxes} label="Produits suivis" value={String(s.products)} tone="bg-muted text-foreground" to="/produits" />
        <Stat icon={AlertTriangle} label="Stock faible" value={String(s.low)} tone="bg-warning/15 text-amber-700" to="/produits?alerte=low" />
        <Stat icon={XCircle} label="En rupture" value={String(s.out)} tone="bg-destructive/10 text-destructive" to="/produits?alerte=out" />
      </div>

      <Card className="overflow-hidden">
        <div className="border-b p-5">
          <h2 className="font-semibold">Valeur du stock par catégorie</h2>
          <p className="text-sm text-muted-foreground">Quantités en stock × coût unitaire moyen pondéré (CUMP).</p>
        </div>
        {s.byCategory.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">Aucun produit suivi en stock.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Catégorie</TableHead>
                <TableHead className="text-right">Produits</TableHead>
                <TableHead className="text-right">Stock faible</TableHead>
                <TableHead className="text-right">Rupture</TableHead>
                <TableHead className="text-right">Valeur</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.byCategory.map((c) => (
                <TableRow key={c.categoryId ?? "none"}>
                  <TableCell className="font-medium">
                    {c.categoryId ? (
                      <Link to={`/produits?categorie=${c.categoryId}`} className="hover:underline">
                        {c.category}
                      </Link>
                    ) : (
                      c.category
                    )}
                  </TableCell>
                  <TableCell className="text-right">{c.products}</TableCell>
                  <TableCell className={cn("text-right", c.low > 0 && "font-semibold text-amber-700")}>{c.low}</TableCell>
                  <TableCell className={cn("text-right", c.out > 0 && "font-semibold text-destructive")}>{c.out}</TableCell>
                  <TableCell className="text-right font-semibold whitespace-nowrap">{formatGnf(c.value)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
