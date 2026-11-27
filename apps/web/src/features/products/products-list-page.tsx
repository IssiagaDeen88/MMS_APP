import { formatGnf } from "@micka/shared";
import { AlertCircle, Download, FileUp, Loader2, Package, Plus, Search } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Pagination } from "@/components/pagination";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { downloadFile } from "@/lib/api-files";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { categoryTree, useCategories, useProducts, type ProductListParams } from "./api";
import { formatQuantity, ProductThumb, StockBadge } from "./product-bits";
import { ProductImportDialog } from "./product-import-dialog";

export function ProductsListPage() {
  const { hasPermission } = useAuth();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const q = useDebouncedValue(search.trim());

  // Filtres gardés dans l'adresse : un lien « stock faible » peut s'ouvrir directement filtré.
  const filters: ProductListParams = {
    q,
    categoryId: params.get("categorie") ?? "",
    status: (params.get("etat") as ProductListParams["status"]) || "active",
    stockAlert: (params.get("alerte") as ProductListParams["stockAlert"]) || "",
    page: Number(params.get("page") ?? 1),
  };
  const products = useProducts(filters);
  const categories = useCategories();

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    setParams(next, { replace: true });
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const query = new URLSearchParams({ status: filters.status ?? "active", ...(filters.categoryId && { categoryId: filters.categoryId }), ...(filters.stockAlert && { stockAlert: filters.stockAlert }), ...(q && { q }) });
      await downloadFile(`/products/export?${query}`, "produits.csv");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export impossible.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Rechercher par désignation, référence ou code-barres…"
            className="pl-9"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setFilter("page", "");
            }}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:flex">
          <NativeSelect className="sm:w-48" value={filters.categoryId} onChange={(e) => setFilter("categorie", e.target.value)} aria-label="Catégorie">
            <option value="">Toutes les catégories</option>
            {categoryTree(categories.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.depth ? "  └ " : ""}
                {c.name}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect className="sm:w-40" value={filters.stockAlert} onChange={(e) => setFilter("alerte", e.target.value)} aria-label="Alerte de stock">
            <option value="">Tout le stock</option>
            <option value="low">Stock faible</option>
            <option value="out">En rupture</option>
          </NativeSelect>
          <NativeSelect className="sm:w-36" value={filters.status} onChange={(e) => setFilter("etat", e.target.value === "active" ? "" : e.target.value)} aria-label="État">
            <option value="active">Actifs</option>
            <option value="archived">Archivés</option>
            <option value="all">Tous</option>
          </NativeSelect>
          <div className="flex gap-2">
            {hasPermission("products.export") && (
              <Button variant="outline" onClick={exportCsv} disabled={exporting} aria-label="Exporter (CSV)">
                {exporting ? <Loader2 className="animate-spin" /> : <Download />}
                <span className="hidden lg:inline">Exporter</span>
              </Button>
            )}
            {hasPermission("products.create") && (
              <Button variant="outline" onClick={() => setImporting(true)} aria-label="Importer (CSV)">
                <FileUp />
                <span className="hidden lg:inline">Importer</span>
              </Button>
            )}
            {hasPermission("products.create") && (
              <Button asChild aria-label="Nouveau produit">
                <Link to="/produits/nouveau">
                  <Plus />
                  <span className="hidden lg:inline">Nouveau produit</span>
                </Link>
              </Button>
            )}
          </div>
        </div>
      </div>

      {products.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{products.error instanceof ApiError ? products.error.message : "Impossible de charger les produits."}</span>
        </Alert>
      ) : !products.data ? (
        <Card className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" /> Chargement…
        </Card>
      ) : products.data.items.length === 0 ? (
        <Card className="flex flex-col items-center py-16 text-center">
          <Package className="size-10 text-muted-foreground" />
          <p className="mt-3 font-medium">{q || filters.categoryId || filters.stockAlert ? "Aucun produit trouvé" : "Aucun produit pour l'instant"}</p>
          <p className="text-sm text-muted-foreground">
            {q || filters.categoryId || filters.stockAlert ? "Modifiez la recherche ou les filtres." : "Commencez par créer vos produits."}
          </p>
          {!q && !filters.categoryId && !filters.stockAlert && hasPermission("products.create") && (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link to="/produits/nouveau">
                  <Plus />
                  Créer un produit
                </Link>
              </Button>
              <Button variant="outline" onClick={() => setImporting(true)}>
                <FileUp />
                Importer depuis Excel
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <>
          <Card className="hidden overflow-hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Produit</TableHead>
                  <TableHead>Catégorie</TableHead>
                  <TableHead className="text-right">Prix de vente</TableHead>
                  <TableHead className="text-right">Stock</TableHead>
                  <TableHead>État du stock</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.data.items.map((p) => (
                  <TableRow key={p.id} className={p.archivedAt ? "opacity-60" : undefined}>
                    <TableCell>
                      <Link to={`/produits/${p.id}`} className="flex items-center gap-3 hover:underline">
                        <ProductThumb product={p} />
                        <span className="min-w-0">
                          <span className="block font-medium">{p.name}</span>
                          <span className="block text-xs text-muted-foreground">
                            {p.reference}
                            {p.archivedAt && " · archivé"}
                          </span>
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{p.category?.name ?? "—"}</TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap">{formatGnf(p.salePrice)}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">{p.trackStock ? formatQuantity(p.stock.quantity, p.unit) : "—"}</TableCell>
                    <TableCell>
                      <StockBadge status={p.stockStatus} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          <div className="space-y-3 md:hidden">
            {products.data.items.map((p) => (
              <Link key={p.id} to={`/produits/${p.id}`}>
                <Card className="mb-3 flex items-center gap-3 p-3">
                  <ProductThumb product={p} className="size-14" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{p.name}</p>
                    <p className="text-xs text-muted-foreground">{p.reference}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <StockBadge status={p.stockStatus} />
                      {p.trackStock && <span className="text-xs text-muted-foreground">{formatQuantity(p.stock.quantity, p.unit)}</span>}
                    </div>
                  </div>
                  <span className="text-sm font-semibold whitespace-nowrap">{formatGnf(p.salePrice)}</span>
                </Card>
              </Link>
            ))}
          </div>

          <Pagination
            page={products.data.page}
            pageCount={products.data.pageCount}
            total={products.data.total}
            onPageChange={(page) => setFilter("page", String(page))}
            noun="produit"
          />
        </>
      )}
      {importing && <ProductImportDialog onClose={() => setImporting(false)} />}
    </div>
  );
}
