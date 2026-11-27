import { formatDocumentNumber, type DocumentType } from "@micka/shared";
import { AlertCircle, Info, Loader2, Save } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError } from "@/lib/api-client";
import { applyApiErrors } from "@/lib/form-errors";
import { useNumbering, useUpdateNumbering, useUpdateSettings, type NumberingRow, type Settings } from "./api";
import { Field, SaveButton, Section, Toggle } from "@/components/form-section";

const textareaClass =
  "min-h-24 w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:opacity-60";

interface InvoiceForm {
  vatEnabled: boolean;
  vatRate: string;
  invoiceFooter: string;
  receiptFooter: string;
}
const INVOICE_FIELDS = ["vatEnabled", "vatRate", "invoiceFooter", "receiptFooter"] as const;

function TaxesAndMentions({ settings, editable }: { settings: Settings; editable: boolean }) {
  const update = useUpdateSettings();
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<InvoiceForm>({
    values: {
      vatEnabled: settings.vatEnabled,
      vatRate: String(settings.vatRate),
      invoiceFooter: settings.invoiceFooter ?? "",
      receiptFooter: settings.receiptFooter ?? "",
    },
  });
  const { errors, isDirty, isSubmitting } = form.formState;
  const vatEnabled = form.watch("vatEnabled");

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      await update.mutateAsync({ ...values, vatRate: Number(values.vatRate.replace(",", ".")) });
      toast.success("Paramètres de facturation enregistrés.");
    } catch (err) {
      setServerError(applyApiErrors(err, form.setError, INVOICE_FIELDS));
    }
  });

  return (
    <Section title="TVA et mentions" description="Taxe appliquée aux ventes et textes imprimés en bas des documents.">
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {serverError && (
          <Alert variant="destructive">
            <AlertCircle />
            <span>{serverError}</span>
          </Alert>
        )}
        <fieldset disabled={!editable} className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-[1fr_200px] sm:items-start">
            <Controller
              control={form.control}
              name="vatEnabled"
              render={({ field }) => (
                <Toggle
                  id="vatEnabled"
                  checked={field.value}
                  onChange={field.onChange}
                  disabled={!editable}
                  label="Appliquer la TVA"
                  description="Les prix saisis sont hors taxe ; la TVA est ajoutée sur les factures."
                />
              )}
            />
            <Field id="vatRate" label="Taux de TVA (%)" error={errors.vatRate?.message}>
              <Input id="vatRate" inputMode="decimal" disabled={!vatEnabled || !editable} {...form.register("vatRate")} />
            </Field>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="invoiceFooter" label="Mention en bas des factures" error={errors.invoiceFooter?.message} hint="Ex. conditions de paiement, coordonnées bancaires.">
              <textarea id="invoiceFooter" className={textareaClass} {...form.register("invoiceFooter")} />
            </Field>
            <Field id="receiptFooter" label="Mention en bas des reçus" error={errors.receiptFooter?.message} hint="Ex. « Merci de votre visite ! »">
              <textarea id="receiptFooter" className={textareaClass} {...form.register("receiptFooter")} />
            </Field>
          </div>
        </fieldset>
        {editable && (
          <div className="flex justify-end">
            <SaveButton pending={isSubmitting} disabled={!isDirty} />
          </div>
        )}
      </form>
    </Section>
  );
}

type Draft = Record<DocumentType, { prefix: string; padding: number; resetYearly: boolean }>;
const toDraft = (rows: NumberingRow[]) =>
  Object.fromEntries(rows.map((r) => [r.type, { prefix: r.prefix, padding: r.padding, resetYearly: r.resetYearly }])) as Draft;

