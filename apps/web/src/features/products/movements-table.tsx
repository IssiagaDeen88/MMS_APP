import { formatGnf } from "@micka/shared";
import { History, Loader2 } from "lucide-react";
import { Link } from "react-router";
import { Pagination } from "@/components/pagination";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Page } from "@/features/users/types";
import type { Movement } from "./stock-api";

const qty = (q: number, unit: string | null) => `${q > 0 ? "+" : ""}${q.toLocaleString("fr-FR", { maximumFractionDigits: 3 })}${unit ? ` ${unit}` : ""}`;

/** Tableau des mouvements de stock (fiche produit et journal général). */
export function MovementsTable({
  data,
  loading,
  showProduct = true,
  onPageChange,
}: {
  data: Page<Movement> | undefined;
  loading: boolean;
  showProduct?: boolean;
  onPageChange: (page: number) => void;
}) {
  if (loading && !data) {
    return (
      <Card className="flex items-center justify-center gap-3 py-12 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Chargement…
      </Card>
    );
  }
  if (!data || data.items.length === 0) {
    return (
      <Card className="flex flex-col items-center py-12 text-center">
        <History className="size-9 text-muted-foreground" />
        <p className="mt-2 font-medium">Aucun mouvement</p>
      </Card>
    );
  }

  return (
    <>
      <Card className="hidden overflow-hidden md:block">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Date</TableHead>
              <TableHead>Type</TableHead>
              {showProduct && <TableHead>Produit</TableHead>}
              <TableHead className="text-right">Quantité</TableHead>
              <TableHead className="text-right">Coût unitaire</TableHead>
              <TableHead className="text-right">Stock après</TableHead>
              <TableHead>Motif</TableHead>
              <TableHead>Par</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((m) => (
              <TableRow key={m.id}>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(m.createdAt)}</TableCell>
                <TableCell>
                  <Badge variant={m.quantity > 0 ? "success" : "outline"}>{m.typeLabel}</Badge>
                </TableCell>
                {showProduct && (
                  <TableCell>
                    <Link to={`/produits/${m.product.id}`} className="font-medium hover:underline">
                      {m.product.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{m.product.reference}</span>
                  </TableCell>
                )}
                <TableCell className={cn("text-right font-semibold whitespace-nowrap", m.quantity > 0 ? "text-success" : "text-destructive")}>
                  {qty(m.quantity, m.product.unit)}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">{formatGnf(m.unitCost)}</TableCell>
                <TableCell className="text-right whitespace-nowrap">{qty(m.balanceAfter, m.product.unit).replace(/^\+/, "")}</TableCell>
                <TableCell className="max-w-56 truncate text-muted-foreground" title={m.reason ?? undefined}>
                  {m.reason ?? "—"}
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{m.createdBy.fullName}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <div className="space-y-2 md:hidden">
        {data.items.map((m) => (
          <Card key={m.id} className="p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Badge variant={m.quantity > 0 ? "success" : "outline"}>{m.typeLabel}</Badge>
                {showProduct && <p className="mt-1 truncate font-medium">{m.product.name}</p>}
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatDateTime(m.createdAt)} · {m.createdBy.fullName}
                </p>
                {m.reason && <p className="mt-1 text-xs">{m.reason}</p>}
              </div>
              <div className="text-right">
                <p className={cn("font-semibold whitespace-nowrap", m.quantity > 0 ? "text-success" : "text-destructive")}>{qty(m.quantity, m.product.unit)}</p>
                <p className="text-xs text-muted-foreground">stock : {qty(m.balanceAfter, m.product.unit).replace(/^\+/, "")}</p>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Pagination page={data.page} pageCount={data.pageCount} total={data.total} onPageChange={onPageChange} noun="mouvement" />
    </>
  );
}
