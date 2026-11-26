import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  Archive,
  Eye,
  KeyRound,
  Loader2,
  MoreVertical,
  Power,
  PowerOff,
  Search,
  UserPlus,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Pagination } from "@/components/pagination";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { applyApiErrors } from "@/lib/form-errors";
import { formatRelative } from "@/lib/format";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import {
  useBranches,
  useChangeStatus,
  useCreateUser,
  useResetPassword,
  useRoles,
  useUsers,
  type StatusAction,
  type UserFormValues,
} from "./api";
import { RoleBadges, RoleCheckboxList, TemporaryPasswordDialog, UserAvatar, UserStatusBadge } from "./components/user-bits";
import { UserFormFields } from "./components/user-form-fields";
import type { UserSummary } from "./types";
import { USER_FORM_FIELDS, userFormSchema } from "./user-form-schema";

// ---------------------------------------------------------------------------
// Actions sur un utilisateur (menu ⋮ et fiche) : confirmation + mot de passe provisoire
// ---------------------------------------------------------------------------

const STATUS_CONFIRM: Record<StatusAction, { title: string; text: string; label: string; done: string; destructive: boolean }> = {
  disable: {
    title: "Désactiver ce compte ?",
    text: "L'utilisateur sera déconnecté immédiatement de tous ses appareils (Web et mobile) et ne pourra plus se connecter. Vous pourrez le réactiver à tout moment.",
    label: "Désactiver",
    done: "Compte désactivé.",
    destructive: true,
  },
  enable: {
    title: "Réactiver ce compte ?",
    text: "L'utilisateur pourra de nouveau se connecter avec son mot de passe actuel.",
    label: "Réactiver",
    done: "Compte réactivé.",
    destructive: false,
  },
  archive: {
    title: "Archiver ce compte ?",
    text: "Le compte sera déconnecté, masqué de la liste et ne pourra plus être modifié. Son historique est conservé. Vous pourrez le réactiver si besoin.",
    label: "Archiver",
    done: "Compte archivé.",
    destructive: true,
  },
};

