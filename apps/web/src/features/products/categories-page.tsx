import { AlertCircle, CornerDownRight, FolderTree, Loader2, Pencil, Plus, Power, PowerOff, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field } from "@/components/form-section";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { categoryTree, useCategories, useCategoryMutations, type Category } from "./api";

const errorMessage = (err: unknown) => (err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");

function CategoryDialog({ category, categories, onClose }: { category: Category | "new"; categories: Category[]; onClose: () => void }) {
  const { create, update } = useCategoryMutations();
  const isNew = category === "new";
  const [name, setName] = useState(isNew ? "" : category.name);
  const [parentId, setParentId] = useState(isNew ? "" : (category.parentId ?? ""));
  const [error, setError] = useState<string | null>(null);
  const pending = create.isPending || update.isPending;
  // Parents possibles : catégories de premier niveau (2 niveaux au maximum), sauf elle-même.
  const parents = categories.filter((c) => !c.parentId && (isNew || c.id !== category.id));
  const hasChildren = !isNew && category.childrenCount > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Le nom de la catégorie est obligatoire.");
    try {
      if (isNew) await create.mutateAsync({ name: name.trim(), parentId: parentId || null });
      else await update.mutateAsync({ id: category.id, name: name.trim(), parentId: parentId || null });
      toast.success(isNew ? "Catégorie créée." : "Catégorie modifiée.");
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogTitle>{isNew ? "Nouvelle catégorie" : `Modifier « ${category.name} »`}</DialogTitle>
        <DialogDescription>Deux niveaux possibles : catégorie, puis sous-catégorie (ex. Boissons › Jus).</DialogDescription>
        <form onSubmit={submit} noValidate className="space-y-4">
          <Field id="cat-name" label="Nom" error={error ?? undefined}>
            <Input id="cat-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="Ex. Boissons" />
          </Field>
          <Field id="cat-parent" label="Catégorie parente" hint={hasChildren ? "Cette catégorie a des sous-catégories : elle reste au premier niveau." : undefined}>
            <NativeSelect id="cat-parent" value={parentId} disabled={hasChildren} onChange={(e) => setParentId(e.target.value)}>
              <option value="">Aucune (catégorie principale)</option>
              {parents.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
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

export function CategoriesPage() {
  const { hasPermission } = useAuth();
  const editable = hasPermission("products.update");
  const categories = useCategories();
  const { update, remove } = useCategoryMutations();
  const [editing, setEditing] = useState<Category | "new" | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);

  async function toggle(c: Category) {
    try {
      await update.mutateAsync({ id: c.id, isActive: !c.isActive });
      toast.success(c.isActive ? "Catégorie désactivée." : "Catégorie réactivée.");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Une catégorie désactivée n'est plus proposée pour les nouveaux produits.</p>
        {editable && (
          <Button onClick={() => setEditing("new")} className="shrink-0">
            <Plus />
            Nouvelle catégorie
          </Button>
        )}
      </div>

      {categories.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{errorMessage(categories.error)}</span>
        </Alert>
      ) : !categories.data ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      ) : categories.data.length === 0 ? (
        <Card className="flex flex-col items-center py-14 text-center">
          <FolderTree className="size-10 text-muted-foreground" />
          <p className="mt-3 font-medium">Aucune catégorie</p>
          <p className="text-sm text-muted-foreground">Les catégories aident à classer et retrouver vos produits.</p>
        </Card>
      ) : (
        <Card className="divide-y">
          {categoryTree(categories.data).map((c) => (
            <div key={c.id} className={cn("flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between", c.depth && "bg-muted/30 pl-10", !c.isActive && "opacity-60")}>
              <div className="flex items-center gap-2">
                {c.depth ? <CornerDownRight className="size-4 text-muted-foreground" /> : <FolderTree className="size-4 text-primary" />}
                <span className="font-medium">{c.name}</span>
                <Link to={`/produits?categorie=${c.id}`} className="text-xs text-muted-foreground hover:underline">
                  {c.productsCount} produit{c.productsCount > 1 ? "s" : ""}
                </Link>
                {!c.isActive && <Badge variant="muted">Désactivée</Badge>}
              </div>
              {editable && (
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(c)}>
                    <Pencil />
                    Modifier
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => toggle(c)}>
                    {c.isActive ? <PowerOff /> : <Power />}
                    {c.isActive ? "Désactiver" : "Réactiver"}
                  </Button>
                  {c.productsCount === 0 && c.childrenCount === 0 && (
                    <Button variant="ghost" size="icon" className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setDeleting(c)} aria-label={`Supprimer ${c.name}`}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </Card>
      )}

      {editing && <CategoryDialog category={editing} categories={categories.data ?? []} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Supprimer « ${deleting?.name ?? ""} » ?`}
        description={<p>Cette catégorie ne contient aucun produit : elle sera supprimée définitivement.</p>}
        confirmLabel="Supprimer"
        destructive
        pending={remove.isPending}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove.mutateAsync(deleting.id);
            toast.success("Catégorie supprimée.");
            setDeleting(null);
          } catch (err) {
            toast.error(errorMessage(err));
          }
        }}
      />
    </div>
  );
}
