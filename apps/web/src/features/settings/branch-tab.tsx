import { AlertCircle, Loader2, Pencil, Plus, Power, PowerOff, Users, Wallet } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useMe } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { applyApiErrors } from "@/lib/form-errors";
import { cn } from "@/lib/utils";
import { useAssignableUsers, useBranchList, useCashRegisterMutations, useCashRegisters, useUpdateBranch, type BranchInfo, type CashRegister } from "./api";
import { Field, SaveButton, Section } from "@/components/form-section";

const errorMessage = (err: unknown) => (err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
const BRANCH_FIELDS = ["name", "address", "phone"] as const;
type BranchForm = Record<(typeof BRANCH_FIELDS)[number], string>;

function BranchSection({ branch, editable }: { branch: BranchInfo; editable: boolean }) {
  const update = useUpdateBranch();
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<BranchForm>({
    values: { name: branch.name, address: branch.address ?? "", phone: branch.phone?.replace(/^\+224/, "") ?? "" },
  });
  const { errors, isDirty, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      await update.mutateAsync({ id: branch.id, ...values });
      toast.success("Agence enregistrée.");
    } catch (err) {
      setServerError(applyApiErrors(err, form.setError, BRANCH_FIELDS));
    }
  });

  return (
    <Section
      title="Agence principale"
      description="La V1 gère une seule agence (le cahier des charges prévoit la gestion de plusieurs agences pour plus tard)."
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {serverError && (
          <Alert variant="destructive">
            <AlertCircle />
            <span>{serverError}</span>
          </Alert>
        )}
        <fieldset disabled={!editable} className="grid gap-5 sm:grid-cols-2">
          <Field id="branch-name" label="Nom de l'agence" error={errors.name?.message}>
            <Input id="branch-name" aria-invalid={!!errors.name} {...form.register("name")} />
          </Field>
          <Field id="branch-phone" label="Téléphone (facultatif)" hint="Ex. 622 12 34 56" error={errors.phone?.message}>
            <Input id="branch-phone" type="tel" aria-invalid={!!errors.phone} {...form.register("phone")} />
          </Field>
          <div className="sm:col-span-2">
            <Field id="branch-address" label="Adresse (facultatif)" error={errors.address?.message}>
              <Input id="branch-address" aria-invalid={!!errors.address} {...form.register("address")} />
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

function RegisterDialog({ register, onClose }: { register: CashRegister | "new"; onClose: () => void }) {
  const { create, update } = useCashRegisterMutations();
  const isNew = register === "new";
  const [name, setName] = useState(isNew ? "" : register.name);
  const [error, setError] = useState<string | null>(null);
  const pending = create.isPending || update.isPending;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Le nom de la caisse est obligatoire.");
    try {
      if (isNew) await create.mutateAsync(name.trim());
      else await update.mutateAsync({ id: register.id, name: name.trim() });
      toast.success(isNew ? "Caisse créée." : "Caisse renommée.");
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogTitle>{isNew ? "Nouvelle caisse" : `Renommer « ${register.name} »`}</DialogTitle>
        <form onSubmit={submit} noValidate className="space-y-4">
          <Field id="register-name" label="Nom de la caisse" error={error ?? undefined}>
            <Input id="register-name" value={name} placeholder="Ex. Caisse 1" onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Annuler
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {isNew ? "Créer" : "Enregistrer"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Employés autorisés à ouvrir la caisse : choisis par l'administrateur. */
function RegisterUsersDialog({ register, onClose }: { register: CashRegister; onClose: () => void }) {
  const candidates = useAssignableUsers();
  const { setUsers } = useCashRegisterMutations();
  const [selected, setSelected] = useState<Set<string>>(() => new Set(register.users.map((u) => u.id)));
  const [error, setError] = useState<string | null>(null);

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  async function save() {
    setError(null);
    try {
      await setUsers.mutateAsync({ id: register.id, userIds: [...selected] });
      toast.success(`Employés de « ${register.name} » enregistrés.`);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !setUsers.isPending && onClose()}>
      <DialogContent className="max-h-[92vh] grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogTitle>Employés de « {register.name} »</DialogTitle>
        <DialogDescription>Seuls les employés cochés peuvent ouvrir cette caisse. L'administrateur peut ouvrir toutes les caisses.</DialogDescription>
        {error && (
          <Alert variant="destructive">
            <AlertCircle />
            <span>{error}</span>
          </Alert>
        )}
        {candidates.isError ? (
          <Alert variant="destructive">
            <AlertCircle />
            <span>{errorMessage(candidates.error)}</span>
          </Alert>
        ) : !candidates.data ? (
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        ) : candidates.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun employé actif : créez d'abord les comptes dans Utilisateurs.</p>
        ) : (
          <div className="divide-y rounded-lg border">
            {candidates.data.map((u) => (
              <label key={u.id} className="flex cursor-pointer items-center gap-3 p-3 hover:bg-muted/40">
                <Checkbox checked={selected.has(u.id)} onCheckedChange={(v) => toggle(u.id, v === true)} />
                <span className="flex-1">
                  <span className="font-medium">{u.fullName}</span> <span className="text-xs text-muted-foreground">@{u.username}</span>
                </span>
              </label>
            ))}
          </div>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose} disabled={setUsers.isPending}>
            Annuler
          </Button>
          <Button onClick={save} disabled={setUsers.isPending || !candidates.data}>
            {setUsers.isPending && <Loader2 className="animate-spin" />}
            Enregistrer
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RegistersSection({ editable }: { editable: boolean }) {
  const registers = useCashRegisters();
  const { update } = useCashRegisterMutations();
  const [editing, setEditing] = useState<CashRegister | "new" | null>(null);
  const [assigning, setAssigning] = useState<CashRegister | null>(null);
  // L'attribution des caisses est réservée à l'administrateur.
  const isAdmin = useMe().isSystemAdmin;

  async function toggle(r: CashRegister) {
    try {
      await update.mutateAsync({ id: r.id, isActive: !r.isActive });
      toast.success(r.isActive ? `« ${r.name} » désactivée.` : `« ${r.name} » réactivée.`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <Section
      title="Caisses"
      description="Points d'encaissement (Caisse 1, Caisse 2…). Chaque caisse n'est ouverte que par les employés qui lui sont attribués (et par l'administrateur)."
      actions={
        editable && (
          <Button onClick={() => setEditing("new")} className="shrink-0">
            <Plus />
            Nouvelle caisse
          </Button>
        )
      }
    >
      {registers.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{errorMessage(registers.error)}</span>
        </Alert>
      ) : !registers.data ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      ) : registers.data.length === 0 ? (
        <div className="flex flex-col items-center rounded-lg border border-dashed py-10 text-center">
          <Wallet className="size-8 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">Aucune caisse</p>
          <p className="text-xs text-muted-foreground">Créez au moins une caisse pour pouvoir encaisser les ventes.</p>
        </div>
      ) : (
        <Card className="divide-y shadow-none">
          {registers.data.map((r) => (
            <div key={r.id} className={cn("flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between", !r.isActive && "bg-muted/40")}>
              <div className="flex items-center gap-3">
                <div className="flex size-9 items-center justify-center rounded-lg bg-secondary text-primary">
                  <Wallet className="size-4" />
                </div>
                <div>
                  <p className={cn("font-medium", !r.isActive && "text-muted-foreground")}>{r.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {r.branch.name} · {r.sessionsCount} session{r.sessionsCount > 1 ? "s" : ""}
                  </p>
                  <p className={cn("text-xs", r.users.length ? "text-muted-foreground" : "text-amber-700")}>
                    {r.users.length ? `Employés : ${r.users.map((u) => u.fullName).join(", ")}` : "Aucun employé attribué : seul l'administrateur peut l'ouvrir."}
                  </p>
                </div>
                {!r.isActive && <Badge variant="muted">Désactivée</Badge>}
              </div>
              {(editable || isAdmin) && (
                <div className="flex flex-wrap gap-1 pl-12 sm:pl-0">
                  {isAdmin && (
                    <Button variant="ghost" size="sm" onClick={() => setAssigning(r)}>
                      <Users />
                      Employés
                    </Button>
                  )}
                  {editable && (
                    <>
                      <Button variant="ghost" size="sm" onClick={() => setEditing(r)}>
                        <Pencil />
                        Renommer
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => toggle(r)} disabled={update.isPending}>
                        {r.isActive ? <PowerOff /> : <Power />}
                        {r.isActive ? "Désactiver" : "Réactiver"}
                      </Button>
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
        </Card>
      )}
      {editing && <RegisterDialog register={editing} onClose={() => setEditing(null)} />}
      {assigning && <RegisterUsersDialog register={assigning} onClose={() => setAssigning(null)} />}
    </Section>
  );
}

export function BranchTab({ editable }: { editable: boolean }) {
  const branches = useBranchList();
  const main = branches.data?.find((b) => b.isActive) ?? branches.data?.[0];
  return (
    <div className="space-y-6">
      {main ? <BranchSection branch={main} editable={editable} /> : <Loader2 className="size-5 animate-spin text-muted-foreground" />}
      <RegistersSection editable={editable} />
    </div>
  );
}
