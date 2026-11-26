import type { FieldErrors, UseFormRegister } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { UserFormValues } from "../api";
import type { Branch } from "../types";

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? <p className="text-sm text-destructive">{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Champs communs à la création et à la modification d'un utilisateur. */
export function UserFormFields({
  register,
  errors,
  branches,
}: {
  register: UseFormRegister<UserFormValues>;
  errors: FieldErrors<UserFormValues>;
  branches: Branch[];
}) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Field id="fullName" label="Nom complet" error={errors.fullName?.message}>
          <Input id="fullName" autoComplete="off" aria-invalid={!!errors.fullName} {...register("fullName")} />
        </Field>
      </div>
      <Field
        id="username"
        label="Identifiant de connexion"
        hint="Ex. awa.camara (ou une adresse e-mail)"
        error={errors.username?.message}
      >
        <Input id="username" autoComplete="off" aria-invalid={!!errors.username} {...register("username")} />
      </Field>
      <Field id="branchId" label="Agence" error={errors.branchId?.message}>
        <NativeSelect id="branchId" aria-invalid={!!errors.branchId} {...register("branchId")}>
          <option value="">Aucune</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id} disabled={!b.isActive}>
              {b.name}
              {!b.isActive && " (désactivée)"}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id="email" label="E-mail (facultatif)" error={errors.email?.message}>
        <Input id="email" type="email" autoComplete="off" aria-invalid={!!errors.email} {...register("email")} />
      </Field>
      <Field id="phone" label="Téléphone (facultatif)" hint="Ex. 622 12 34 56" error={errors.phone?.message}>
        <Input id="phone" type="tel" autoComplete="off" aria-invalid={!!errors.phone} {...register("phone")} />
      </Field>
    </div>
  );
}
