import { formatGnf, PRODUCT_IMPORT_COLUMNS, PRODUCT_IMPORT_MAX_BYTES, PRODUCT_IMPORT_MAX_ROWS, type ProductImportPreviewRow } from "@micka/shared";
import { FolderPlus } from "lucide-react";
import { CsvImportDialog } from "@/components/csv-import-dialog";
import { Badge } from "@/components/ui/badge";
import { useProductImport } from "./api";

const qty = (q: number) => q.toLocaleString("fr-FR", { maximumFractionDigits: 3 });

/** Import de produits : modèle → aperçu → import en tout ou rien. */
export function ProductImportDialog({ onClose }: { onClose: () => void }) {
  const { preview, run } = useProductImport();
  return (
    <CsvImportDialog
      title="Importer des produits"
      noun={{ one: "produit", many: "produits" }}
      templatePath="/products/import/template"
      templateName="modele-import-produits.csv"
      columns={PRODUCT_IMPORT_COLUMNS}
      maxRows={PRODUCT_IMPORT_MAX_ROWS}
      maxBytes={PRODUCT_IMPORT_MAX_BYTES}
      requiredHint={
        <>
          Seules la <strong className="text-foreground">désignation</strong> et le <strong className="text-foreground">prix de vente</strong> sont obligatoires.
        </>
      }
      preview={preview}
      run={run}
      previewColumns={[
        { header: "Référence", cell: (p: ProductImportPreviewRow) => p.reference ?? <span className="text-muted-foreground italic">automatique</span> },
        { header: "Désignation", className: "font-medium", cell: (p) => p.name },
        { header: "Catégorie", cell: (p) => p.category ?? "—" },
        { header: "Prix de vente", className: "text-right whitespace-nowrap", cell: (p) => formatGnf(p.salePrice) },
        {
          header: "Stock initial",
          className: "text-right whitespace-nowrap",
          cell: (p) =>
            !p.trackStock ? <span className="text-muted-foreground">non suivi</span> : p.initialQuantity ? `${qty(p.initialQuantity)}${p.unit ? ` ${p.unit}` : ""}` : "—",
        },
      ]}
      extra={(a) =>
        a.newCategories.length > 0 && (
          <div className="text-sm">
            <p className="flex items-center gap-1.5 font-medium">
              <FolderPlus className="size-4 text-primary" />
              {a.newCategories.length} catégorie{a.newCategories.length > 1 ? "s" : ""} {a.newCategories.length > 1 ? "seront créées" : "sera créée"}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {a.newCategories.map((c) => (
                <Badge key={c}>{c}</Badge>
              ))}
            </div>
          </div>
        )
      }
      done={(r) => ({
        count: r.created,
        detail: [
          r.categoriesCreated > 0 && `${r.categoriesCreated} catégorie(s) créée(s)`,
          r.initialStocks > 0 ? `${r.initialStocks} stock(s) initial(aux) enregistré(s)` : "aucun stock initial",
        ]
          .filter(Boolean)
          .join(" · "),
      })}
      onClose={onClose}
    />
  );
}
