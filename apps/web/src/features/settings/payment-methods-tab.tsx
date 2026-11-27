import { PAYMENT_METHOD_KIND_LABELS, PAYMENT_METHOD_KINDS, type PaymentMethodKind } from "@micka/shared";
import { AlertCircle, ArrowDown, ArrowUp, Loader2, Pencil, Plus, Power, PowerOff, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { usePaymentMethodMutations, usePaymentMethods, type PaymentMethod } from "./api";
import { Field, Section, Toggle } from "@/components/form-section";

const errorMessage = (err: unknown) => (err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");

function MethodDialog({ method, onClose }: { method: PaymentMethod | "new"; onClose: () => void }) {
  const { create, update } = usePaymentMethodMutations();
  const isNew = method === "new";
  const [name, setName] = useState(isNew ? "" : method.name);
  const [kind, setKind] = useState<PaymentMethodKind>(isNew ? "MOBILE_MONEY" : method.kind);
  const [requiresReference, setRequiresReference] = useState(isNew ? true : method.requiresReference);
  const [error, setError] = useState<string | null>(null);
  const pending = create.isPending || update.isPending;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Le nom du mode de paiement est obligatoire.");
    try {
      if (isNew) await create.mutateAsync({ name: name.trim(), kind, requiresReference });
      else await update.mutateAsync({ id: method.id, name: name.trim(), kind, requiresReference });
      toast.success(isNew ? "Mode de paiement ajouté." : "Mode de paiement modifié.");
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogTitle>{isNew ? "Nouveau mode de paiement" : `Modifier « ${method.name} »`}</DialogTitle>
        <DialogDescription>Un simple libellé : aucune connexion aux opérateurs n'est réalisée.</DialogDescription>
        <form onSubmit={submit} noValidate className="space-y-4">
          <Field id="pm-name" label="Nom" error={error ?? undefined}>
            <Input id="pm-name" value={name} placeholder="Ex. Wave" onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <Field id="pm-kind" label="Type">
            <NativeSelect id="pm-kind" value={kind} onChange={(e) => setKind(e.target.value as PaymentMethodKind)}>
              {PAYMENT_METHOD_KINDS.map((k) => (
                <option key={k} value={k}>
                  {PAYMENT_METHOD_KIND_LABELS[k]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Toggle
            id="pm-ref"
            checked={requiresReference}
            onChange={setRequiresReference}
            label="Référence obligatoire"
            description="Ex. numéro de transaction Orange Money ou de chèque, à saisir à chaque paiement pour contrôle."
          />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Annuler
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {isNew ? "Ajouter" : "Enregistrer"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PaymentMethodsTab({ editable }: { editable: boolean }) {
  const methods = usePaymentMethods();
  const { update, reorder, remove } = usePaymentMethodMutations();
  const [editing, setEditing] = useState<PaymentMethod | "new" | null>(null);
  const [deleting, setDeleting] = useState<PaymentMethod | null>(null);

  async function move(index: number, delta: number) {
    if (!methods.data) return;
    const ids = methods.data.map((m) => m.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + delta, 0, moved!);
    try {
      await reorder.mutateAsync(ids);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function toggle(m: PaymentMethod) {
    try {
      await update.mutateAsync({ id: m.id, isActive: !m.isActive });
      toast.success(m.isActive ? `« ${m.name} » désactivé.` : `« ${m.name} » réactivé.`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <Section
      title="Modes de paiement"
      description="Proposés lors des encaissements, dans cet ordre. Les totaux et soldes sont calculés séparément pour chaque mode."
      actions={
        editable && (
          <Button onClick={() => setEditing("new")} className="shrink-0">
            <Plus />
            Ajouter
          </Button>
        )
      }
    >
      {methods.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{errorMessage(methods.error)}</span>
        </Alert>
      ) : !methods.data ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      ) : (
        <Card className="divide-y shadow-none">
          {methods.data.map((m, index) => (
            <div key={m.id} className={cn("flex flex-col gap-3 p-4 sm:flex-row sm:items-center", !m.isActive && "bg-muted/40")}>
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="w-6 text-center text-sm text-muted-foreground">{index + 1}</span>
                <div className="min-w-0">
                  <p className={cn("font-medium", !m.isActive && "text-muted-foreground line-through")}>{m.name}</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    <Badge variant="outline">{PAYMENT_METHOD_KIND_LABELS[m.kind]}</Badge>
                    {m.requiresReference && <Badge>Référence obligatoire</Badge>}
                    {!m.isActive && <Badge variant="muted">Désactivé</Badge>}
                  </div>
                </div>
              </div>
              {editable && (
                <div className="flex flex-wrap items-center gap-1 pl-9 sm:pl-0">
                  <Button variant="ghost" size="icon" className="size-8" disabled={index === 0 || reorder.isPending} onClick={() => move(index, -1)} aria-label={`Monter ${m.name}`}>
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    disabled={index === methods.data.length - 1 || reorder.isPending}
                    onClick={() => move(index, 1)}
                    aria-label={`Descendre ${m.name}`}
                  >
                    <ArrowDown />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setEditing(m)}>
                    <Pencil />
                    Modifier
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => toggle(m)} disabled={update.isPending}>
                    {m.isActive ? <PowerOff /> : <Power />}
                    {m.isActive ? "Désactiver" : "Réactiver"}
                  </Button>
                  {!m.inUse && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => setDeleting(m)}
                      aria-label={`Supprimer ${m.name}`}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </Card>
      )}
      {editable && <p className="mt-3 text-xs text-muted-foreground">Un mode déjà utilisé ne peut pas être supprimé (historique) : désactivez-le.</p>}

      {editing && <MethodDialog method={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Supprimer « ${deleting?.name ?? ""} » ?`}
        description={<p>Ce mode de paiement n'a jamais été utilisé : il sera supprimé définitivement.</p>}
        confirmLabel="Supprimer"
        destructive
        pending={remove.isPending}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove.mutateAsync(deleting.id);
            toast.success("Mode de paiement supprimé.");
            setDeleting(null);
          } catch (err) {
            toast.error(errorMessage(err));
          }
        }}
      />
    </Section>
  );
}
