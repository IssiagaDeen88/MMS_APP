import { INVENTORY_STATUS_LABELS } from "@micka/shared";
import { AlertCircle, ClipboardList, Loader2, Plus } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Field } from "@/components/form-section";
import { Pagination } from "@/components/pagination";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { categoryTree, useCategories } from "./api";
import { useInventories, useInventoryMutations, type InventorySummaryRow } from "./stock-api";

export function InventoryStatusBadge({ status }: { status: InventorySummaryRow["status"] }) {
  return <Badge variant={status === "DRAFT" ? "warning" : status === "VALIDATED" ? "success" : "muted"}>{INVENTORY_STATUS_LABELS[status]}</Badge>;
}

function NewInventoryDialog({ onClose }: { onClose: () => void }) {
  const categories = useCategories();
  const { create } = useInventoryMutations();
  const navigate = useNavigate();
  const [categoryId, setCategoryId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const inventory = await create.mutateAsync({ categoryId: categoryId || null, note });
      navigate(`/produits/inventaires/${inventory.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === "INVENTORY_OPEN") {
        const id = (err.details as { inventoryId?: string } | undefined)?.inventoryId;
        if (id) return navigate(`/produits/inventaires/${id}`);
      }
      setError(err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !create.isPending && onClose()}>
      <DialogContent>
        <DialogTitle>Nouvel inventaire</DialogTitle>
        <DialogDescription>
          Les quantités attendues sont figées à l'ouverture. Les ventes faites pendant le comptage restent prises en compte à la validation.
        </DialogDescription>
        <form onSubmit={submit} noValidate className="space-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{error}</span>
            </Alert>
          )}
          <Field id="inv-category" label="Produits à compter">
            <NativeSelect id="inv-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Tous les produits suivis en stock</option>
              {categoryTree(categories.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.depth ? "    └ " : "Catégorie : "}
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="inv-note" label="Note (facultatif)">
            <Input id="inv-note" value={note} placeholder="Ex. inventaire de fin de mois" onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={create.isPending}>
              Annuler
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending && <Loader2 className="animate-spin" />}
              Ouvrir l'inventaire
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function InventoriesPage() {
  const { hasPermission } = useAuth();
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const inventories = useInventories(page);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Comptage physique du stock : les écarts validés deviennent des ajustements tracés.</p>
        {hasPermission("stock.inventory") && (
          <Button onClick={() => setCreating(true)} className="shrink-0">
            <Plus />
            Nouvel inventaire
          </Button>
        )}
      </div>

      {inventories.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{inventories.error instanceof ApiError ? inventories.error.message : "Impossible de charger les inventaires."}</span>
        </Alert>
      ) : !inventories.data ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      ) : inventories.data.items.length === 0 ? (
        <Card className="flex flex-col items-center py-14 text-center">
          <ClipboardList className="size-10 text-muted-foreground" />
          <p className="mt-3 font-medium">Aucun inventaire</p>
          <p className="text-sm text-muted-foreground">Ouvrez un inventaire pour compter votre stock et corriger les écarts.</p>
        </Card>
      ) : (
        <>
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Ouvert le</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead className="text-right">Comptés</TableHead>
                  <TableHead className="hidden sm:table-cell">Par</TableHead>
                  <TableHead className="hidden md:table-cell">Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {inventories.data.items.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell>
                      <Link to={`/produits/inventaires/${inv.id}`} className="font-medium hover:underline">
                        {formatDateTime(inv.createdAt)}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <InventoryStatusBadge status={inv.status} />
                    </TableCell>
                    <TableCell className="text-right">
                      {inv.countedCount} / {inv.linesCount}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">{inv.createdBy}</TableCell>
                    <TableCell className="hidden max-w-64 truncate text-muted-foreground md:table-cell">{inv.note ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Pagination page={inventories.data.page} pageCount={inventories.data.pageCount} total={inventories.data.total} onPageChange={setPage} noun="inventaire" />
        </>
      )}

      {creating && <NewInventoryDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
