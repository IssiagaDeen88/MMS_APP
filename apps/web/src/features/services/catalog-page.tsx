import { formatGnf } from "@micka/shared";
import { AlertCircle, BookOpen, Loader2, Pencil, Plus, Tag } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/form-section";
import { GnfInput } from "@/components/gnf-input";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useAuth } from "@/features/auth/auth-context";
import { cn } from "@/lib/utils";
import { useCatalogActions, useServiceCategories, useServices, type Service, type ServiceCategory } from "./api";
import { errorText } from "./service-bits";

/** Catalogue des services et tarifs ; catégories. */
export function ServiceCatalogPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("services.manage_catalog");
  const [showInactive, setShowInactive] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const services = useServices({ status: showInactive ? "all" : "active", categoryId: categoryId || undefined });
  const categories = useServiceCategories();
  const [editing, setEditing] = useState<Service | "new" | null>(null);
  const [editingCategory, setEditingCategory] = useState<ServiceCategory | "new" | null>(null);

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <NativeSelect className="w-auto" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Catégorie">
            <option value="">Toutes les catégories</option>
            {categories.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
            Afficher les services désactivés
          </label>
          {canManage && (
            <Button className="ml-auto" onClick={() => setEditing("new")}>
              <Plus />
              Nouveau service
            </Button>
          )}
        </div>
        {services.isError ? (
          <Alert variant="destructive">
            <AlertCircle />
            <span>{errorText(services.error, "Impossible de charger le catalogue.")}</span>
          </Alert>
        ) : !services.data ? (
          <Card className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
            <Loader2 className="size-5 animate-spin" /> Chargement…
          </Card>
        ) : services.data.length === 0 ? (
          <Card className="flex flex-col items-center py-16 text-center">
            <BookOpen className="size-10 text-muted-foreground" />
            <p className="mt-3 font-medium">Aucun service</p>
            <p className="max-w-md text-sm text-muted-foreground">Ajoutez les prestations proposées (réparation, impression, transfert d'argent…) avec leur tarif.</p>
          </Card>
        ) : (
          <Card className="divide-y">
            {services.data.map((s) => (
              <div key={s.id} className={cn("flex items-start justify-between gap-3 p-4", !s.isActive && "opacity-60")}>
                <div className="min-w-0">
                  <p className="font-medium">
                    {s.name} {!s.isActive && <Badge variant="muted">Désactivé</Badge>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {s.category?.name ?? "Sans catégorie"} · {s.ordersCount} prestation{s.ordersCount > 1 ? "s" : ""}
                  </p>
                  {s.description && <p className="mt-1 text-sm text-muted-foreground">{s.description}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold whitespace-nowrap">{formatGnf(s.price)}</span>
                  {canManage && (
                    <Button variant="ghost" size="icon" aria-label={`Modifier ${s.name}`} onClick={() => setEditing(s)}>
                      <Pencil />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>

      <Card className="h-fit p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-semibold">
            <Tag className="size-4 text-primary" />
            Catégories
          </h2>
          {canManage && (
            <Button size="sm" variant="outline" onClick={() => setEditingCategory("new")}>
              <Plus />
              Ajouter
            </Button>
          )}
        </div>
        {categories.data?.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune catégorie (facultatif).</p>
        ) : (
          <ul className="divide-y text-sm">
            {categories.data?.map((c) => (
              <li key={c.id} className={cn("flex items-center justify-between gap-2 py-2", !c.isActive && "opacity-60")}>
                <span>
                  {c.name}
                  <span className="block text-xs text-muted-foreground">
                    {c.servicesCount} service{c.servicesCount > 1 ? "s" : ""}
                    {!c.isActive && " · désactivée"}
                  </span>
                </span>
                {canManage && (
                  <Button variant="ghost" size="icon" aria-label={`Modifier ${c.name}`} onClick={() => setEditingCategory(c)}>
                    <Pencil />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {editing && <ServiceDialog service={editing === "new" ? null : editing} categories={categories.data ?? []} onClose={() => setEditing(null)} />}
      {editingCategory && <CategoryDialog category={editingCategory === "new" ? null : editingCategory} onClose={() => setEditingCategory(null)} />}
    </div>
  );
}

function ServiceDialog({ service, categories, onClose }: { service: Service | null; categories: ServiceCategory[]; onClose: () => void }) {
  const { createService, updateService } = useCatalogActions();
  const [name, setName] = useState(service?.name ?? "");
  const [categoryId, setCategoryId] = useState(service?.category?.id ?? "");
  const [description, setDescription] = useState(service?.description ?? "");
  const [price, setPrice] = useState<number | null>(service?.price ?? null);
  const [isActive, setIsActive] = useState(service?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);
  const pending = createService.isPending || updateService.isPending;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Indiquez le nom du service.");
    if (price === null) return setError("Indiquez le tarif.");
    const body = { name: name.trim(), categoryId: categoryId || null, description: description.trim() || null, price };
    try {
      if (service) await updateService.mutateAsync({ id: service.id, ...body, isActive });
      else await createService.mutateAsync(body);
      toast.success(service ? "Service mis à jour." : "Service ajouté au catalogue.");
      onClose();
    } catch (err) {
      setError(errorText(err, "Enregistrement impossible."));
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent>
        <DialogTitle>{service ? `Modifier « ${service.name} »` : "Nouveau service"}</DialogTitle>
        <DialogDescription>Le tarif est proposé à chaque nouvelle prestation ; il reste modifiable au cas par cas.</DialogDescription>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{error}</span>
            </Alert>
          )}
          <Field id="svc-name" label="Nom">
            <Input id="svc-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. Réparation d'écran" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="svc-cat" label="Catégorie">
              <NativeSelect id="svc-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Sans catégorie</option>
                {categories
                  .filter((c) => c.isActive || c.id === categoryId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </NativeSelect>
            </Field>
            <Field id="svc-price" label="Tarif">
              <GnfInput id="svc-price" value={price} onChange={setPrice} />
            </Field>
          </div>
          <Field id="svc-desc" label="Description (facultatif)">
            <Input id="svc-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          {service && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
              Service proposé (décocher pour le désactiver)
            </label>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Annuler
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Enregistrer
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CategoryDialog({ category, onClose }: { category: ServiceCategory | null; onClose: () => void }) {
  const { createCategory, updateCategory } = useCatalogActions();
  const [name, setName] = useState(category?.name ?? "");
  const [isActive, setIsActive] = useState(category?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);
  const pending = createCategory.isPending || updateCategory.isPending;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Indiquez le nom de la catégorie.");
    try {
      if (category) await updateCategory.mutateAsync({ id: category.id, name: name.trim(), isActive });
      else await createCategory.mutateAsync(name.trim());
      onClose();
    } catch (err) {
      setError(errorText(err, "Enregistrement impossible."));
    }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent>
        <DialogTitle>{category ? "Modifier la catégorie" : "Nouvelle catégorie"}</DialogTitle>
        <DialogDescription>Pour regrouper les services (réparation, impression, transfert…).</DialogDescription>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{error}</span>
            </Alert>
          )}
          <Field id="cat-name" label="Nom">
            <Input id="cat-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          {category && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
              Catégorie active
            </label>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Annuler
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Enregistrer
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
