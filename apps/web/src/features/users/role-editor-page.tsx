import { PERMISSION_CODES, type DataScope, type PermissionCode } from "@micka/shared";
import { AlertCircle, ArrowLeft, Info, Loader2, Save, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { useCreateRole, useRole, useRoleTemplates, useSaveRole } from "./api";
import { PermissionMatrix } from "./components/permission-matrix";
import { UserStatusBadge } from "./components/user-bits";

const ALL: Map<PermissionCode, DataScope> = new Map(PERMISSION_CODES.map((c) => [c, "all"]));

/** Réinitialise l'éditeur quand on passe d'un rôle à un autre. */
export function RoleEditorRoute() {
  const { id } = useParams();
  const [params] = useSearchParams();
  return <RoleEditorPage key={`${id ?? ""}:${params.get("modele") ?? ""}`} />;
}

function RoleEditorPage() {
  const { id } = useParams();
  const isNew = !id || id === "nouveau";
  const [params] = useSearchParams();
  const templateKey = params.get("modele");
  const navigate = useNavigate();
  const { hasPermission, reloadMe } = useAuth();
  const canManage = hasPermission("roles.manage");

  const role = useRole(isNew ? undefined : id);
  const templates = useRoleTemplates();
  const createRole = useCreateRole();
  const saveRole = useSaveRole(id ?? "");

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [permissions, setPermissions] = useState<Map<PermissionCode, DataScope>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  // Remplissage initial : rôle existant, ou modèle choisi.
  useEffect(() => {
    if (loaded) return;
    if (!isNew && role.data) {
      setName(role.data.name);
      setDescription(role.data.description ?? "");
      setPermissions(new Map(role.data.permissions.map((p) => [p.code, p.scope])));
      setLoaded(true);
    } else if (isNew && (!templateKey || templates.data)) {
      const template = templates.data?.find((t) => t.key === templateKey);
      if (template) {
        setName(template.name);
        setDescription(template.description);
        setPermissions(new Map(template.permissions.map((p) => [p.code, p.scope])));
      }
      setLoaded(true);
    }
  }, [loaded, isNew, role.data, templateKey, templates.data]);

  const isSystem = role.data?.isSystem ?? false;
  const readOnly = !canManage || isSystem;
  const saving = createRole.isPending || saveRole.isPending;

  async function save() {
    setServerError(null);
    if (!name.trim()) {
      setNameError("Le nom du rôle est obligatoire.");
      return;
    }
    const body = {
      name: name.trim(),
      description: description.trim(),
      permissions: [...permissions].map(([code, scope]) => ({ code, scope })),
    };
    try {
      if (isNew) {
        const created = await createRole.mutateAsync(body);
        toast.success("Rôle créé.");
        navigate(`/utilisateurs/roles/${created.id}`, { replace: true });
      } else {
        await saveRole.mutateAsync({ ...body, isSystem });
        toast.success("Rôle enregistré. Les changements s'appliquent immédiatement à ses utilisateurs.");
      }
      await reloadMe();
    } catch (err) {
      if (err instanceof ApiError && err.code === "DUPLICATE") setNameError(err.message);
      else setServerError(err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
    }
  }

  if (!isNew && role.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <span>{role.error instanceof ApiError ? role.error.message : "Impossible de charger le rôle."}</span>
      </Alert>
    );
  }
  if (!loaded) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Chargement…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="icon" aria-label="Retour aux rôles">
            <Link to="/utilisateurs/roles">
              <ArrowLeft />
            </Link>
          </Button>
          <h2 className="text-xl font-semibold">
            {isNew ? "Nouveau rôle" : `Permissions du rôle : ${role.data?.name ?? ""}`}
          </h2>
        </div>
        {canManage && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => navigate("/utilisateurs/roles")} disabled={saving}>
              Annuler
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : <Save />}
              Enregistrer
            </Button>
          </div>
        )}
      </div>

      {serverError && (
        <Alert variant="destructive">
          <AlertCircle />
          <span>{serverError}</span>
        </Alert>
      )}
      {isSystem && (
        <Alert variant="info">
          <ShieldCheck />
          <span>
            Rôle système protégé : il a toujours <strong>toutes les permissions</strong>, y compris celles ajoutées plus tard. Seule
            sa description peut être modifiée.
          </span>
        </Alert>
      )}
      {isNew && templateKey && (
        <Alert variant="info">
          <Info />
          <span>Rôle prérempli à partir du modèle. Ajustez le nom et les permissions avant d'enregistrer.</span>
        </Alert>
      )}

      <Card className="grid gap-5 p-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="role-name">Nom du rôle</Label>
          <Input
            id="role-name"
            value={name}
            disabled={readOnly}
            aria-invalid={!!nameError}
            onChange={(e) => {
              setName(e.target.value);
              setNameError(null);
            }}
          />
          {nameError && <p className="text-sm text-destructive">{nameError}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="role-description">Description</Label>
          <Input
            id="role-description"
            value={description}
            disabled={!canManage}
            placeholder="Ex. Encaissements et gestion de sa caisse"
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
      </Card>

      <PermissionMatrix value={isSystem ? ALL : permissions} onChange={setPermissions} readOnly={readOnly} />

      {!isNew && role.data && role.data.users.length > 0 && (
        <Card className="p-5">
          <h3 className="font-semibold">Utilisateurs ayant ce rôle ({role.data.users.length})</h3>
          <ul className="mt-3 divide-y">
            {role.data.users.map((u) => (
              <li key={u.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <Link to={`/utilisateurs/${u.id}`} className="hover:underline">
                  {u.fullName} <span className="text-muted-foreground">· {u.username}</span>
                </Link>
                <UserStatusBadge status={u.status} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
