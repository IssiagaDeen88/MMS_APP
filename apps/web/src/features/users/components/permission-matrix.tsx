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
import { AlertTriangle, Lock } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect } from "@/components/ui/native-select";
import { useAuth } from "@/features/auth/auth-context";
import { cn } from "@/lib/utils";
import { SCOPE_HINTS, SCOPE_LABELS } from "../labels";

const MODULE_KEYS = Object.keys(MODULES) as ModuleKey[];

export type PermissionValue = ReadonlyMap<PermissionCode, DataScope>;

/**
 * Grille des permissions par module (maquette « Configuration des permissions »).
 * Un utilisateur qui n'est pas Administrateur général ne peut cocher que les permissions
 * qu'il possède, avec un périmètre au plus égal au sien (même règle que l'API).
 */
export function PermissionMatrix({
  value,
  onChange,
  readOnly = false,
}: {
  value: PermissionValue;
  onChange: (next: Map<PermissionCode, DataScope>) => void;
  readOnly?: boolean;
}) {
  const { state } = useAuth();
  const me = state.status === "authenticated" ? state.me : null;
  const [module, setModule] = useState<ModuleKey>("dashboard");
  const codes = permissionsOfModule(module);

  /** Périmètres que l'utilisateur connecté peut accorder pour cette permission. */
  function grantableScopes(code: PermissionCode): DataScope[] {
    if (!me || me.isSystemAdmin) return [...DATA_SCOPES];
    const own = me.scopes[code];
    return own ? DATA_SCOPES.filter((s) => widestScope(own, s) === own) : [];
  }

  function update(mutator: (draft: Map<PermissionCode, DataScope>) => void) {
    const draft = new Map(value);
    mutator(draft);
    onChange(draft);
  }

  const toggle = (code: PermissionCode, checked: boolean) =>
    update((draft) => {
      if (checked) draft.set(code, grantableScopes(code).includes("all") ? "all" : (grantableScopes(code).at(-1) ?? "own"));
      else draft.delete(code);
    });

  const grantableInModule = codes.filter((c) => grantableScopes(c).length > 0);
  const allChecked = grantableInModule.length > 0 && grantableInModule.every((c) => value.has(c));

  const countIn = (m: ModuleKey) => permissionsOfModule(m).filter((c) => value.has(c)).length;

  return (
    <div className="grid overflow-hidden rounded-xl border bg-card md:grid-cols-[230px_1fr]">
      {/* Modules : liste à gauche (grand écran), liste déroulante (téléphone) */}
      <div className="border-b p-3 md:hidden">
        <NativeSelect value={module} onChange={(e) => setModule(e.target.value as ModuleKey)} aria-label="Module">
          {MODULE_KEYS.map((m) => (
            <option key={m} value={m}>
              {MODULES[m]} ({countIn(m)}/{permissionsOfModule(m).length})
            </option>
          ))}
        </NativeSelect>
      </div>
      <nav aria-label="Modules" className="hidden border-r bg-muted/30 p-2 md:block">
        <p className="px-3 pt-2 pb-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Modules</p>
        {MODULE_KEYS.map((m) => {
          const count = countIn(m);
          return (
            <button
              key={m}
              type="button"
              onClick={() => setModule(m)}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors",
                m === module ? "bg-secondary font-semibold text-secondary-foreground" : "hover:bg-muted",
              )}
            >
              <span className="truncate">{MODULES[m]}</span>
              {count > 0 && (
                <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">
                  {count}/{permissionsOfModule(m).length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="min-w-0 p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="font-semibold">{MODULES[module]}</h3>
          {!readOnly && grantableInModule.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                update((draft) => {
                  for (const c of grantableInModule) {
                    if (allChecked) draft.delete(c);
                    else if (!draft.has(c)) draft.set(c, grantableScopes(c).includes("all") ? "all" : (grantableScopes(c).at(-1) ?? "own"));
                  }
                })
              }
            >
              {allChecked ? "Tout décocher" : "Tout cocher"}
            </Button>
          )}
        </div>

        <ul className="divide-y">
          {codes.map((code) => {
            const def: { label: string; sensitive?: boolean } = PERMISSIONS[code];
            const checked = value.has(code);
            const scopes = grantableScopes(code);
            const locked = !readOnly && scopes.length === 0;
            const current = value.get(code);
            return (
              <li key={code} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <label className={cn("flex items-start gap-3", locked ? "cursor-not-allowed opacity-60" : "cursor-pointer")}>
                  <Checkbox
                    checked={checked}
                    disabled={readOnly || (locked && !checked)}
                    onCheckedChange={(state) => toggle(code, state === true)}
                    className="mt-0.5"
                  />
                  <span className="text-sm">
                    {def.label}
                    {def.sensitive && (
                      <Badge variant="warning" className="ml-2 align-middle">
                        <AlertTriangle />
                        Sensible
                      </Badge>
                    )}
                    {locked && (
                      <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                        <Lock className="size-3" />
                        Vous ne possédez pas cette permission
                      </span>
                    )}
                  </span>
                </label>
                {checked && current && (
                  <NativeSelect
                    className="w-full sm:w-40"
                    value={current}
                    disabled={readOnly}
                    title={SCOPE_HINTS[current]}
                    aria-label={`Périmètre : ${def.label}`}
                    onChange={(e) => update((draft) => draft.set(code, e.target.value as DataScope))}
                  >
                    {DATA_SCOPES.map((s) => (
                      <option key={s} value={s} disabled={!readOnly && !scopes.includes(s) && s !== current}>
                        {SCOPE_LABELS[s]}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