export function useUserActions() {
  const changeStatus = useChangeStatus();
  const resetPassword = useResetPassword();
  const [pending, setPending] = useState<{ user: Pick<UserSummary, "id" | "fullName" | "username">; action: StatusAction | "reset" } | null>(null);
  const [revealed, setRevealed] = useState<{ name: string; login: string; password: string } | null>(null);

  async function confirm() {
    if (!pending) return;
    try {
      if (pending.action === "reset") {
        const { temporaryPassword } = await resetPassword.mutateAsync(pending.user.id);
        setRevealed({ name: pending.user.fullName, login: pending.user.username, password: temporaryPassword });
      } else {
        await changeStatus.mutateAsync({ id: pending.user.id, action: pending.action });
        toast.success(STATUS_CONFIRM[pending.action].done);
      }
      setPending(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
    }
  }

  const config = pending && pending.action !== "reset" ? STATUS_CONFIRM[pending.action] : null;

  const dialogs = (
    <>
      <ConfirmDialog
        open={!!pending}
        onOpenChange={(open) => !open && setPending(null)}
        title={config?.title ?? "Réinitialiser le mot de passe ?"}
        description={
          <p>
            {config?.text ??
              "Un nouveau mot de passe provisoire sera généré. L'utilisateur sera déconnecté de tous ses appareils et devra choisir un nouveau mot de passe à sa prochaine connexion. Le compte sera aussi débloqué."}{" "}
            <strong className="text-foreground">{pending?.user.fullName}</strong>
          </p>
        }
        confirmLabel={config?.label ?? "Réinitialiser"}
        destructive={config?.destructive ?? false}
        pending={changeStatus.isPending || resetPassword.isPending}
        onConfirm={confirm}
      />
      {revealed && (
        <TemporaryPasswordDialog
          open
          title="Mot de passe réinitialisé"
          onClose={() => setRevealed(null)}
          userName={revealed.name}
          login={revealed.login}
          password={revealed.password}
        />
      )}
    </>
  );

  return { ask: (user: Pick<UserSummary, "id" | "fullName" | "username">, action: StatusAction | "reset") => setPending({ user, action }), dialogs };
}

function UserActionsMenu({ user, onAction }: { user: UserSummary; onAction: (action: StatusAction | "reset") => void }) {
  const { hasPermission, state } = useAuth();
  const isSelf = state.status === "authenticated" && state.me.user.id === user.id;
  const canUpdate = hasPermission("users.update") && user.status !== "ARCHIVED" && !isSelf;
  const canStatus = hasPermission("users.disable") && !isSelf;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions pour ${user.fullName}`}>
          <MoreVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link to={`/utilisateurs/${user.id}`}>
            <Eye />
            Voir la fiche
          </Link>
        </DropdownMenuItem>
        {canUpdate && (
          <DropdownMenuItem onSelect={() => onAction("reset")}>
            <KeyRound />
            Réinitialiser le mot de passe
          </DropdownMenuItem>
        )}
        {canStatus && (
          <>
            <DropdownMenuSeparator />
            {user.status === "ACTIVE" ? (
              <DropdownMenuItem onSelect={() => onAction("disable")}>
                <PowerOff />
                Désactiver
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => onAction("enable")}>
                <Power />
                Réactiver
              </DropdownMenuItem>
            )}
            {user.status !== "ARCHIVED" && (
              <DropdownMenuItem variant="destructive" onSelect={() => onAction("archive")}>
                <Archive />
                Archiver
              </DropdownMenuItem>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------------------
// Création
// ---------------------------------------------------------------------------

function CreateUserDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { state } = useAuth();
  const isSystemAdmin = state.status === "authenticated" && state.me.isSystemAdmin;
  const navigate = useNavigate();
  const roles = useRoles(open);
  const branches = useBranches();
  const createUser = useCreateUser();
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; name: string; login: string; password: string } | null>(null);

  const defaultBranch = branches.data?.find((b) => b.isActive)?.id ?? "";
  const emptyValues: UserFormValues = { fullName: "", username: "", email: "", phone: "", branchId: defaultBranch };
  const form = useForm<UserFormValues>({ resolver: zodResolver(userFormSchema), defaultValues: emptyValues });

  // Les agences arrivent après l'ouverture : on inscrit l'agence par défaut dans le formulaire
  // (et pas seulement dans la liste affichée), sauf si l'utilisateur en a déjà choisi une.
  useEffect(() => {
    if (defaultBranch && !form.getFieldState("branchId").isDirty && !form.getValues("branchId")) {
      form.setValue("branchId", defaultBranch);
    }
  }, [defaultBranch, form, open]);

  function close() {
    onOpenChange(false);
    form.reset(emptyValues);
    setRoleIds([]);
    setRoleError(null);
    setServerError(null);
  }

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    if (roleIds.length === 0) {
      setRoleError("Attribuez au moins un rôle.");
      return;
    }
    try {
      const res = await createUser.mutateAsync({ ...values, roleIds });
      setCreated({ id: res.user.id, name: res.user.fullName, login: res.user.username, password: res.temporaryPassword });
      close();
    } catch (err) {
      setServerError(applyApiErrors(err, form.setError, USER_FORM_FIELDS));
    }
  });

  return (
    <>
      <Dialog open={open} onOpenChange={(value) => (value ? onOpenChange(true) : close())}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-2xl overflow-y-auto">
          <DialogTitle>Nouvel utilisateur</DialogTitle>
          <DialogDescription>
            Un mot de passe provisoire sera généré ; l'utilisateur le changera à sa première connexion.
          </DialogDescription>

          <form onSubmit={onSubmit} noValidate className="space-y-6">
            {serverError && (
              <Alert variant="destructive">
                <AlertCircle />
                <span>{serverError}</span>
              </Alert>
            )}
            <UserFormFields register={form.register} errors={form.formState.errors} branches={branches.data ?? []} />

            <div className="space-y-3">
              <Label>Rôles</Label>
              {roles.isLoading ? (
                <p className="text-sm text-muted-foreground">Chargement des rôles…</p>
              ) : (
                <RoleCheckboxList
                  roles={roles.data ?? []}
                  value={roleIds}
                  onChange={(ids) => {
                    setRoleIds(ids);
                    setRoleError(null);
                  }}
                  canAssignSystem={isSystemAdmin}
                />
              )}
              {roleError && <p className="text-sm text-destructive">{roleError}</p>}
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={close}>
                Annuler
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? <Loader2 className="animate-spin" /> : <UserPlus />}
                Créer l'utilisateur
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {created && (
        <TemporaryPasswordDialog
          open
          onClose={() => {
            const id = created.id;
            setCreated(null);
            navigate(`/utilisateurs/${id}`);
          }}
          userName={created.name}
          login={created.login}
          password={created.password}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Liste
// ---------------------------------------------------------------------------

export function UsersListPage() {
  const { hasPermission } = useAuth();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [roleId, setRoleId] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const q = useDebouncedValue(search.trim());
  const users = useUsers({ q, status, roleId, includeArchived: status === "ARCHIVED", page });
  const roles = useRoles(hasPermission("roles.view"));
  const { ask, dialogs } = useUserActions();

  const resetPage = <T,>(setter: (v: T) => void) => (value: T) => {
    setter(value);
    setPage(1);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Rechercher par nom, identifiant, e-mail ou téléphone…"
            className="pl-9"
            value={search}
            onChange={(e) => resetPage(setSearch)(e.target.value)}
          />
        </div>
        <div className="flex gap-3">
          <NativeSelect className="w-full lg:w-40" value={status} onChange={(e) => resetPage(setStatus)(e.target.value)} aria-label="Statut">
            <option value="">Tous les statuts</option>
            <option value="ACTIVE">Actifs</option>
            <option value="DISABLED">Désactivés</option>
            <option value="ARCHIVED">Archivés</option>
          </NativeSelect>
          {roles.data && (
            <NativeSelect className="w-full lg:w-48" value={roleId} onChange={(e) => resetPage(setRoleId)(e.target.value)} aria-label="Rôle">
              <option value="">Tous les rôles</option>
              {roles.data.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </NativeSelect>
          )}
          {hasPermission("users.create") && (
            <Button onClick={() => setCreating(true)} className="shrink-0" aria-label="Nouvel utilisateur">
              <UserPlus />
              <span className="hidden sm:inline">Nouvel utilisateur</span>
            </Button>
          )}
        </div>
      </div>

      {users.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{users.error instanceof ApiError ? users.error.message : "Impossible de charger les utilisateurs."}</span>
        </Alert>
      ) : users.isLoading ? (
        <Card className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" /> Chargement…
        </Card>
      ) : users.data && users.data.items.length === 0 ? (
        <Card className="flex flex-col items-center py-16 text-center">
          <Users className="size-10 text-muted-foreground" />
          <p className="mt-3 font-medium">Aucun utilisateur trouvé</p>
          <p className="text-sm text-muted-foreground">Modifiez la recherche ou les filtres.</p>
        </Card>
      ) : (
        users.data && (
          <>
            {/* Grand écran : tableau */}
            <Card className="hidden overflow-hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Nom</TableHead>
                    <TableHead>Rôle(s)</TableHead>
                    <TableHead>Agence</TableHead>
                    <TableHead>Statut</TableHead>
                    <TableHead>Dernière connexion</TableHead>
                    <TableHead className="w-12" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.data.items.map((user) => (
                    <TableRow key={user.id}>
                      <TableCell>
                        <Link to={`/utilisateurs/${user.id}`} className="flex items-center gap-3 hover:underline">
                          <UserAvatar name={user.fullName} />
                          <span className="min-w-0">
                            <span className="block font-medium">{user.fullName}</span>
                            <span className="block text-xs text-muted-foreground">{user.username}</span>
                          </span>
                        </Link>
                      </TableCell>
                      <TableCell>
                        <RoleBadges roles={user.roles} />
                      </TableCell>
                      <TableCell className="text-muted-foreground">{user.branch?.name ?? "—"}</TableCell>
                      <TableCell>
                        <UserStatusBadge status={user.status} locked={user.locked} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">{formatRelative(user.lastLoginAt)}</TableCell>
                      <TableCell>
                        <UserActionsMenu user={user} onAction={(action) => ask(user, action)} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>

            {/* Téléphone : cartes */}
            <div className="space-y-3 md:hidden">
              {users.data.items.map((user) => (
                <Card key={user.id} className="flex items-start gap-3 p-4">
                  <UserAvatar name={user.fullName} />
                  <Link to={`/utilisateurs/${user.id}`} className="min-w-0 flex-1 space-y-2">
                    <div>
                      <p className="font-medium">{user.fullName}</p>
                      <p className="text-xs text-muted-foreground">
                        {user.username} · {formatRelative(user.lastLoginAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <UserStatusBadge status={user.status} locked={user.locked} />
                      <RoleBadges roles={user.roles} />
                    </div>
                  </Link>
                  <UserActionsMenu user={user} onAction={(action) => ask(user, action)} />
                </Card>
              ))}
            </div>

            <Pagination
              page={users.data.page}
              pageCount={users.data.pageCount}
              total={users.data.total}
              onPageChange={setPage}
              noun="utilisateur"
            />
          </>
        )
      )}

      <CreateUserDialog open={creating} onOpenChange={setCreating} />
      {dialogs}
    </div>
  );
}
