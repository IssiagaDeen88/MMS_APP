import { computeMargin, formatGnf } from "@micka/shared";
import { AlertCircle, Info, Loader2, Plus, Save } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Field, Section, Toggle } from "@/components/form-section";
import { GnfInput } from "@/components/gnf-input";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { applyApiErrors } from "@/lib/form-errors";
import { cn } from "@/lib/utils";
import { categoryTree, useCategories, useUnitMutations, useUnits, type ProductDetail, type ProductPayload } from "./api";

interface FormValues {
  name: string;
  reference: string;
  barcode: string;
  description: string;
  categoryId: string;
  unitId: string;
  purchasePrice: number | null;
  salePrice: number | null;
  alertThreshold: string;
  trackStock: boolean;
  initialQty: string;
  initialCost: number | null;
}

const API_FIELDS = ["name", "reference", "barcode", "description", "categoryId", "unitId", "purchasePrice", "salePrice", "alertThreshold", "trackStock"] as const;
const toNumber = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));
const textareaClass =
  "min-h-20 w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30";

/**
 * Formulaire produit (création ou modification).
 * En modification, seuls les champs changés sont envoyés.
 */
export function ProductForm({
  product,
  onSubmit,
  onCancel,
}: {
  product?: ProductDetail;
  onSubmit: (payload: Partial<ProductPayload>) => Promise<unknown>;
  onCancel: () => void;
}) {
  const isNew = !product;
  const categories = useCategories();
  const units = useUnits();
  const unitMutations = useUnitMutations();
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<FormValues>({
    defaultValues: {
      name: product?.name ?? "",
      reference: product?.reference ?? "",
      barcode: product?.barcode ?? "",
      description: product?.description ?? "",
      categoryId: product?.category?.id ?? "",
      unitId: product?.unit?.id ?? "",
      purchasePrice: product?.purchasePrice ?? 0,
      salePrice: product?.salePrice ?? null,
      alertThreshold: product ? String(product.alertThreshold) : "",
      trackStock: product?.trackStock ?? true,
      initialQty: "",
      initialCost: null,
    },
  });
  const { errors, isSubmitting, dirtyFields } = form.formState;
  const [salePrice, purchasePrice, trackStock, initialQty, unitId] = form.watch(["salePrice", "purchasePrice", "trackStock", "initialQty", "unitId"]);
  const unit = units.data?.find((u) => u.id === unitId);
  const unitLocked = !!product && product.movementsCount > 0;
  const margin = salePrice !== null ? computeMargin(salePrice, product?.stock.averageCost || purchasePrice || 0) : null;

  const submit = form.handleSubmit(async (v) => {
    setServerError(null);
    if (v.salePrice === null) return form.setError("salePrice", { message: "Saisissez un prix de vente valide (nombre entier de GNF)." });
    if (v.purchasePrice === null) return form.setError("purchasePrice", { message: "Saisissez un prix d'achat valide (ou 0)." });

    const payload: Partial<ProductPayload> = {
      name: v.name,
      reference: v.reference,
      barcode: v.barcode,
      description: v.description,
      categoryId: v.categoryId,
      unitId: v.unitId,
      purchasePrice: v.purchasePrice,
      salePrice: v.salePrice,
      // Vide à la création : l'API applique le seuil par défaut des Paramètres.
      ...(v.alertThreshold.trim() !== "" && { alertThreshold: toNumber(v.alertThreshold) }),
      trackStock: v.trackStock,
    };
    if (isNew && v.trackStock && v.initialQty.trim()) {
      const quantity = toNumber(v.initialQty);
      if (!(quantity > 0)) return form.setError("initialQty", { message: "Quantité invalide." });
      payload.initialStock = { quantity, unitCost: v.initialCost ?? v.purchasePrice };
    }
    // Modification : uniquement ce qui a changé.
    const body = isNew
      ? payload
      : (Object.fromEntries(Object.entries(payload).filter(([k]) => dirtyFields[k as keyof FormValues])) as Partial<ProductPayload>);
    if (!isNew && Object.keys(body).length === 0) return onCancel();

    try {
      await onSubmit(body);
    } catch (err) {
      const message = applyApiErrors(err, form.setError, API_FIELDS);
      // Erreurs du stock initial : affichées sous la quantité.
      if (message && /stock|quantité|décimales/i.test(message) && isNew) form.setError("initialQty", { message });
      else setServerError(message);
    }
  });

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      {serverError && (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{serverError}</span>
        </Alert>
      )}

      <Section title="Identification">
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field id="name" label="Désignation" error={errors.name?.message}>
              <Input id="name" autoFocus={isNew} placeholder="Ex. Eau minérale 1,5 L" aria-invalid={!!errors.name} {...form.register("name", { required: "La désignation est obligatoire." })} />
            </Field>
          </div>
          <Field id="reference" label="Référence" hint={isNew ? "Laissez vide : générée automatiquement (ART-000001…)." : undefined} error={errors.reference?.message}>
            <Input id="reference" placeholder={isNew ? "Automatique" : undefined} aria-invalid={!!errors.reference} {...form.register("reference")} />
          </Field>
          <Field id="barcode" label="Code-barres (facultatif)" error={errors.barcode?.message}>
            <Input id="barcode" inputMode="numeric" aria-invalid={!!errors.barcode} {...form.register("barcode")} />
          </Field>
          <Field id="categoryId" label="Catégorie" error={errors.categoryId?.message}>
            <NativeSelect id="categoryId" {...form.register("categoryId")}>
              <option value="">Sans catégorie</option>
              {categoryTree(categories.data ?? []).map((c) => (
                <option key={c.id} value={c.id} disabled={!c.isActive}>
                  {c.depth ? "    └ " : ""}
                  {c.name}
                  {!c.isActive ? " (désactivée)" : ""}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field
            id="unitId"
            label="Unité de mesure"
            error={errors.unitId?.message}
            hint={unitLocked ? "Verrouillée : le produit a déjà des mouvements de stock." : unit ? (unit.allowsDecimal ? "Quantités décimales autorisées." : "Quantités entières uniquement.") : undefined}
          >
            <div className="flex gap-2">
              <NativeSelect id="unitId" className="flex-1" disabled={unitLocked} {...form.register("unitId")}>
                <option value="">Sans unité</option>
                {units.data?.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.symbol})
                  </option>
                ))}
              </NativeSelect>
              {units.data?.length === 0 && (
                <Button type="button" variant="outline" disabled={unitMutations.addCommon.isPending} onClick={() => unitMutations.addCommon.mutate()}>
                  {unitMutations.addCommon.isPending ? <Loader2 className="animate-spin" /> : <Plus />}
                  Unités courantes
                </Button>
              )}
            </div>
          </Field>
          <div className="sm:col-span-2">
            <Field id="description" label="Description (facultatif)" error={errors.description?.message}>
              <textarea id="description" className={textareaClass} {...form.register("description")} />
            </Field>
          </div>
        </div>
      </Section>

      <Section title="Prix" description="Montants en francs guinéens, sans décimales.">
        <div className="grid gap-5 sm:grid-cols-3">
          <Field id="purchasePrice" label="Prix d'achat" hint="Prix habituel chez le fournisseur." error={errors.purchasePrice?.message}>
            <Controller control={form.control} name="purchasePrice" render={({ field }) => <GnfInput id="purchasePrice" value={field.value} onChange={field.onChange} aria-invalid={!!errors.purchasePrice} />} />
          </Field>
          <Field id="salePrice" label="Prix de vente" error={errors.salePrice?.message}>
            <Controller control={form.control} name="salePrice" render={({ field }) => <GnfInput id="salePrice" value={field.value} onChange={field.onChange} aria-invalid={!!errors.salePrice} />} />
          </Field>
          <div className="space-y-2">
            <span className="text-sm font-medium">Marge</span>
            <div className={cn("flex h-10 items-center rounded-md border px-3 text-sm", margin && margin.amount < 0 ? "border-destructive/40 bg-destructive/5 text-destructive" : "bg-muted/50")}>
              {margin ? (
                <>
                  <strong>{formatGnf(margin.amount)}</strong>
                  {margin.rate !== null && <span className="ml-2 text-muted-foreground">({margin.rate.toLocaleString("fr-FR")} %)</span>}
                </>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {product?.stock.averageCost ? "Calculée sur le coût moyen du stock (CUMP)." : "Calculée sur le prix d'achat."}
              {margin && margin.amount < 0 && " Attention : vente à perte."}
            </p>
          </div>
        </div>
      </Section>

      <Section title="Stock">
        <div className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2 sm:items-start">
            <Controller
              control={form.control}
              name="trackStock"
              render={({ field }) => (
                <Toggle
                  id="trackStock"
                  checked={field.value}
                  onChange={field.onChange}
                  label="Suivre le stock de ce produit"
                  description="Décochez pour un article sans stock (frais, prestation vendue au comptoir…)."
                />
              )}
            />
            {trackStock && (
              <Field id="alertThreshold" label="Seuil d'alerte" hint="Alerte « stock faible » à ce niveau ou en dessous." error={errors.alertThreshold?.message}>
                <Input id="alertThreshold" inputMode="decimal" placeholder={isNew ? "Valeur par défaut des Paramètres" : undefined} aria-invalid={!!errors.alertThreshold} {...form.register("alertThreshold")} />
              </Field>
            )}
          </div>

          {isNew && trackStock && (
            <div className="rounded-lg border border-dashed p-4">
              <p className="mb-3 flex items-center gap-2 text-sm font-medium">
                <Info className="size-4 text-primary" /> Stock de départ (facultatif)
              </p>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field id="initialQty" label={`Quantité en stock${unit ? ` (${unit.symbol})` : ""}`} error={errors.initialQty?.message}>
                  <Input id="initialQty" inputMode="decimal" placeholder="0" {...form.register("initialQty")} />
                </Field>
                {initialQty.trim() !== "" && (
                  <Field id="initialCost" label="Coût unitaire" hint="Par défaut : le prix d'achat. Sert au calcul du coût moyen (CUMP).">
                    <Controller
                      control={form.control}
                      name="initialCost"
                      render={({ field }) => <GnfInput id="initialCost" value={field.value ?? purchasePrice} onChange={field.onChange} />}
                    />
                  </Field>
                )}
              </div>
            </div>
          )}
        </div>
      </Section>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
          Annuler
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? <Loader2 className="animate-spin" /> : <Save />}
          {isNew ? "Créer le produit" : "Enregistrer"}
        </Button>
      </div>
    </form>
  );
}