function NumberingSection({ rows, editable }: { rows: NumberingRow[]; editable: boolean }) {
  const save = useUpdateNumbering();
  const [draft, setDraft] = useState<Draft>(() => toDraft(rows));
  const [error, setError] = useState<string | null>(null);
  const year = new Date().getFullYear();
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(rows));

  const set = (type: DocumentType, patch: Partial<Draft[DocumentType]>) => setDraft((d) => ({ ...d, [type]: { ...d[type], ...patch } }));

  async function submit() {
    setError(null);
    try {
      const saved = await save.mutateAsync(rows.map((r) => ({ type: r.type, ...draft[r.type], prefix: draft[r.type].prefix.trim().toUpperCase() })));
      setDraft(toDraft(saved));
      toast.success("Numérotation enregistrée. Elle s'applique aux prochains documents.");
    } catch (err) {
      if (err instanceof ApiError && Array.isArray(err.details)) {
        setError((err.details as { message: string }[]).map((d) => d.message).join(" "));
      } else setError(err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
    }
  }

  return (
    <Section
      title="Numérotation des documents"
      description="Les numéros sont séquentiels, sans trou ni doublon. Un changement ne touche que les prochains documents : ceux déjà émis gardent leur numéro."
      actions={
        editable && (
          <Button onClick={submit} disabled={!dirty || save.isPending} className="shrink-0">
            {save.isPending ? <Loader2 className="animate-spin" /> : <Save />}
            Enregistrer
          </Button>
        )
      }
    >
      {error && (
        <Alert variant="destructive" className="mb-4">
          <AlertCircle />
          <span>{error}</span>
        </Alert>
      )}
      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Document</TableHead>
              <TableHead>Préfixe</TableHead>
              <TableHead>Chiffres</TableHead>
              <TableHead>Remise à 1 chaque année</TableHead>
              <TableHead>Prochain numéro</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const d = draft[row.type];
              const prefix = d.prefix.trim().toUpperCase() || "?";
              // Si la remise annuelle change, le compteur affiché n'est plus valable : on montre 1.
              const next = d.resetYearly === row.resetYearly ? row.issued + 1 : 1;
              return (
                <TableRow key={row.type}>
                  <TableCell className="font-medium whitespace-nowrap">{row.label}</TableCell>
                  <TableCell>
                    <Input
                      className="h-9 w-24 uppercase"
                      maxLength={8}
                      value={d.prefix}
                      disabled={!editable}
                      aria-label={`Préfixe : ${row.label}`}
                      onChange={(e) => set(row.type, { prefix: e.target.value.replace(/[^a-zA-Z0-9]/g, "") })}
                    />
                  </TableCell>
                  <TableCell>
                    <NativeSelect
                      className="w-20"
                      value={d.padding}
                      disabled={!editable}
                      aria-label={`Nombre de chiffres : ${row.label}`}
                      onChange={(e) => set(row.type, { padding: Number(e.target.value) })}
                    >
                      {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </NativeSelect>
                  </TableCell>
                  <TableCell>
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--primary)]"
                      checked={d.resetYearly}
                      disabled={!editable}
                      aria-label={`Remise à 1 chaque année : ${row.label}`}
                      onChange={(e) => set(row.type, { resetYearly: e.target.checked })}
                    />
                  </TableCell>
                  <TableCell>
                    <code className="rounded bg-muted px-2 py-1 font-mono text-sm whitespace-nowrap">
                      {formatDocumentNumber({ prefix, padding: d.padding, resetYearly: d.resetYearly }, year, next)}
                    </code>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </Section>
  );
}

export function InvoicesTab({ settings, editable }: { settings: Settings; editable: boolean }) {
  const numbering = useNumbering();
  return (
    <div className="space-y-6">
      <TaxesAndMentions settings={settings} editable={editable} />
      {numbering.data ? (
        <NumberingSection key={JSON.stringify(numbering.data)} rows={numbering.data} editable={editable} />
      ) : numbering.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>Impossible de charger la numérotation.</span>
        </Alert>
      ) : (
        <Alert variant="info">
          <Info />
          <span>Chargement de la numérotation…</span>
        </Alert>
      )}
    </div>
  );
}
