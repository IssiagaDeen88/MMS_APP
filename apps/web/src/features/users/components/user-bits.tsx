import type { UserStatus } from "@micka/shared";
import { Check, Copy, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn, initials } from "@/lib/utils";
import { STATUS_LABELS } from "../labels";
import type { RoleRef, RoleSummary } from "../types";

export function UserAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-semibold text-secondary-foreground",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

export function UserStatusBadge({ status, locked }: { status: UserStatus; locked?: boolean }) {
  if (locked && status === "ACTIVE") {
    return (
      <Badge variant="warning">
        <Lock />
        Bloqué
      </Badge>
    );
  }
  const variant = status === "ACTIVE" ? "success" : status === "DISABLED" ? "muted" : "outline";
  return (
    <Badge variant={variant}>
      <span className={cn("size-1.5 rounded-full", status === "ACTIVE" ? "bg-success" : "bg-muted-foreground")} />
      {STATUS_LABELS[status]}
    </Badge>
  );
}

export function RoleBadges({ roles }: { roles: RoleRef[] }) {
  if (roles.length === 0) return <span className="text-muted-foreground">Aucun rôle</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {roles.map((role) => (
        <Badge key={role.id} variant={role.isSystem ? "default" : "outline"} className={cn(!role.isActive && "line-through opacity-60")}>
          {role.isSystem && <ShieldCheck />}
          {role.name}
        </Badge>
      ))}
    </div>
  );
}

/** Cases à cocher des rôles actifs (le rôle système n'apparaît que pour un administrateur). */
export function RoleCheckboxList({
  roles,
  value,
  onChange,
  canAssignSystem,
}: {
  roles: RoleSummary[];
  value: string[];
  onChange: (ids: string[]) => void;
  canAssignSystem: boolean;
}) {
  const visible = roles.filter((r) => (r.isActive || value.includes(r.id)) && (!r.isSystem || canAssignSystem || value.includes(r.id)));
  if (visible.length === 0) {
    return <p className="text-sm text-muted-foreground">Aucun rôle disponible. Créez d'abord un rôle dans l'onglet « Rôles ».</p>;
  }
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {visible.map((role) => {
        const checked = value.includes(role.id);
        const locked = role.isSystem && !canAssignSystem;
        return (
          <label
            key={role.id}
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/50",
              checked && "border-primary/50 bg-secondary/60",
              locked && "cursor-not-allowed opacity-60",
            )}
          >
            <Checkbox
              checked={checked}
              disabled={locked}
              onCheckedChange={(state) =>
                onChange(state === true ? [...value, role.id] : value.filter((id) => id !== role.id))
              }
              className="mt-0.5"
            />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-sm font-medium">
                {role.isSystem && <ShieldCheck className="size-4 text-primary" />}
                {role.name}
              </span>
              <span className="block text-xs text-muted-foreground">
                {role.isSystem ? "Toutes les permissions" : `${role.permissionsCount} permission${role.permissionsCount > 1 ? "s" : ""}`}
                {!role.isActive && " · désactivé"}
              </span>
            </span>
          </label>
        );
      })}
    </div>
  );
}

/** Affiche une seule fois le mot de passe provisoire, avec un bouton « Copier ». */
export function TemporaryPasswordDialog({
  open,
  onClose,
  userName,
  login,
  password,
  title = "Compte créé",
}: {
  open: boolean;
  onClose: () => void;
  userName: string;
  login: string;
  password: string;
  title?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(password);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent onPointerDownOutside={(e) => e.preventDefault()}>
        <div className="flex size-11 items-center justify-center rounded-xl bg-secondary text-primary">
          <KeyRound className="size-6" />
        </div>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          Communiquez ces informations à <strong className="text-foreground">{userName}</strong>. Il devra choisir son
          propre mot de passe à sa première connexion.
        </DialogDescription>

        <div className="space-y-3 rounded-lg border bg-muted/50 p-4 text-sm">
          <div className="flex justify-between gap-4">
            <span className="text-muted-foreground">Identifiant</span>
            <span className="font-medium break-all">{login}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground">Mot de passe provisoire</span>
            <span className="flex items-center gap-2">
              <code className="rounded bg-card px-2 py-1 font-mono text-base font-semibold tracking-wider">{password}</code>
              <Button variant="outline" size="icon" className="size-8" onClick={copy} aria-label="Copier le mot de passe">
                {copied ? <Check className="text-success" /> : <Copy />}
              </Button>
            </span>
          </div>
        </div>

        <Alert variant="warning">
          <Lock />
          <span>Ce mot de passe ne sera plus jamais affiché. Notez-le ou copiez-le maintenant.</span>
        </Alert>

        <Button onClick={onClose}>J'ai noté le mot de passe</Button>
      </DialogContent>
    </Dialog>
  );
}
