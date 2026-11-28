import { formatGnf } from "@micka/shared";
import { ArrowLeftRight, ArrowRight, Ban, Check, FolderTree, Loader2, Pencil, Plus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Pagination } from "@/components/pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useExpenseCategories, useFinanceActions, useTransfers, type ExpenseCategory, type FundTransfer } from "./api";
import { Empty, errorText, FormError, LoadError, Loading, PeriodBar, ReasonDialog, useFilters } from "./finance-bits";

// ---------------------------------------------------------------------------
// Transferts entre modes
// ---------------------------------------------------------------------------

export function TransfersPage() {
  const filters = useFilters();
  const transfers = useTransfers({ from: filters.get("du"), to: filters.get("au"), page: filters.page });
  const { cancelTransfer } = useFinanceActions();
  const [cancelling, setCancelling] = useState<FundTransfer | null>(null);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Mouvements d'un mode vers un autre (ex. retrait Orange Money converti en espèces). Pour en faire un, utilisez « Transfert entre modes » dans l'onglet Trésorerie.
      </p>
      <PeriodBar filters={filters} />
      {transfers.isError ? (
        <LoadError error={transfers.error} fallback="Impossible de charger les transferts." />
      ) : !transfers.data ? (
        <Loading />
      ) : transfers.data.items.length === 0 ? (
        <Empty icon={<ArrowLeftRight />} title="Aucun transfert" text="Aucun transfert entre modes de paiement sur cette période." />
      ) : (
        <>
          <Card className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Date</TableHead>
                  <TableHead>Transfert</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                  <TableHead>Par</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {transfers.data.items.map((t) => (
                  <TableRow key={t.id} className={cn(t.cancellation && "opacity-60")}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(t.createdAt)}</TableCell>
                    <TableCell>
                      <span className="flex items-center gap-1.5 font-medium">
                        {t.from.name} <ArrowRight className="size-3.5 text-muted-foreground" /> {t.to.name}
                        {t.cancellation && <Badge variant="muted">Annulé</Badge>}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {[t.reference && `réf. ${t.reference}`, t.cashRegister && `caisse « ${t.cashRegister} »`, t.note, t.cancellation && `annulé par ${t.cancellation.by} : ${t.cancellation.reason ?? ""}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap">{formatGnf(t.amount)}</TableCell>
                    <TableCell className="text-muted-foreground">{t.createdBy}</TableCell>
                    <TableCell className="text-right">
                      {t.canCancel && (
                        <Button size="sm" variant="ghost" onClick={() => setCancelling(t)}>
                          <Ban />
                          Annuler
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Pagination page={transfers.data.page} pageCount={transfers.data.pageCount} total={transfers.data.total} onPageChange={(p) => filters.set("page", String(p))} noun="transfert" />
        </>
      )}
      {cancelling && (
        <ReasonDialog
          title="Annuler le transfert"
          description={`${formatGnf(cancelling.amount)} reviennent de « ${cancelling.to.name} » vers « ${cancelling.from.name} ». Le transfert reste visible, marqué annulé.`}
          confirmLabel="Annuler le transfert"
          destructive
          placeholder="Ex. erreur de montant"
          onConfirm={async (reason) => {
            await cancelTransfer.mutateAsync({ id: cancelling.id, reason });
            toast.success("Transfert annulé.");
          }}
          onClose={() => setCancelling(null)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Catégories de dépenses
// ---------------------------------------------------------------------------

export function ExpenseCategoriesPage() {
  const categories = useExpenseCategories();
  const { createCategory } = useFinanceActions();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Saisissez le nom de la catégorie.");
    try {
      await createCategory.mutateAsync(name.trim());
      toast.success(`Catégorie « ${name.trim()} » ajoutée.`);
      setName("");
    } catch (err) {
      setError(errorText(err, "Ajout impossible."));
    }
  }

  return (
    <div className="max-w-2xl space-y-4">
      <p className="text-sm text-muted-foreground">Les catégories classent les dépenses (loyer, électricité, carburant…). Une catégorie désactivée n'est plus proposée, ses dépenses restent visibles.</p>
      <form onSubmit={add} className="flex gap-2" noValidate>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nouvelle catégorie" maxLength={80} aria-label="Nom de la nouvelle catégorie" />
        <Button type="submit" disabled={createCategory.isPending}>
          {createCategory.isPending ? <Loader2 className="animate-spin" /> : <Plus />}
          Ajouter
        </Button>
      </form>
      <FormError error={error} />
      {categories.isError ? (
        <LoadError error={categories.error} fallback="Impossible de charger les catégories." />
      ) : !categories.data ? (
        <Loading />
      ) : categories.data.length === 0 ? (
        <Empty icon={<FolderTree />} title="Aucune catégorie" text="Créez les catégories de dépenses de l'entreprise." />
      ) : (
        <Card className="divide-y">
          {categories.data.map((c) => (
            <CategoryRow key={c.id} category={c} />
          ))}
        </Card>
      )}
    </div>
  );
}

function CategoryRow({ category }: { category: ExpenseCategory }) {
  const { updateCategory } = useFinanceActions();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(category.name);

  async function save(patch: { name?: string; isActive?: boolean }) {
    try {
      await updateCategory.mutateAsync({ id: category.id, ...patch });
      setEditing(false);
    } catch (err) {
      toast.error(errorText(err, "Modification impossible."));
    }
  }

  return (
    <div className={cn("flex items-center justify-between gap-3 px-4 py-3", !category.isActive && "opacity-60")}>
      {editing ? (
        <form
          className="flex flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && name.trim() !== category.name) void save({ name: name.trim() });
            else setEditing(false);
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus aria-label="Nom de la catégorie" />
          <Button type="submit" size="icon" aria-label="Enregistrer" disabled={updateCategory.isPending}>
            <Check />
          </Button>
          <Button type="button" size="icon" variant="ghost" aria-label="Annuler" onClick={() => (setEditing(false), setName(category.name))}>
            <X />
          </Button>
        </form>
      ) : (
        <>
          <div>
            <p className="font-medium">
              {category.name}
              {!category.isActive && <span className="ml-2 text-xs font-normal text-muted-foreground">(désactivée)</span>}
            </p>
            <p className="text-xs text-muted-foreground">
              {category.expensesCount} dépense{category.expensesCount > 1 ? "s" : ""}
            </p>
          </div>
          <div className="flex gap-1">
            <Button size="icon" variant="ghost" aria-label={`Renommer ${category.name}`} onClick={() => setEditing(true)}>
              <Pencil />
            </Button>
            <Button size="sm" variant="outline" onClick={() => save({ isActive: !category.isActive })} disabled={updateCategory.isPending}>
              {category.isActive ? "Désactiver" : "Réactiver"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
