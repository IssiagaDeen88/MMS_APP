import type { ImportError } from "@micka/shared";
import type { UseMutationResult } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, CheckCircle2, Download, FileSpreadsheet, FileUp, Loader2, RotateCcw, Upload } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError } from "@/lib/api-client";
import { downloadFile } from "@/lib/api-files";
import { cn } from "@/lib/utils";

/** Réponse commune des analyses d'import (produits, clients, fournisseurs). */
export interface ImportAnalysisBase<Row extends { line: number }> {
  totalRows: number;
  validRows: number;
  errorCount: number;
  errors: ImportError[];
  /** Points à vérifier, non bloquants (doublons probables…). */
  warnings?: ImportError[];
  warningCount?: number;
  ignoredColumns: string[];
  preview: Row[];
}

export interface PreviewColumn<Row> {
  header: string;
  className?: string;
  cell: (row: Row) => ReactNode;
}

interface CsvImportDialogProps<Row extends { line: number }, A extends ImportAnalysisBase<Row>, R> {
  title: string;
  /** Nom des lignes importées : { one: "produit", many: "produits" } (masculin). */
  noun: { one: string; many: string };
  templatePath: string;
  templateName: string;
  columns: readonly { key: string; header: string; required: boolean; help: string }[];
  maxRows: number;
  maxBytes: number;
  /** Phrase d'aide sur les colonnes obligatoires. */
  requiredHint: ReactNode;
  preview: UseMutationResult<A, Error, Blob>;
  run: UseMutationResult<R, Error, Blob>;
  previewColumns: PreviewColumn<Row>[];
  /** Informations propres au type d'import, affichées dans l'aperçu (ex. catégories créées). */
  extra?: (analysis: A) => ReactNode;
  done: (result: R) => { count: number; detail: string };
  onClose: () => void;
}

type Step<A, R> = { name: "choose" } | { name: "review"; file: File; analysis: A } | { name: "done"; result: R };

const plural = (n: number, noun: { one: string; many: string }) => `${n.toLocaleString("fr-FR")} ${n > 1 ? noun.many : noun.one}`;

/**
 * Import depuis un fichier CSV en 3 étapes : modèle à remplir → aperçu (aucun enregistrement)
 * → import en tout ou rien.
 */
