import { formatGnf, PRODUCT_IMPORT_COLUMNS, PRODUCT_IMPORT_MAX_BYTES, PRODUCT_IMPORT_MAX_ROWS, type ProductImportAnalysis, type ProductImportError, type ProductImportResult } from "@micka/shared";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, FileUp, FolderPlus, Loader2, RotateCcw, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError } from "@/lib/api-client";
import { downloadFile } from "@/lib/api-files";
import { cn } from "@/lib/utils";
import { useProductImport } from "./api";

type Step = { name: "choose" } | { name: "review"; file: File; analysis: ProductImportAnalysis } | { name: "done"; result: ProductImportResult };

const qty = (q: number) => q.toLocaleString("fr-FR", { maximumFractionDigits: 3 });

/**
 * Import de produits en 3 étapes : modèle à remplir → aperçu (aucun enregistrement) → import en tout ou rien.
 */
export function ProductImportDialog({ onClose }: { onClose: () => void }) {
  const { preview, run } = useProductImport();
  const [step, setStep] = useState<Step>({ name: "choose" });
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const pending = preview.isPending || run.isPending;

  async function analyse(file: File) {
    setError(null);
    if (/\.(xlsx?|ods)$/i.test(file.name)) {
      return setError("Ce fichier est au format Excel. Dans Excel : Fichier › Enregistrer sous › « CSV (séparateur : point-virgule) », puis envoyez ce fichier .csv.");
    }
    if (file.size > PRODUCT_IMPORT_MAX_BYTES) return setError("Le fichier dépasse 2 Mo : découpez-le en plusieurs fichiers.");
    try {
      const analysis = await preview.mutateAsync(file);
      setStep({ name: "review", file, analysis });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Analyse du fichier impossible.");
    }
  }

  async function confirmImport(file: File) {
    setError(null);
    try {
      const result = await run.mutateAsync(file);
      setStep({ name: "done", result });
      toast.success(`${result.created} produit${result.created > 1 ? "s" : ""} importé${result.created > 1 ? "s" : ""}.`);
    } catch (err) {
      // Le fichier a changé entre l'aperçu et l'import (ex. un produit créé entre-temps) : nouvel aperçu.
      if (err instanceof ApiError && err.code === "IMPORT_INVALID") {
        setError(err.message);
        try {
          setStep({ name: "review", file, analysis: await preview.mutateAsync(file) });
        } catch {
          // L'erreur principale est déjà affichée.
        }
      } else setError(err instanceof ApiError ? err.message : "Import impossible.");
    }
  }

  async function downloadTemplate() {
    setDownloading(true);
    try {
      await downloadFile("/products/import/template", "modele-import-produits.csv");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Téléchargement impossible.");
    } finally {
      setDownloading(false);
    }
  }

  function chooseAgain() {
    setError(null);
    setStep({ name: "choose" });
    if (fileInput.current) fileInput.current.value = "";
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-3xl grid-cols-[minmax(0,1fr)] overflow-y-auto" onInteractOutside={(e) => e.preventDefault()}>
        <div className="flex items-start gap-3">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
            <FileSpreadsheet className="size-6" />
          </div>
          <div>
            <DialogTitle>Importer des produits</DialogTitle>
            <DialogDescription>
              {step.name === "choose" && "Depuis un fichier CSV préparé dans Excel."}
              {step.name === "review" && `Aperçu de « ${step.file.name} » : rien n'est encore enregistré.`}
              {step.name === "done" && "Import terminé."}
            </DialogDescription>
          </div>
        </div>

        <Steps current={step.name} />

        {error && (
          <Alert variant="destructive">
            <AlertCircle />
            <span>{error}</span>
          </Alert>
        )}

        {step.name === "choose" && (
          <div className="space-y-4">
            <div className="rounded-lg border bg-muted/40 p-4 text-sm">
              <p className="font-medium">1. Téléchargez le modèle et remplissez-le dans Excel</p>
              <p className="mt-1 text-muted-foreground">
                Une ligne par produit, {PRODUCT_IMPORT_MAX_ROWS.toLocaleString("fr-FR")} au maximum. Seules la <strong className="text-foreground">désignation</strong> et le{" "}
                <strong className="text-foreground">prix de vente</strong> sont obligatoires. Enregistrez au format « CSV (séparateur : point-virgule) ».
              </p>
              <Button variant="outline" size="sm" className="mt-3" onClick={downloadTemplate} disabled={downloading}>
                {downloading ? <Loader2 className="animate-spin" /> : <Download />}
                Télécharger le modèle
              </Button>
              <details className="mt-3">
                <summary className="cursor-pointer text-xs font-medium text-primary">Voir les colonnes du modèle</summary>
                <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
                  {PRODUCT_IMPORT_COLUMNS.map((c) => (
                    <li key={c.key}>
                      <strong>{c.header}</strong>
                      {c.required && <span className="text-destructive"> *</span>} : <span className="text-muted-foreground">{c.help}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </div>

            <label
              htmlFor="import-file"
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer.files[0];
                if (file) void analyse(file);
              }}
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 text-center transition-colors",
                dragging ? "border-primary bg-primary/5" : "hover:border-primary/60 hover:bg-muted/40",
                pending && "pointer-events-none opacity-60",
              )}
            >
              {preview.isPending ? <Loader2 className="size-8 animate-spin text-primary" /> : <FileUp className="size-8 text-primary" />}
              <span className="font-medium">{preview.isPending ? "Analyse du fichier…" : "2. Choisissez votre fichier CSV"}</span>
              <span className="text-xs text-muted-foreground">ou glissez-le ici · 2 Mo maximum</span>
              <input
                ref={fileInput}
                id="import-file"
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void analyse(file);
                }}
              />
            </label>
          </div>
        )}

        {step.name === "review" && <Review analysis={step.analysis} />}

        {step.name === "done" && (
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <CheckCircle2 className="size-12 text-success" />
            <p className="text-lg font-semibold">
              {step.result.created} produit{step.result.created > 1 ? "s" : ""} importé{step.result.created > 1 ? "s" : ""}
            </p>
            <p className="text-sm text-muted-foreground">
              {step.result.categoriesCreated > 0 && `${step.result.categoriesCreated} catégorie(s) créée(s) · `}
              {step.result.initialStocks > 0 ? `${step.result.initialStocks} stock(s) initial(aux) enregistré(s)` : "aucun stock initial"}
            </p>
          </div>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {step.name === "done" ? (
            <Button onClick={onClose}>Fermer</Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose} disabled={pending}>
                Annuler
              </Button>
              {step.name === "review" && (
                <>
                  <Button variant="outline" onClick={chooseAgain} disabled={pending}>
                    <RotateCcw />
                    Choisir un autre fichier
                  </Button>
                  {step.analysis.errorCount === 0 && (
                    <Button onClick={() => confirmImport(step.file)} disabled={pending}>
                      {run.isPending ? <Loader2 className="animate-spin" /> : <Upload />}
                      Importer {step.analysis.validRows} produit{step.analysis.validRows > 1 ? "s" : ""}
                    </Button>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Steps({ current }: { current: Step["name"] }) {
  const steps = [
    { key: "choose", label: "Fichier" },
    { key: "review", label: "Vérification" },
    { key: "done", label: "Import" },
  ] as const;
  const index = steps.findIndex((s) => s.key === current);
  return (
    <ol className="flex items-center gap-2 text-xs">
      {steps.map((s, i) => (
        <li key={s.key} className="flex flex-1 items-center gap-2">
          <span
            className={cn(
              "flex size-6 shrink-0 items-center justify-center rounded-full border font-semibold",
              i < index ? "border-primary bg-primary text-primary-foreground" : i === index ? "border-primary text-primary" : "text-muted-foreground",
            )}
          >
            {i < index ? "✓" : i + 1}
          </span>
          <span className={cn(i === index ? "font-medium" : "text-muted-foreground")}>{s.label}</span>
          {i < steps.length - 1 && <span className="h-px flex-1 bg-border" />}
        </li>
      ))}
    </ol>
  );
}

function Review({ analysis: a }: { analysis: ProductImportAnalysis }) {
  const fileErrors = a.errors.filter((e) => e.line === null);
  const lineErrors = a.errors.filter((e) => e.line !== null);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Lignes lues" value={a.totalRows} />
        <Stat label="Produits valides" value={a.validRows} tone={a.validRows > 0 ? "success" : undefined} />
        <Stat label="Erreurs" value={a.errorCount} tone={a.errorCount > 0 ? "destructive" : undefined} />
      </div>

      {a.errorCount > 0 ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>
            Corrigez {a.errorCount > 1 ? "ces erreurs" : "cette erreur"} dans votre fichier, puis renvoyez-le. <strong>Aucun produit ne sera importé</strong> tant qu'il reste
            une erreur.
          </span>
        </Alert>
      ) : (
        <Alert>
          <CheckCircle2 className="text-success" />
          <span>
            Le fichier est correct : {a.validRows} produit{a.validRows > 1 ? "s" : ""} prêt{a.validRows > 1 ? "s" : ""} à être importé{a.validRows > 1 ? "s" : ""}.
          </span>
        </Alert>
      )}

      {fileErrors.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">
          {fileErrors.map((e, i) => (
            <li key={i}>{e.message}</li>
          ))}
        </ul>
      )}

      {lineErrors.length > 0 && <ErrorTable errors={lineErrors} hidden={a.errorCount - a.errors.length} />}

      {a.newCategories.length > 0 && (
        <div className="text-sm">
          <p className="flex items-center gap-1.5 font-medium">
            <FolderPlus className="size-4 text-primary" />
            {a.newCategories.length} catégorie{a.newCategories.length > 1 ? "s" : ""} {a.newCategories.length > 1 ? "seront créées" : "sera créée"}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {a.newCategories.map((c) => (
              <Badge key={c}>
                {c}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {a.ignoredColumns.length > 0 && (
        <p className="text-xs text-muted-foreground">Colonnes non reconnues, ignorées : {a.ignoredColumns.map((c) => `« ${c} »`).join(", ")}.</p>
      )}

      {a.preview.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-medium">
            Aperçu{a.validRows > a.preview.length ? ` (${a.preview.length} premiers sur ${a.validRows})` : ""}
          </p>
          <div className="max-h-72 overflow-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ligne</TableHead>
                  <TableHead>Référence</TableHead>
                  <TableHead>Désignation</TableHead>
                  <TableHead>Catégorie</TableHead>
                  <TableHead className="text-right">Prix de vente</TableHead>
                  <TableHead className="text-right">Stock initial</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {a.preview.map((p) => (
                  <TableRow key={p.line}>
                    <TableCell className="text-muted-foreground">{p.line}</TableCell>
                    <TableCell>{p.reference ?? <span className="text-muted-foreground italic">automatique</span>}</TableCell>
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell>{p.category ?? "—"}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">{formatGnf(p.salePrice)}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {!p.trackStock ? <span className="text-muted-foreground">non suivi</span> : p.initialQuantity ? `${qty(p.initialQuantity)}${p.unit ? ` ${p.unit}` : ""}` : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}

function ErrorTable({ errors, hidden }: { errors: ProductImportError[]; hidden: number }) {
  return (
    <div>
      {/* Téléphone : une carte par erreur. */}
      <ul className="max-h-72 space-y-2 overflow-auto sm:hidden">
        {errors.map((e, i) => (
          <li key={i} className="rounded-lg border border-destructive/30 p-3 text-sm">
            <p className="text-xs font-medium text-muted-foreground">
              Ligne {e.line}
              {e.column && ` · ${e.column}`}
            </p>
            <p className="mt-0.5 text-destructive">{e.message}</p>
          </li>
        ))}
      </ul>
      <div className="hidden max-h-72 overflow-auto rounded-lg border border-destructive/30 sm:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16">Ligne</TableHead>
              <TableHead className="w-44">Colonne</TableHead>
              <TableHead>Problème</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {errors.map((e, i) => (
              <TableRow key={i}>
                <TableCell className="font-medium">{e.line}</TableCell>
                <TableCell>{e.column ?? "—"}</TableCell>
                <TableCell className="text-destructive">{e.message}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {hidden > 0 && <p className="mt-1 text-xs text-muted-foreground">… et {hidden} autre(s) erreur(s), affichées après correction des premières.</p>}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "success" | "destructive" | undefined }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-xl font-bold", tone === "success" && "text-success", tone === "destructive" && "text-destructive")}>{value.toLocaleString("fr-FR")}</p>
    </div>
  );
}
