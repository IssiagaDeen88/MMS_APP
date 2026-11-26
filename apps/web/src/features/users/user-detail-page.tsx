import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  History,
  IdCard,
  KeyRound,
  Loader2,
  Lock,
  Power,
  PowerOff,
  Save,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import { Pagination } from "@/components/pagination";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { applyApiErrors } from "@/lib/form-errors";
import { formatDateTime, formatRelative } from "@/lib/format";
import { useBranches, useRoles, useSetUserRoles, useUpdateUser, useUser, useUserActivity, type UserFormValues } from "./api";
import { OverridesEditor } from "./components/overrides-editor";
import { RoleBadges, RoleCheckboxList, UserAvatar, UserStatusBadge } from "./components/user-bits";
import { UserFormFields } from "./components/user-form-fields";
import { auditActionLabel } from "./labels";
import type { UserDetail } from "./types";
import { USER_FORM_FIELDS, userFormSchema } from "./user-form-schema";
import { useUserActions } from "./users-list-page";

function InfoTab({ user, editable }: { user: UserDetail; editable: boolean }) {
  const branches = useBranches();
  const update = useUpdateUser(user.id);
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<UserFormValues>({
    resolver: zodResolver(userFormSchema),
    values: {
      fullName: user.fullName,
      username: user.username,
      email: user.email ?? "",
      phone: user.phone ? user.phone.replace(/^\+224/, "") : "",
      branchId: user.branch?.id ?? "",
    },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      await update.mutateAsync(values);
      toast.success("Informations enregistrées.");
    } catch (err) {
      setServerError(applyApiErrors(err, form.setError, USER_FORM_FIELDS));
    }
  });

  return (
    <Card className="p-5 sm:p-6">
      <form onSubmit={onSubmit} noValidate className="space-y-6">
        {serverError && (
          <Alert variant="destructive">
            <AlertCircle />
            <span>{serverError}</span>
          </Alert>
        )}
        <fieldset disabled={!editable} className="contents">
          <UserFormFields register={form.register} errors={form.formState.errors} branches={branches.data ?? []} />
        </fieldset>
        {editable && (
          <div className="flex justify-end">
            <Button type="submit" disabled={!form.formState.isDirty || form.formState.isSubmitting}>
              {form.formState.isSubmitting ? <Loader2 className="animate-spin" /> : <Save />}
              Enregistrer
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}

function RolesTab({ user, editable }: { user: UserDetail; editable: boolean }) {
  const { state, hasPermission, reloadMe } = useAuth();
  const isSystemAdmin = state.status === "authenticated" && state.me.isSystemAdmin;
  const roles = useRoles(hasPermission("roles.view"));
  const setRoles = useSetUserRoles(user.id);
  const initial = user.roles.map((r) => r.id);
  const [value, setValue] = useState(initial);
  const dirty = value.length !== initial.length || value.some((id) => !initial.includes(id));

  async function save() {
    if (value.length === 0) {
      toast.error("Attribuez au moins un rôle.");
      return;
    }
    try {
      await setRoles.mutateAsync(value);
      toast.success("Rôles enregistrés. Ils s'appliquent dès la prochaine action de l'utilisateur.");
      if (state.status === "authenticated" && state.me.user.id === user.id) await reloadMe();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
    }
  }

  if (!hasPermission("roles.view")) {
    return (
      <Card className="p-5">
        <RoleBadges roles={user.roles} />
      </Card>
    );
  }

  return (
    <Card className="space-y-5 p-5 sm:p-6">
      <p className="text-sm text-muted-foreground">
        L'utilisateur cumule les permissions de tous ses rôles. Les changements s'appliquent dès sa prochaine action.
      </p>
      {roles.data ? (
        <fieldset disabled={!editable}>
          <RoleCheckboxList roles={roles.data} value={value} onChange={setValue} canAssignSystem={isSystemAdmin} />
        </fieldset>
      ) : (
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      )}
      {editable && (
        <div className="flex justify-end">
          <Button onClick={save} disabled={!dirty || setRoles.isPending}>
            {setRoles.isPending ? <Loader2 className="animate-spin" /> : <Save />}
            Enregistrer les rôles
          </Button>
        </div>
      )}
    </Card>
  );
}

function ActivityTab({ userId }: { userId: string }) {
  const [page, setPage] = useState(1);
  const activity = useUserActivity(userId, page, true);

  if (activity.isLoading) return <Loader2 className="size-5 animate-spin text-muted-foreground" />;
  if (activity.isError || !activity.data) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <span>Impossible de charger l'historique.</span>
      </Alert>
    );
  }
  if (activity.data.items.length === 0) {
    return <Card className="p-8 text-center text-sm text-muted-foreground">Aucune activité enregistrée.</Card>;
  }
  return (
    <>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Date</TableHead>
              <TableHead>Action</TableHead>
              <TableHead className="hidden sm:table-cell">Adresse IP</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {activity.data.items.map((entry) => (
              <TableRow key={entry.id}>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(entry.createdAt)}</TableCell>
                <TableCell className="font-medium">{auditActionLabel(entry.action)}</TableCell>
                <TableCell className="hidden text-muted-foreground sm:table-cell">{entry.ipAddress ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <Pagination
        page={activity.data.page}
        pageCount={activity.data.pageCount}
        total={activity.data.total}
        onPageChange={setPage}
        noun="action"
      />
    </>
  );
}

export function UserDetailPage() {
  const { id = "" } = useParams();
  const { state, hasPermission } = useAuth();
  const me = state.status === "authenticated" ? state.me : null;
  const user = useUser(id);
  const { ask, dialogs } = useUserActions();

  if (user.isLoading) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Chargement…
      </div>
    );
  }
  if (user.isError || !user.data) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <span>{user.error instanceof ApiError ? user.error.message : "Impossible de charger l'utilisateur."}</span>
      </Alert>
    );
  }

  const u = user.data;
  const isSelf = me?.user.id === u.id;
  // Le compte d'un administrateur n'est modifiable que par un administrateur (règle de l'API).
  const canTouch = !(u.isSystemAdmin && !me?.isSystemAdmin);
  const notArchived = u.status !== "ARCHIVED";
  const canUpdate = hasPermission("users.update") && notArchived && canTouch;
  const canStatus = hasPermission("users.disable") && !isSelf && canTouch;

  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/utilisateurs">
          <ArrowLeft />
          Tous les utilisateurs
        </Link>
      </Button>

      <Card className="flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-4">
          <UserAvatar name={u.fullName} className="size-14 text-lg" />
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold">{u.fullName}</h2>
              <UserStatusBadge status={u.status} locked={u.locked} />
              {isSelf && <span className="text-xs text-muted-foreground">(votre compte)</span>}
            </div>
            <p className="text-sm text-muted-foreground">
              {u.username}
              {u.email && u.email !== u.username && ` · ${u.email}`}
              {u.phone && ` · ${u.phone}`}
            </p>
            <RoleBadges roles={u.roles} />
            <p className="text-xs text-muted-foreground">
              Dernière connexion : {formatRelative(u.lastLoginAt)} · {u.activeSessions} session{u.activeSessions > 1 ? "s" : ""} ouverte
              {u.activeSessions > 1 ? "s" : ""}
              {u.createdBy && ` · créé par ${u.createdBy.fullName}`} le {formatDateTime(u.createdAt)}
            </p>
            {u.mustChangePassword && (
              <p className="flex items-center gap-1.5 text-xs text-amber-700">
                <KeyRound className="size-3.5" /> Mot de passe provisoire : à changer à la prochaine connexion
              </p>
            )}
            {u.locked && (
              <p className="flex items-center gap-1.5 text-xs text-amber-700">
                <Lock className="size-3.5" /> Bloqué jusqu'à {formatDateTime(u.lockedUntil)} (trop de tentatives). Une réinitialisation le
                débloque.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {canUpdate && !isSelf && (
            <Button variant="outline" onClick={() => ask(u, "reset")}>
              <KeyRound />
              Réinitialiser le mot de passe
            </Button>
          )}
          {canStatus &&
            (u.status === "ACTIVE" ? (
              <Button variant="outline" onClick={() => ask(u, "disable")}>
                <PowerOff />
                Désactiver
              </Button>
            ) : (
              <Button variant="outline" onClick={() => ask(u, "enable")}>
                <Power />
                Réactiver
              </Button>
            ))}
          {canStatus && notArchived && (
            <Button variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => ask(u, "archive")}>
              <Archive />
              Archiver
            </Button>
          )}
        </div>
      </Card>

      {!canTouch && (
        <Alert variant="info">
          <ShieldCheck />
          <span>Ce compte est celui d'un Administrateur général : seul un autre administrateur peut le modifier.</span>
        </Alert>
      )}
      {u.status === "ARCHIVED" && (
        <Alert variant="warning">
          <Archive />
          <span>Ce compte est archivé : réactivez-le pour pouvoir le modifier.</span>
        </Alert>
      )}

      <Tabs defaultValue="infos">
        <TabsList>
          <TabsTrigger value="infos">
            <IdCard />
            Informations
          </TabsTrigger>
          <TabsTrigger value="roles">
            <ShieldCheck />
            Rôles
          </TabsTrigger>
          <TabsTrigger value="permissions">
            <SlidersHorizontal />
            Permissions
          </TabsTrigger>
          {hasPermission("audit.view") && (
            <TabsTrigger value="activity">
              <History />
              Activité
            </TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="infos">
          <InfoTab user={u} editable={canUpdate} />
        </TabsContent>
        <TabsContent value="roles">
          <RolesTab key={u.roles.map((r) => r.id).join()} user={u} editable={canUpdate} />
        </TabsContent>
        <TabsContent value="permissions">
          <OverridesEditor
            key={JSON.stringify(u.overrides)}
            user={u}
            editable={hasPermission("roles.manage") && notArchived && canTouch}
          />
        </TabsContent>
        {hasPermission("audit.view") && (
          <TabsContent value="activity">
            <ActivityTab userId={u.id} />
          </TabsContent>
        )}
      </Tabs>

      {dialogs}
    </div>
  );
}