export function CsvImportDialog<Row extends { line: number }, A extends ImportAnalysisBase<Row>, R>(props: CsvImportDialogProps<Row, A, R>) {
  const { preview, run, noun, onClose } = props;
  const [step, setStep] = useState<Step<A, R>>({ name: "choose" });
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const pending = preview.isPending || run.isPending;
  const maxMb = Math.round(props.maxBytes / 1024 / 1024);

  async function analyse(file: File) {
    setError(null);
    if (/\.(xlsx?|ods)$/i.test(file.name)) {
      return setError("Ce fichier est au format Excel. Dans Excel : Fichier › Enregistrer sous › « CSV (séparateur : point-virgule) », puis envoyez ce fichier .csv.");
    }
    if (file.size > props.maxBytes) return setError(`Le fichier dépasse ${maxMb} Mo : découpez-le en plusieurs fichiers.`);
    try {
      setStep({ name: "review", file, analysis: await preview.mutateAsync(file) });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Analyse du fichier impossible.");
    }
  }

  async function confirmImport(file: File) {
    setError(null);
    try {
      const result = await run.mutateAsync(file);
      setStep({ name: "done", result });
      const { count } = props.done(result);
      toast.success(`${plural(count, noun)} importé${count > 1 ? "s" : ""}.`);
    } catch (err) {
      // Les données ont changé entre l'aperçu et l'import : nouvel aperçu.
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
      await downloadFile(props.templatePath, props.templateName);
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
            <DialogTitle>{props.title}</DialogTitle>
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
                Une ligne par {noun.one}, {props.maxRows.toLocaleString("fr-FR")} au maximum. {props.requiredHint} Enregistrez au format « CSV (séparateur : point-virgule) ».
              </p>
              <Button variant="outline" size="sm" className="mt-3" onClick={downloadTemplate} disabled={downloading}>
                {downloading ? <Loader2 className="animate-spin" /> : <Download />}
                Télécharger le modèle
              </Button>
              <details className="mt-3">
                <summary className="cursor-pointer text-xs font-medium text-primary">Voir les colonnes du modèle</summary>
                <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
                  {props.columns.map((c) => (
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
              <span className="text-xs text-muted-foreground">ou glissez-le ici · {maxMb} Mo maximum</span>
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

        {step.name === "review" && <Review analysis={step.analysis} noun={noun} previewColumns={props.previewColumns} extra={props.extra} />}

        {step.name === "done" && (
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <CheckCircle2 className="size-12 text-success" />
            <p className="text-lg font-semibold">
              {plural(props.done(step.result).count, noun)} importé{props.done(step.result).count > 1 ? "s" : ""}
            </p>
            <p className="text-sm text-muted-foreground">{props.done(step.result).detail}</p>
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
                  {step.analysis.errorCount === 0 && step.analysis.validRows > 0 && (
                    <Button onClick={() => confirmImport(step.file)} disabled={pending}>
                      {run.isPending ? <Loader2 className="animate-spin" /> : <Upload />}
                      Importer {plural(step.analysis.validRows, noun)}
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

function Steps({ current }: { current: "choose" | "review" | "done" }) {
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

function Review<Row extends { line: number }, A extends ImportAnalysisBase<Row>>({
  analysis: a,
  noun,
  previewColumns,
  extra,
}: {
  analysis: A;
  noun: { one: string; many: string };
  previewColumns: PreviewColumn<Row>[];
  extra?: ((analysis: A) => ReactNode) | undefined;
}) {
  const fileErrors = a.errors.filter((e) => e.line === null);
  const lineErrors = a.errors.filter((e) => e.line !== null);
  const warnings = a.warnings ?? [];
  const warningCount = a.warningCount ?? warnings.length;
  const many = a.validRows > 1;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Lignes lues" value={a.totalRows} />
        <Stat label="Lignes valides" value={a.validRows} tone={a.validRows > 0 ? "success" : undefined} />
        <Stat label="Erreurs" value={a.errorCount} tone={a.errorCount > 0 ? "destructive" : undefined} />
      </div>

      {a.errorCount > 0 ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>
            Corrigez {a.errorCount > 1 ? "ces erreurs" : "cette erreur"} dans votre fichier, puis renvoyez-le. <strong>Aucun {noun.one} ne sera importé</strong> tant qu'il reste une
            erreur.
          </span>
        </Alert>
      ) : (
        a.validRows > 0 && (
          <Alert>
            <CheckCircle2 className="text-success" />
            <span>
              Le fichier est correct : {plural(a.validRows, noun)} prêt{many ? "s" : ""} à être importé{many ? "s" : ""}.
            </span>
          </Alert>
        )
      )}

      {fileErrors.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">
          {fileErrors.map((e, i) => (
            <li key={i}>{e.message}</li>
          ))}
        </ul>
      )}

      {lineErrors.length > 0 && <IssueList issues={lineErrors} hidden={a.errorCount - a.errors.length} tone="destructive" />}

      {warnings.length > 0 && (
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-sm font-medium text-amber-800">
            <AlertTriangle className="size-4" />
            {warningCount} point{warningCount > 1 ? "s" : ""} à vérifier (non bloquant{warningCount > 1 ? "s" : ""})
          </p>
          <IssueList issues={warnings} hidden={warningCount - warnings.length} tone="warning" />
        </div>
      )}

      {extra?.(a)}

      {a.ignoredColumns.length > 0 && (
        <p className="text-xs text-muted-foreground">Colonnes non reconnues, ignorées : {a.ignoredColumns.map((c) => `« ${c} »`).join(", ")}.</p>
      )}

      {a.preview.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-medium">Aperçu{a.validRows > a.preview.length ? ` (${a.preview.length} premiers sur ${a.validRows})` : ""}</p>
          <div className="max-h-72 overflow-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ligne</TableHead>
                  {previewColumns.map((c) => (
                    <TableHead key={c.header} className={c.className}>
                      {c.header}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {a.preview.map((row) => (
                  <TableRow key={row.line}>
                    <TableCell className="text-muted-foreground">{row.line}</TableCell>
                    {previewColumns.map((c) => (
                      <TableCell key={c.header} className={c.className}>
                        {c.cell(row)}
                      </TableCell>
                    ))}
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

/** Erreurs ou avertissements : cartes sur téléphone, tableau sur grand écran. */
function IssueList({ issues, hidden, tone }: { issues: ImportError[]; hidden: number; tone: "destructive" | "warning" }) {
  const border = tone === "destructive" ? "border-destructive/30" : "border-warning/40";
  const text = tone === "destructive" ? "text-destructive" : "text-amber-800";
  return (
    <div>
      <ul className="max-h-72 space-y-2 overflow-auto sm:hidden">
        {issues.map((e, i) => (
          <li key={i} className={cn("rounded-lg border p-3 text-sm", border)}>
            <p className="text-xs font-medium text-muted-foreground">
              Ligne {e.line}
              {e.column && ` · ${e.column}`}
            </p>
            <p className={cn("mt-0.5", text)}>{e.message}</p>
          </li>
        ))}
      </ul>
      <div className={cn("hidden max-h-72 overflow-auto rounded-lg border sm:block", border)}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16">Ligne</TableHead>
              <TableHead className="w-44">Colonne</TableHead>
              <TableHead>{tone === "destructive" ? "Problème" : "À vérifier"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {issues.map((e, i) => (
              <TableRow key={i}>
                <TableCell className="font-medium">{e.line}</TableCell>
                <TableCell>{e.column ?? "—"}</TableCell>
                <TableCell className={text}>{e.message}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {hidden > 0 && <p className="mt-1 text-xs text-muted-foreground">… et {hidden} autre(s), affichée(s) après correction des premières.</p>}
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
