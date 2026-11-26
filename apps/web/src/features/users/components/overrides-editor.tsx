import {
  DATA_SCOPES,
  MODULES,
  PERMISSIONS,
  permissionsOfModule,
  widestScope,
  type DataScope,
  type ModuleKey,
  type PermissionCode,
} from "@micka/shared";
import { useQueries } from "@tanstack/react-query";
import { Info, Loader2, Save } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { useAuth } from "@/features/auth/auth-context";
import { api, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { keys, useSetUserOverrides } from "../api";
import { SCOPE_LABELS } from "../labels";
import type { RoleDetail, UserDetail } from "../types";

const MODULE_KEYS = Object.keys(MODULES) as ModuleKey[];
type Mode = "inherit" | "grant" | "revoke";
interface Choice {
  mode: Mode;
  scope: DataScope | null;
}

/**
 * Autorisations individuelles (section 3.5) : pour chaque permission,
 * « Selon les rôles », « Accordée » (avec périmètre) ou « Retirée ».
 */
export function OverridesEditor({ user, editable }: { user: UserDetail; editable: boolean }) {
  const { state, hasPermission, reloadMe } = useAuth();
  const me = state.status === "authenticated" ? state.me : null;
  const save = useSetUserOverrides(user.id);
  const [module, setModule] = useState<ModuleKey>("sales");

  // Permissions apportées par les rôles (pour afficher l'origine).
  const activeRoles = user.roles.filter((r) => r.isActive && !r.isSystem);
  const roleQueries = useQueries({
    queries: activeRoles.map((r) => ({
      queryKey: keys.role(r.id),
      queryFn: () => api.request<RoleDetail>(`/roles/${r.id}`),
      enabled: hasPermission("roles.view"),
    })),
  });
  const fromRoles = useMemo(() => {
    const map = new Map<PermissionCode, { scope: DataScope; roles: string[] }>();
    for (const q of roleQueries) {
      if (!q.data) continue;
      for (const p of q.data.permissions) {
        const current = map.get(p.code);
        map.set(p.code, {
          scope: current ? widestScope(current.scope, p.scope) : p.scope,
          roles: [...(current?.roles ?? []), q.data.name],
        });
      }
    }
    return map;
  }, [roleQueries]);
  const rolesLoading = roleQueries.some((q) => q.isLoading);

  const initial = useMemo(() => {
    const map = new Map<PermissionCode, Choice>();
    for (const o of user.overrides) map.set(o.code, { mode: o.granted ? "grant" : "revoke", scope: o.scope });
    return map;
  }, [user.overrides]);
  const [choices, setChoices] = useState(initial);
  const dirty = JSON.stringify([...choices].sort()) !== JSON.stringify([...initial].sort());

  function grantableScopes(code: PermissionCode): DataScope[] {
    if (!me || me.isSystemAdmin) return [...DATA_SCOPES];
    const own = me.scopes[code];
    return own ? DATA_SCOPES.filter((s) => widestScope(own, s) === own) : [];
  }

  function setChoice(code: PermissionCode, choice: Choice | null) {
    setChoices((prev) => {
      const next = new Map(prev);
      if (choice) next.set(code, choice);
      else next.delete(code);
      return next;
    });
  }

  async function submit() {
    try {
      await save.mutateAsync(
        [...choices].map(([code, c]) => ({ code, granted: c.mode === "grant", scope: c.mode === "grant" ? c.scope : null })),
      );
      toast.success("Autorisations enregistrées. Elles s'appliquent dès la prochaine action de l'utilisateur.");
      if (me?.user.id === user.id) await reloadMe();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
    }
  }

  if (user.isSystemAdmin) {
    return (
      <Alert variant="info">
        <Info />
        <span>Administrateur général : cet utilisateur a toujours toutes les permissions. Les autorisations individuelles ne s'appliquent pas.</span>
      </Alert>
    );
  }

  const effective = new Map(user.effectivePermissions.map((p) => [p.code, p.scope]));
  const overridesCount = (m: ModuleKey) => permissionsOfModule(m).filter((c) => choices.has(c)).length;

  return (
    <div className="space-y-4">
      <Alert variant="info">
        <Info />
        <span>
          Les permissions viennent d'abord des rôles. Ici, vous pouvez <strong>accorder</strong> une permission en plus à cet
          utilisateur, ou la lui <strong>retirer</strong> : un retrait l'emporte toujours sur les rôles.
        </span>
      </Alert>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <NativeSelect className="sm:w-72" value={module} onChange={(e) => setModule(e.target.value as ModuleKey)} aria-label="Module">
          {MODULE_KEYS.map((m) => (
            <option key={m} value={m}>
              {MODULES[m]}
              {overridesCount(m) > 0 ? ` (${overridesCount(m)} modifiée${overridesCount(m) > 1 ? "s" : ""})` : ""}
            </option>
          ))}
        </NativeSelect>
        {editable && (
          <Button onClick={submit} disabled={!dirty || save.isPending}>
            {save.isPending ? <Loader2 className="animate-spin" /> : <Save />}
            Enregistrer les autorisations
          </Button>
        )}
      </div>

      <Card className="divide-y">
        {permissionsOfModule(module).map((code) => {
          const def: { label: string; sensitive?: boolean } = PERMISSIONS[code];
          const role = fromRoles.get(code);
          const choice = choices.get(code);
          const mode: Mode = choice?.mode ?? "inherit";
          const scopes = grantableScopes(code);
          const result = effective.get(code);
          return (
            <div key={code} className={cn("grid gap-3 p-4 lg:grid-cols-[1fr_170px_300px_110px] lg:items-center", choice && "bg-secondary/40")}>
              <div>
                <p className="text-sm font-medium">
                  {def.label}
                  {def.sensitive && (
                    <Badge variant="warning" className="ml-2 align-middle">
                      Sensible
                    </Badge>
                  )}
                </p>
              </div>
              <div className="text-xs text-muted-foreground">
                {rolesLoading ? (
                  "Chargement…"
                ) : role ? (
                  <>
                    Via {role.roles.join(", ")} · <span className="font-medium text-foreground">{SCOPE_LABELS[role.scope]}</span>
                  </>
                ) : (
                  "Aucun rôle"
                )}
              </div>
              <div className="flex gap-2">
                <NativeSelect
                  className="flex-1"
                  value={mode}
                  disabled={!editable}
                  aria-label={`Autorisation individuelle : ${def.label}`}
                  onChange={(e) => {
                    const next = e.target.value as Mode;
                    if (next === "inherit") setChoice(code, null);
                    else setChoice(code, { mode: next, scope: next === "grant" ? (scopes.includes("all") ? "all" : (scopes.at(-1) ?? null)) : null });
                  }}
                >
                  <option value="inherit">Selon les rôles</option>
                  <option value="grant" disabled={scopes.length === 0}>
                    Accordée
                  </option>
                  <option value="revoke">Retirée</option>
                </NativeSelect>
                {mode === "grant" && (
                  <NativeSelect
                    className="w-36"
                    value={choice?.scope ?? "all"}
                    disabled={!editable}
                    aria-label={`Périmètre : ${def.label}`}
                    onChange={(e) => setChoice(code, { mode: "grant", scope: e.target.value as DataScope })}
                  >
                    {DATA_SCOPES.map((s) => (
                      <option key={s} value={s} disabled={!scopes.includes(s)}>
                        {SCOPE_LABELS[s]}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </div>
              <div className="lg:text-right">
                {result ? <Badge variant="success">{SCOPE_LABELS[result]}</Badge> : <Badge variant="muted">Refusée</Badge>}
              </div>
            </div>
          );
        })}
      </Card>
      {dirty && <p className="text-xs text-muted-foreground">La colonne de droite (résultat) sera mise à jour après l'enregistrement.</p>}
    </div>
  );
}
