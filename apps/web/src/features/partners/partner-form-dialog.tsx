import { AlertCircle, AlertTriangle, Loader2, Save } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Link } from "react-router";
import { toast } from "sonner";
import { Field } from "@/components/form-section";
import { GnfInput } from "@/components/gnf-input";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { applyApiErrors } from "@/lib/form-errors";
import { usePartnerMutations, type Partner, type PartnerKind, type PartnerPayload } from "./api";
import { formatPhone, PARTNER_CONFIG } from "./config";

interface FormValues {
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  creditLimit: number | null;
  contactName: string;
  paymentTerms: string;
  openingBalance: number | null;
}

const FIELDS = ["name", "phone", "email", "address", "notes", "creditLimit", "contactName", "paymentTerms", "openingBalance"] as const;
const textareaClass =
  "min-h-20 w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30";
const blankToNull = (v: string) => (v.trim() === "" ? null : v.trim());

/** Création ou modification d'un client / fournisseur. */
export function PartnerFormDialog({
  kind,
  partner,
  onClose,
  onCreated,
}: {
  kind: PartnerKind;
  partner?: Partner;
  onClose: () => void;
  onCreated?: (partner: Partner) => void;
}) {
  const config = PARTNER_CONFIG[kind];
  const isNew = !partner;
  const { create, update } = usePartnerMutations(kind);
  // Plafond de crédit : droit à part (« Modifier un client » ne suffit pas).
  const canSetCreditLimit = useAuth().hasPermission("customers.credit_limit");
  const [serverError, setServerError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<{ id: string; name: string } | null>(null);

  const form = useForm<FormValues>({
    defaultValues: {
      name: partner?.name ?? "",
      phone: partner?.phone ? formatPhone(partner.phone) : "",
      email: partner?.email ?? "",
      address: partner?.address ?? "",
      notes: partner?.notes ?? "",
      creditLimit: partner?.creditLimit ?? 0,
      contactName: partner?.contactName ?? "",
      paymentTerms: partner?.paymentTerms ?? "",
      openingBalance: null,
    },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = (allowDuplicatePhone: boolean) =>
    form.handleSubmit(async (v) => {
      setServerError(null);
      if (kind === "customer" && v.creditLimit === null) return form.setError("creditLimit", { message: "Saisissez un montant entier en GNF (0 = pas de crédit)." });
      const payload: PartnerPayload = {
        name: v.name.trim(),
        phone: blankToNull(v.phone),
        email: blankToNull(v.email),
        address: blankToNull(v.address),
        notes: blankToNull(v.notes),
        ...(kind === "customer" ? (canSetCreditLimit ? { creditLimit: v.creditLimit ?? 0 } : {}) : { contactName: blankToNull(v.contactName), paymentTerms: blankToNull(v.paymentTerms) }),
        ...(isNew && v.openingBalance ? { openingBalance: v.openingBalance } : {}),
        ...(allowDuplicatePhone && { allowDuplicatePhone: true }),
      };
      try {
        if (isNew) {
          const created = await create.mutateAsync(payload);
          toast.success(`${config.one[0]!.toUpperCase()}${config.one.slice(1)} « ${created.name} » créé.`);
          onCreated?.(created);
        } else {
          await update.mutateAsync({ id: partner.id, ...payload });
          toast.success("Modifications enregistrées.");
        }
        onClose();
      } catch (err) {
        if (err instanceof ApiError && err.code === "PHONE_IN_USE") {
          const existing = (err.details as { existing?: { id: string; name: string } }[] | undefined)?.[0]?.existing;
          setDuplicate(existing ?? { id: "", name: "un autre" });
          return;
        }
        setServerError(applyApiErrors(err, form.setError, FIELDS));
      }
    })();

  return (
    <Dialog open onOpenChange={(open) => !open && !isSubmitting && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-xl grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogTitle>{isNew ? config.newLabel : `Modifier ${config.the}`}</DialogTitle>
        <DialogDescription>{isNew ? "Seul le nom est obligatoire." : partner.name}</DialogDescription>

        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setDuplicate(null);
            void submit(false);
          }}
        >
          {serverError && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{serverError}</span>
            </Alert>
          )}

          <Field id="p-name" label={kind === "customer" ? "Nom du client ou de l'entreprise" : "Nom du fournisseur"} error={errors.name?.message}>
            <Input id="p-name" autoFocus {...form.register("name", { required: "Le nom est obligatoire." })} />
          </Field>
          {kind === "supplier" && (
            <Field id="p-contact" label="Personne à contacter" error={errors.contactName?.message}>
              <Input id="p-contact" {...form.register("contactName")} />
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="p-phone" label="Téléphone" hint="Ex. 622 12 34 56" error={errors.phone?.message}>
              <Input
                id="p-phone"
                type="tel"
                inputMode="tel"
                autoComplete="off"
                {...form.register("phone", { onChange: () => setDuplicate(null) })}
              />
            </Field>
            <Field id="p-email" label="E-mail" error={errors.email?.message}>
              <Input id="p-email" type="email" autoComplete="off" {...form.register("email")} />
            </Field>
          </div>

          {duplicate && (
            <Alert className="border-warning/40 bg-warning/10">
              <AlertTriangle className="text-amber-700" />
              <div className="space-y-2">
                <p>
                  Ce numéro est déjà celui {kind === "customer" ? "du client" : "du fournisseur"} <strong>« {duplicate.name} »</strong>. S'agit-il de la même personne ?
                </p>
                <div className="flex flex-wrap gap-2">
                  {duplicate.id && (
                    <Button asChild size="sm" variant="outline">
                      <Link to={`${config.basePath}/${duplicate.id}`} onClick={onClose}>
                        Voir sa fiche
                      </Link>
                    </Button>
                  )}
                  <Button type="button" size="sm" onClick={() => void submit(true)} disabled={isSubmitting}>
                    {isSubmitting && <Loader2 className="animate-spin" />}
                    Enregistrer quand même
                  </Button>
                </div>
              </div>
            </Alert>
          )}

          <Field id="p-address" label="Adresse" error={errors.address?.message}>
            <Input id="p-address" placeholder="Quartier, commune, ville" {...form.register("address")} />
          </Field>

          {kind === "customer" ? (
            <Field
              id="p-limit"
              label="Plafond de crédit"
              hint={canSetCreditLimit ? "0 = pas de vente à crédit pour ce client." : "Réservé aux utilisateurs ayant le droit « Modifier le plafond de crédit d'un client »."}
              error={errors.creditLimit?.message}
            >
              <Controller control={form.control} name="creditLimit" render={({ field }) => <GnfInput id="p-limit" value={field.value} onChange={field.onChange} disabled={!canSetCreditLimit} />} />
            </Field>
          ) : (
            <Field id="p-terms" label="Conditions de paiement" hint="Ex. « 30 jours », « comptant à la livraison »." error={errors.paymentTerms?.message}>
              <Input id="p-terms" {...form.register("paymentTerms")} />
            </Field>
          )}

          {isNew && (
            <Field id="p-opening" label={config.openingBalanceLabel} hint={config.openingBalanceHint} error={errors.openingBalance?.message}>
              <Controller control={form.control} name="openingBalance" render={({ field }) => <GnfInput id="p-opening" value={field.value} onChange={field.onChange} />} />
            </Field>
          )}

          <Field id="p-notes" label="Notes" error={errors.notes?.message}>
            <textarea id="p-notes" className={textareaClass} {...form.register("notes")} />
          </Field>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              Annuler
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : <Save />}
              {isNew ? "Créer" : "Enregistrer"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
