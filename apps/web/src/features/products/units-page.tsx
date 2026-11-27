import { AlertCircle, ListPlus, Loader2, Pencil, Plus, Ruler, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field, Toggle } from "@/components/form-section";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { useUnitMutations, useUnits, type Unit } from "./api";

const errorMessage = (err: unknown) => (err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");

function UnitDialog({ unit, onClose }: { unit: Unit | "new"; onClose: () => void }) {
  const { create, update } = useUnitMutations();
  const isNew = unit === "new";
  const [name, setName] = useState(isNew ? "" : unit.name);
  const [symbol, setSymbol] = useState(isNew ? "" : unit.symbol);
  const [allowsDecimal, setAllowsDecimal] = useState(isNew ? false : unit.allowsDecimal);
  const [error, setError] = useState<string | null>(null);
  const pending = create.isPending || update.isPending;
  const decimalLocked = !isNew && unit.productsCount > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !symbol.trim()) return setError("Le nom et le symbole sont obligatoires.");
    try {
      if (isNew) await create.mutateAsync({ name: name.trim(), symbol: symbol.trim(), allowsDecimal });
      else await update.mutateAsync({ id: unit.id, name: name.trim(), symbol: symbol.trim(), ...(!decimalLocked && { allowsDecimal }) });
      toast.success(isNew ? "Unité créée." : "Unité modifiée.");
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogTitle>{isNew ? "Nouvelle unité" : `Modifier « ${unit.name} »`}</DialogTitle>
        <form onSubmit={submit} noValidate className="space-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{error}</span>
            </Alert>
          )}
          <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
            <Field id="unit-name" label="Nom">
              <Input id="unit-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="Ex. Bouteille" />
            </Field>
            <Field id="unit-symbol" label="Symbole">
              <Input id="unit-symbol" value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="Ex. btl" />
            </Field>
          </div>
          <Toggle
            id="unit-decimal"
            checked={allowsDecimal}
            onChange={setAllowsDecimal}
            disabled={decimalLocked}
            label="Quantités décimales autorisées"
            description={decimalLocked ? "Verrouillé : l'unité est déjà utilisée par des produits." : "Ex. oui pour le kg (1,250 kg), non pour la pièce."}
          />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Annuler
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {isNew ? "Créer" : "Enregistrer"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function UnitsPage() {
  const { hasPermission } = useAuth();
  const editable = hasPermission("products.update");
  const units = useUnits();
  const { addCommon, remove } = useUnitMutations();
  const [editing, setEditing] = useState<Unit | "new" | null>(null);
  const [deleting, setDeleting] = useState<Unit | null>(null);

  async function addCommonUnits() {
    try {
      const res = await addCommon.mutateAsync();
      toast.success(res.added > 0 ? `${res.added} unité(s) ajoutée(s).` : "Toutes les unités courantes existent déjà.");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">Unités dans lesquelles les quantités sont comptées (pièce, kg, litre…).</p>
        {editable && (
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" onClick={addCommonUnits} disabled={addCommon.isPending}>
              {addCommon.isPending ? <Loader2 className="animate-spin" /> : <ListPlus />}
              Unités courantes
            </Button>
            <Button onClick={() => setEditing("new")}>
              <Plus />
              Nouvelle unité
            </Button>
          </div>
        )}
      </div>

      {units.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{errorMessage(units.error)}</span>
        </Alert>
      ) : !units.data ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      ) : units.data.length === 0 ? (
        <Card className="flex flex-col items-center py-14 text-center">
          <Ruler className="size-10 text-muted-foreground" />
          <p className="mt-3 font-medium">Aucune unité</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Cliquez sur « Unités courantes » pour ajouter en une fois pièce, kg, litre, mètre, carton, paquet et sac.
          </p>
        </Card>
      ) : (
        <Card className="divide-y">
          {units.data.map((u) => (
            <div key={u.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{u.name}</span>
                <Badge variant="outline">{u.symbol}</Badge>
                <Badge variant={u.allowsDecimal ? "default" : "muted"}>{u.allowsDecimal ? "Décimales" : "Entiers"}</Badge>
                <span className="text-xs text-muted-foreground">
                  {u.productsCount} produit{u.productsCount > 1 ? "s" : ""}
                </span>
              </div>
              {editable && (
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(u)}>
                    <Pencil />
                    Modifier
                  </Button>
                  {u.productsCount === 0 && (
                    <Button variant="ghost" size="icon" className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setDeleting(u)} aria-label={`Supprimer ${u.name}`}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </Card>
      )}

      {editing && <UnitDialog unit={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Supprimer l'unité « ${deleting?.name ?? ""} » ?`}
        description={<p>Aucun produit n'utilise cette unité : elle sera supprimée définitivement.</p>}
        confirmLabel="Supprimer"
        destructive
        pending={remove.isPending}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove.mutateAsync(deleting.id);
            toast.success("Unité supprimée.");
            setDeleting(null);
          } catch (err) {
            toast.error(errorMessage(err));
          }
        }}
      />
    </div>
  );
}
