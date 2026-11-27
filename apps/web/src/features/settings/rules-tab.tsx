import { formatGnf, parseGnf } from "@micka/shared";
import { AlertCircle } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { applyApiErrors } from "@/lib/form-errors";
import { useUpdateSettings, type Settings } from "./api";
import { Field, SaveButton, Section, Toggle } from "@/components/form-section";

interface RulesForm {
  allowNegativeStock: boolean;
  defaultMaxDiscountPct: string;
  expenseApprovalThreshold: string;
  defaultAlertThreshold: string;
}
const FIELDS = ["allowNegativeStock", "defaultMaxDiscountPct", "expenseApprovalThreshold", "defaultAlertThreshold"] as const;
const toNumber = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));

export function RulesTab({ settings, editable }: { settings: Settings; editable: boolean }) {
  const update = useUpdateSettings();
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<RulesForm>({
    values: {
      allowNegativeStock: settings.allowNegativeStock,
      defaultMaxDiscountPct: String(settings.defaultMaxDiscountPct),
      expenseApprovalThreshold: formatGnf(settings.expenseApprovalThreshold, { withCurrency: false }),
      defaultAlertThreshold: String(settings.defaultAlertThreshold),
    },
  });
  const { errors, isDirty, isSubmitting } = form.formState;
  const threshold = parseGnf(form.watch("expenseApprovalThreshold"));

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    const amount = parseGnf(values.expenseApprovalThreshold);
    if (amount === null) {
      form.setError("expenseApprovalThreshold", { message: "Montant invalide : saisissez un nombre entier de francs guinéens." });
      return;
    }
    try {
      await update.mutateAsync({
        allowNegativeStock: values.allowNegativeStock,
        defaultMaxDiscountPct: toNumber(values.defaultMaxDiscountPct),
        expenseApprovalThreshold: amount,
        defaultAlertThreshold: toNumber(values.defaultAlertThreshold),
      });
      toast.success("Règles enregistrées.");
    } catch (err) {
      setServerError(applyApiErrors(err, form.setError, FIELDS));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      {serverError && (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{serverError}</span>
        </Alert>
      )}
      <fieldset disabled={!editable} className="space-y-6">
        <Section title="Ventes" description="Contrôles appliqués lors de l'enregistrement d'une vente.">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              id="defaultMaxDiscountPct"
              label="Plafond de remise par défaut (%)"
              error={errors.defaultMaxDiscountPct?.message}
              hint="Au-delà, la permission « Accorder une remise au-delà du plafond » est nécessaire. 0 = aucune remise sans cette permission."
            >
              <Input id="defaultMaxDiscountPct" inputMode="decimal" {...form.register("defaultMaxDiscountPct")} />
            </Field>
          </div>
        </Section>

        <Section title="Stock" description="Règles de gestion des quantités.">
          <div className="grid gap-5 sm:grid-cols-2 sm:items-start">
            <Controller
              control={form.control}
              name="allowNegativeStock"
              render={({ field }) => (
                <Toggle
                  id="allowNegativeStock"
                  checked={field.value}
                  onChange={field.onChange}
                  disabled={!editable}
                  label="Autoriser le stock négatif"
                  description="Si désactivé (recommandé), on ne peut pas vendre plus que la quantité disponible."
                />
              )}
            />
            <Field
              id="defaultAlertThreshold"
              label="Seuil d'alerte par défaut"
              error={errors.defaultAlertThreshold?.message}
              hint="Quantité proposée pour les nouveaux produits : une alerte « stock faible » apparaît en dessous. Modifiable produit par produit."
            >
              <Input id="defaultAlertThreshold" inputMode="decimal" {...form.register("defaultAlertThreshold")} />
            </Field>
          </div>
        </Section>

        <Section title="Dépenses" description="Contrôle des sorties d'argent.">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              id="expenseApprovalThreshold"
              label="Seuil de validation des dépenses (GNF)"
              error={errors.expenseApprovalThreshold?.message}
              hint={
                threshold === 0
                  ? "0 = aucune validation demandée."
                  : threshold !== null
                    ? `Toute dépense de plus de ${formatGnf(threshold, { withCurrency: true })} devra être validée par une personne autorisée.`
                    : undefined
              }
            >
              <Input id="expenseApprovalThreshold" inputMode="numeric" {...form.register("expenseApprovalThreshold")} />
            </Field>
          </div>
        </Section>
      </fieldset>
      {editable && (
        <div className="flex justify-end">
          <SaveButton pending={isSubmitting} disabled={!isDirty} />
        </div>
      )}
    </form>
  );
}
