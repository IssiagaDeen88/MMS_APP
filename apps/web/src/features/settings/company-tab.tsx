import { AlertCircle, ImageUp, Loader2, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { applyApiErrors } from "@/lib/form-errors";
import { useRemoveLogo, useUpdateSettings, useUploadLogo, type Settings } from "./api";
import { Field, SaveButton, Section } from "@/components/form-section";

const DEFAULT_LOGO = "/brand/logo-mms-compact.webp";
const ACCEPTED = ["image/png", "image/jpeg", "image/webp"];
const MAX_BYTES = 500 * 1024;

const FIELDS = ["name", "legalName", "nif", "rccm", "address", "phone", "email"] as const;
type IdentityForm = Record<(typeof FIELDS)[number], string>;

function LogoSection({ settings, editable }: { settings: Settings; editable: boolean }) {
  const upload = useUploadLogo();
  const remove = useRemoveLogo();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  async function onFile(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!ACCEPTED.includes(file.type)) return setError("Choisissez une image PNG, JPEG ou WebP.");
    if (file.size > MAX_BYTES) return setError(`Image trop lourde (${Math.round(file.size / 1024)} Ko) : 500 Ko maximum.`);
    try {
      await upload.mutateAsync(file);
      toast.success("Logo enregistré.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Envoi du logo impossible.");
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  return (
    <Section title="Logo" description="Affiché dans le menu, sur les factures, les reçus et l'application mobile. PNG, JPEG ou WebP, 500 Ko maximum.">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <div className="flex h-28 w-52 shrink-0 items-center justify-center rounded-xl border bg-[repeating-conic-gradient(#f1f5f2_0%_25%,#fff_0%_50%)] bg-[length:16px_16px] p-3">
          <img src={settings.logoUrl ?? DEFAULT_LOGO} alt="Logo de l'entreprise" className="max-h-full max-w-full object-contain" />
        </div>
        <div className="space-y-3">
          {!settings.logoUrl && <p className="text-sm text-muted-foreground">Aucun logo enregistré : le logo Micka Multi-Services est affiché par défaut.</p>}
          {editable && (
            <div className="flex flex-wrap gap-2">
              <input ref={input} type="file" accept={ACCEPTED.join(",")} className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
              <Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={upload.isPending}>
                {upload.isPending ? <Loader2 className="animate-spin" /> : <ImageUp />}
                {settings.logoUrl ? "Remplacer le logo" : "Choisir un logo"}
              </Button>
              {settings.logoUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={remove.isPending}
                  onClick={async () => {
                    await remove.mutateAsync();
                    toast.success("Logo retiré.");
                  }}
                >
                  <Trash2 />
                  Retirer
                </Button>
              )}
            </div>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </div>
    </Section>
  );
}

export function CompanyTab({ settings, editable }: { settings: Settings; editable: boolean }) {
  const update = useUpdateSettings();
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<IdentityForm>({
    values: {
      name: settings.name,
      legalName: settings.legalName ?? "",
      nif: settings.nif ?? "",
      rccm: settings.rccm ?? "",
      address: settings.address ?? "",
      phone: settings.phone?.replace(/^\+224/, "") ?? "",
      email: settings.email ?? "",
    },
  });
  const { errors, isDirty, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    // Seuls les champs modifiés sont envoyés.
    const dirty = Object.fromEntries(FIELDS.filter((f) => form.formState.dirtyFields[f]).map((f) => [f, values[f]]));
    try {
      await update.mutateAsync(dirty);
      toast.success("Informations de l'entreprise enregistrées.");
    } catch (err) {
      setServerError(applyApiErrors(err, form.setError, FIELDS));
    }
  });

  const text = (name: (typeof FIELDS)[number], label: string, hint?: string, type = "text") => (
    <Field id={name} label={label} hint={hint} error={errors[name]?.message}>
      <Input id={name} type={type} aria-invalid={!!errors[name]} {...form.register(name)} />
    </Field>
  );

  return (
    <div className="space-y-6">
      <LogoSection settings={settings} editable={editable} />

      <Section title="Identité de l'entreprise" description="Ces informations figurent sur les factures et les reçus.">
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          {serverError && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{serverError}</span>
            </Alert>
          )}
          <fieldset disabled={!editable} className="grid gap-5 sm:grid-cols-2">
            {text("name", "Nom commercial")}
            {text("legalName", "Raison sociale (facultatif)")}
            {text("nif", "NIF (facultatif)", "Numéro d'identification fiscale")}
            {text("rccm", "RCCM (facultatif)", "Registre du commerce et du crédit mobilier")}
            {text("phone", "Téléphone (facultatif)", "Ex. 622 12 34 56", "tel")}
            {text("email", "E-mail (facultatif)", undefined, "email")}
            <div className="sm:col-span-2">{text("address", "Adresse (facultatif)", "Ex. Kaloum, Conakry")}</div>
          </fieldset>
          <div className="flex flex-col gap-3 border-t pt-5 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <span>
              Devise : <strong className="text-foreground">{settings.currency}</strong> · Fuseau horaire :{" "}
              <strong className="text-foreground">{settings.timezone}</strong> (fixés par le cahier des charges)
            </span>
            {editable && <SaveButton pending={isSubmitting} disabled={!isDirty} />}
          </div>
        </form>
      </Section>
    </div>
  );
}
