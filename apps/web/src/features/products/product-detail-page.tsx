import { formatGnf } from "@micka/shared";
import { AlertCircle, Archive, ArchiveRestore, ArrowDownToLine, ArrowLeft, ArrowUpFromLine, ImageUp, Loader2, Pencil, Scale, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { resizeImage } from "@/lib/image";
import { useProduct, useProductMutations, type ProductDetail } from "./api";
import { formatQuantity, NoImage, StockBadge } from "./product-bits";
import { ProductForm } from "./product-form";
import { MovementsTable } from "./movements-table";
import { useMovements } from "./stock-api";
import { StockOperationDialog, type StockOperation } from "./stock-operation-dialog";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </div>
  );
}

function ImageCard({ product, editable }: { product: ProductDetail; editable: boolean }) {
  const { uploadImage, removeImage } = useProductMutations();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      // Réduite dans le navigateur (800 px, WebP) avant l'envoi.
      await uploadImage.mutateAsync({ id: product.id, image: await resizeImage(file) });
      toast.success("Image enregistrée.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Envoi de l'image impossible.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <Card className="overflow-hidden">
      <div className="aspect-square bg-muted">
        {product.imageUrl ? <img src={product.imageUrl} alt={product.name} className="size-full object-contain" /> : <NoImage />}
      </div>
      {editable && (
        <div className="flex gap-2 border-t p-3">
          <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          <Button variant="outline" size="sm" className="flex-1" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className="animate-spin" /> : <ImageUp />}
            {product.imageUrl ? "Changer" : "Ajouter une image"}
          </Button>
          {product.imageUrl && (
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={removeImage.isPending}
              onClick={async () => {
                await removeImage.mutateAsync(product.id);
                toast.success("Image retirée.");
              }}
              aria-label="Retirer l'image"
            >
              <Trash2 />
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

export function ProductDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const product = useProduct(id);
  const { update, archive } = useProductMutations();
  const [editing, setEditing] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [operation, setOperation] = useState<StockOperation | null>(null);
  const [movementsPage, setMovementsPage] = useState(1);
  const movements = useMovements({ productId: id, page: movementsPage }, hasPermission("stock.view"));

  if (product.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <span>{product.error instanceof ApiError ? product.error.message : "Impossible de charger le produit."}</span>
      </Alert>
    );
  }
  if (!product.data) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Chargement…
      </div>
    );
  }

  const p = product.data;
  const archived = !!p.archivedAt;
  const canEdit = hasPermission("products.update") && !archived;

  if (editing) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <h2 className="text-xl font-semibold">Modifier « {p.name} »</h2>
        <ProductForm
          product={p}
          onCancel={() => setEditing(false)}
          onSubmit={async (body) => {
            await update.mutateAsync({ id: p.id, ...body });
            toast.success("Produit enregistré.");
            setEditing(false);
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="ghost" size="sm" className="-ml-2 w-fit" onClick={() => navigate(-1)}>
          <ArrowLeft />
          Retour
        </Button>
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil />
              Modifier
            </Button>
          )}
          {hasPermission("products.delete") && (
            <Button variant="ghost" className={archived ? undefined : "text-destructive hover:bg-destructive/10 hover:text-destructive"} onClick={() => setConfirmArchive(true)}>
              {archived ? <ArchiveRestore /> : <Archive />}
              {archived ? "Restaurer" : "Archiver"}
            </Button>
          )}
        </div>
      </div>

      {archived && (
        <Alert variant="warning">
          <Archive />
          <span>Produit archivé le {formatDateTime(p.archivedAt)} : il n'apparaît plus dans les ventes. Son historique est conservé.</span>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <ImageCard product={p} editable={canEdit} />

        <div className="space-y-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-2xl font-bold">{p.name}</h2>
              <StockBadge status={p.stockStatus} />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Réf. {p.reference}
              {p.barcode && ` · Code-barres ${p.barcode}`}
              {p.category && ` · ${p.category.name}`}
            </p>
            {p.description && <p className="mt-3 text-sm whitespace-pre-line">{p.description}</p>}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card className="p-5">
              <h3 className="font-semibold">Prix et marge</h3>
              <div className="mt-2 divide-y">
                <Row label="Prix de vente">{formatGnf(p.salePrice)}</Row>
                <Row label="Prix d'achat">{formatGnf(p.purchasePrice)}</Row>
                {p.trackStock && <Row label="Coût moyen (CUMP)">{p.stock.averageCost ? formatGnf(p.stock.averageCost) : "—"}</Row>}
                <Row label="Marge">
                  <span className={p.margin.amount < 0 ? "text-destructive" : undefined}>
                    {formatGnf(p.margin.amount)}
                    {p.margin.rate !== null && ` (${p.margin.rate.toLocaleString("fr-FR")} %)`}
                  </span>
                </Row>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Marge calculée sur {p.margin.basis === "averageCost" ? "le coût moyen du stock" : "le prix d'achat"}.
              </p>
            </Card>

            <Card className="p-5">
              <h3 className="font-semibold">Stock</h3>
              {p.trackStock ? (
                <>
                <div className="mt-2 divide-y">
                  <Row label="Quantité en stock">{formatQuantity(p.stock.quantity, p.unit)}</Row>
                  <Row label="Seuil d'alerte">{formatQuantity(p.alertThreshold, p.unit)}</Row>
                  <Row label="Valeur du stock">{formatGnf(p.stock.value)}</Row>
                  <Row label="Mouvements enregistrés">{p.movementsCount}</Row>
                </div>
                {!archived && (hasPermission("stock.create") || hasPermission("stock.adjust")) && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
                    {hasPermission("stock.create") && (
                      <>
                        <Button size="sm" variant="outline" onClick={() => setOperation("entry")}>
                          <ArrowDownToLine />
                          Entrée
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setOperation("exit")}>
                          <ArrowUpFromLine />
                          Sortie
                        </Button>
                      </>
                    )}
                    {hasPermission("stock.adjust") && (
                      <Button size="sm" variant="ghost" onClick={() => setOperation("adjust")}>
                        <Scale />
                        Corriger
                      </Button>
                    )}
                  </div>
                )}
                </>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">Le stock de ce produit n'est pas suivi.</p>
              )}
            </Card>
          </div>

          <Card className="p-5">
            <h3 className="font-semibold">Informations</h3>
            <div className="mt-2 grid divide-y sm:grid-cols-2 sm:gap-x-8 sm:divide-y-0">
              <Row label="Unité">{p.unit ? `${p.unit.name} (${p.unit.symbol})` : "—"}</Row>
              <Row label="Catégorie">{p.category?.name ?? "—"}</Row>
              <Row label="Créé le">{formatDateTime(p.createdAt)}</Row>
              <Row label="Créé par">{p.createdBy?.fullName ?? "—"}</Row>
            </div>
            {!p.unit && <Badge variant="muted" className="mt-2">Sans unité : les quantités peuvent être décimales.</Badge>}
          </Card>
        </div>
      </div>

      {p.trackStock && hasPermission("stock.view") && (
        <section className="space-y-3">
          <h3 className="text-lg font-semibold">Mouvements de stock</h3>
          <MovementsTable data={movements.data} loading={movements.isLoading} showProduct={false} onPageChange={setMovementsPage} />
        </section>
      )}

      {operation && <StockOperationDialog product={p} operation={operation} onClose={() => setOperation(null)} />}

      <ConfirmDialog
        open={confirmArchive}
        onOpenChange={setConfirmArchive}
        title={archived ? `Restaurer « ${p.name} » ?` : `Archiver « ${p.name} » ?`}
        description={
          <p>
            {archived
              ? "Le produit réapparaîtra dans les listes et pourra de nouveau être vendu."
              : "Le produit n'apparaîtra plus dans les ventes ni dans la liste des produits actifs. Son historique (ventes, mouvements de stock) est conservé et il pourra être restauré."}
          </p>
        }
        confirmLabel={archived ? "Restaurer" : "Archiver"}
        destructive={!archived}
        pending={archive.isPending}
        onConfirm={async () => {
          try {
            await archive.mutateAsync({ id: p.id, archived: !archived });
            toast.success(archived ? "Produit restauré." : "Produit archivé.");
            setConfirmArchive(false);
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
          }
        }}
      />
    </div>
  );
}

export function ProductNewPage() {
  const navigate = useNavigate();
  const { create } = useProductMutations();
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="ghost" size="icon" aria-label="Retour aux produits">
          <Link to="/produits">
            <ArrowLeft />
          </Link>
        </Button>
        <h2 className="text-xl font-semibold">Nouveau produit</h2>
      </div>
      <ProductForm
        onCancel={() => navigate("/produits")}
        onSubmit={async (body) => {
          const created = await create.mutateAsync(body as Parameters<typeof create.mutateAsync>[0]);
          toast.success(`Produit créé (réf. ${created.reference}). Vous pouvez ajouter son image.`);
          navigate(`/produits/${created.id}`, { replace: true });
        }}
      />
    </div>
  );
}
