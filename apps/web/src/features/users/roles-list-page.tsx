import { AlertCircle, FilePlus2, LayoutTemplate, Loader2, Pencil, Plus, Power, PowerOff, ShieldCheck, Trash2, Users } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { useDeleteRole, useRoles, useRoleTemplates, useToggleRole } from "./api";
import type { RoleSummary } from "./types";

function NewRoleDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const templates = useRoleTemplates();
  const navigate = useNavigate();
  const go = (template?: string) => {
    onOpenChange(false);
    navigate(template ? `/utilisateurs/roles/nouveau?modele=${template}` : "/utilisateurs/roles/nouveau");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogTitle>Nouveau rôle</DialogTitle>
        <DialogDescription>Partez de zéro ou d'un modèle proposé par le cahier des charges, puis ajustez.</DialogDescription>
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => go()}
            className="flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors hover:border-primary/50 hover:bg-secondary/50"
          >
            <FilePlus2 className="size-5 shrink-0 text-primary" />
            <span>
              <span className="block text-sm font-medium">Rôle vide</span>
              <span className="block text-xs text-muted-foreground">Choisir chaque permission soi-même</span>
            </span>
          </button>
          {templates.data?.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => go(t.key)}
              className="flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors hover:border-primary/50 hover:bg-secondary/50"
            >
              <LayoutTemplate className="size-5 shrink-0 text-primary" />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{t.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {t.description} · {t.permissions.length} permissions
                </span>
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RolesListPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("roles.manage");
  const roles = useRoles();
  const toggleRole = useToggleRole();
  const deleteRole = useDeleteRole();
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<{ role: RoleSummary; action: "toggle" | "delete" } | null>(null);

  async function confirm() {
    if (!pending) return;
    try {
      if (pending.action === "delete") {
        await deleteRole.mutateAsync(pending.role.id);
        toast.success("Rôle supprimé.");
      } else {
        await toggleRole.mutateAsync({ id: pending.role.id, isActive: !pending.role.isActive });
        toast.success(pending.role.isActive ? "Rôle désactivé." : "Rôle réactivé.");
      }
      setPending(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Un rôle regroupe des permissions. Un utilisateur peut avoir plusieurs rôles : il cumule leurs permissions.
        </p>
        {canManage && (
          <Button onClick={() => setCreating(true)} className="shrink-0" aria-label="Nouveau rôle">
            <Plus />
            <span className="hidden sm:inline">Nouveau rôle</span>
          </Button>
        )}
      </div>

      {roles.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{roles.error instanceof ApiError ? roles.error.message : "Impossible de charger les rôles."}</span>
        </Alert>
      ) : roles.isLoading ? (
        <Card className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" /> Chargement…
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {roles.data?.map((role) => (
            <Card key={role.id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                    <ShieldCheck className="size-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="truncate font-semibold">{role.name}</h3>
                    {role.isSystem ? (
                      <Badge>Rôle système</Badge>
                    ) : (
                      !role.isActive && <Badge variant="muted">Désactivé</Badge>
                    )}
                  </div>
                </div>
              </div>
              <p className="mt-3 line-clamp-2 min-h-10 text-sm text-muted-foreground">{role.description || "Aucune description."}</p>
              <div className="mt-4 flex gap-4 text-sm">
                <span className="flex items-center gap-1.5">
                  <Users className="size-4 text-muted-foreground" />
                  {role.usersCount} utilisateur{role.usersCount > 1 ? "s" : ""}
                </span>
                <span className="text-muted-foreground">
                  {role.isSystem ? "Toutes les permissions" : `${role.permissionsCount} permission${role.permissionsCount > 1 ? "s" : ""}`}
                </span>
              </div>
              <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
                <Button asChild variant="outline" size="sm">
                  <Link to={`/utilisateurs/roles/${role.id}`}>
                    <Pencil />
                    {canManage ? "Modifier" : "Voir"}
                  </Link>
                </Button>
                {canManage && !role.isSystem && (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => setPending({ role, action: "toggle" })}>
                      {role.isActive ? <PowerOff /> : <Power />}
                      {role.isActive ? "Désactiver" : "Réactiver"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => setPending({ role, action: "delete" })}
                    >
                      <Trash2 />
                      Supprimer
                    </Button>
                  </>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <NewRoleDialog open={creating} onOpenChange={setCreating} />
      <ConfirmDialog
        open={!!pending}
        onOpenChange={(open) => !open && setPending(null)}
        title={
          pending?.action === "delete"
            ? `Supprimer le rôle « ${pending.role.name} » ?`
            : pending?.role.isActive
              ? `Désactiver le rôle « ${pending.role.name} » ?`
              : `Réactiver le rôle « ${pending?.role.name ?? ""} » ?`
        }
        description={
          <p>
            {pending?.action === "delete"
              ? "Cette action est définitive. Elle n'est possible que si aucun utilisateur n'a ce rôle."
              : pending?.role.isActive
                ? `Les ${pending.role.usersCount} utilisateur(s) qui ont ce rôle perdront ses permissions dès leur prochaine action.`
                : "Les utilisateurs qui ont ce rôle retrouveront ses permissions."}
          </p>
        }
        confirmLabel={pending?.action === "delete" ? "Supprimer" : pending?.role.isActive ? "Désactiver" : "Réactiver"}
        destructive={pending?.action === "delete" || pending?.role.isActive}
        pending={toggleRole.isPending || deleteRole.isPending}
        onConfirm={confirm}
      />
    </div>
  );
}
