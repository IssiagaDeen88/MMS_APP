import { formatGnf } from "@micka/shared";
import { AlertCircle, ArrowLeft, Ban, CheckCircle2, CloudCheck, Loader2, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { InventoryStatusBadge } from "./inventories-page";
import { useInventory, useInventoryMutations, type InventoryLine } from "./stock-api";

const toNumber = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));
const fmt = (q: number, unit: string | null) => `${q.toLocaleString("fr-FR", { maximumFractionDigits: 3 })}${unit ? ` ${unit}` : ""}`;

/**
 * Comptage d'un inventaire, pensé pour la saisie rapide (y compris sur téléphone) :
 * Entrée → produit suivant ; chaque quantité est enregistrée automatiquement.
 */
export function InventoryPage() {
  const { id = "" } = useParams();
  const { hasPermission } = useAuth();
  const inventory = useInventory(id);
  const { count, validate, cancel } = useInventoryMutations();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "todo" | "diff">("all");
  const [confirm, setConfirm] = useState<"validate" | "cancel" | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  // Enregistrements en file : la réponse affichée est toujours celle de la dernière saisie.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const saving = count.isPending;

  const data = inventory.data;
  const editable = data?.status === "DRAFT" && hasPermission("stock.inventory");

  // Les saisies en cours priment sur les valeurs reçues du serveur.
  useEffect(() => {
    if (!data) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const l of data.lines) if (next[l.productId] === undefined) next[l.productId] = l.countedQty === null ? "" : String(l.countedQty).replace(".", ",");
      return next;
    });
  }, [data]);

  const lines = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.lines.filter((l) => {
      if (q && !l.name.toLowerCase().includes(q) && !l.reference.toLowerCase().includes(q) && l.barcode !== search.trim()) return false;
      if (filter === "todo") return l.countedQty === null;
      if (filter === "diff") return l.difference !== null && l.difference !== 0;
      return true;
    });
  }, [data, search, filter]);

  async function save(line: InventoryLine) {
    const raw = (drafts[line.productId] ?? "").trim();
    const value = raw === "" ? null : toNumber(raw);
    if (value !== null && (Number.isNaN(value) || value < 0)) return setErrors((e) => ({ ...e, [line.productId]: "Quantité invalide" }));
    if (value !== null && !line.allowsDecimal && !Number.isInteger(value)) return setErrors((e) => ({ ...e, [line.productId]: "Nombre entier" }));
    setErrors((e) => ({ ...e, [line.productId]: "" }));
    if (value === line.countedQty) return;
    queue.current = queue.current.then(async () => {
      try {
        await count.mutateAsync({ id, lines: [{ productId: line.productId, countedQty: value }] });
      } catch (err) {
        setErrors((e) => ({ ...e, [line.productId]: err instanceof ApiError ? err.message : "Non enregistré" }));
      }
    });
    await queue.current;
  }

  function focusNext(productId: string) {
    const index = lines.findIndex((l) => l.productId === productId);
    const next = lines[index + 1];
    if (next) inputs.current.get(next.productId)?.focus();
  }

  if (inventory.isError) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <span>{inventory.error instanceof ApiError ? inventory.error.message : "Impossible de charger l'inventaire."}</span>
      </Alert>
    );
  }
  if (!data) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" /> Chargement…
      </div>
    );
  }
  const s = data.summary;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon" aria-label="Retour aux inventaires">
            <Link to="/produits/inventaires">
              <ArrowLeft />
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold">Inventaire du {formatDateTime(data.createdAt)}</h2>
              <InventoryStatusBadge status={data.status} />
            </div>
            <p className="text-sm text-muted-foreground">
              Ouvert par {data.createdBy}
              {data.validatedBy && ` · validé par ${data.validatedBy} le ${formatDateTime(data.validatedAt)}`}
              {data.note && ` · ${data.note}`}
            </p>
          </div>
        </div>
        {data.status === "DRAFT" && (
          <div className="flex gap-2">
            {hasPermission("stock.inventory") && (
              <Button variant="ghost" onClick={() => setConfirm("cancel")}>
                <Ban />
                Annuler
              </Button>
            )}
            {hasPermission("stock.validate") && (
              <Button onClick={() => setConfirm("validate")} disabled={s.counted === 0 || saving}>
                <CheckCircle2 />
                Valider
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Comptés</p>
          <p className="text-xl font-bold">
            {s.counted} / {s.lines}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${s.lines ? (s.counted / s.lines) * 100 : 0}%` }} />
          </div>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Produits avec écart</p>
          <p className="text-xl font-bold">{s.withDifference}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Valeur manquante</p>
          <p className={cn("text-xl font-bold", s.missingValue < 0 && "text-destructive")}>{formatGnf(s.missingValue)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Valeur en excédent</p>
          <p className={cn("text-xl font-bold", s.surplusValue > 0 && "text-success")}>{formatGnf(s.surplusValue)}</p>
        </Card>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" className="pl-9" placeholder="Produit, référence ou code-barres…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <NativeSelect className="sm:w-52" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Filtre">
          <option value="all">Tous les produits</option>
          <option value="todo">Pas encore comptés</option>
          <option value="diff">Avec écart</option>
        </NativeSelect>
        {editable && (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <CloudCheck className="size-3.5 text-success" />}
            {saving ? "Enregistrement…" : "Enregistré automatiquement"}
          </span>
        )}
      </div>

      <Card className="divide-y">
        {lines.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">Aucun produit pour ce filtre.</p>}
        {lines.map((l) => (
          <div key={l.productId} className={cn("grid items-center gap-3 p-3 sm:grid-cols-[1fr_110px_150px_150px] sm:px-4", l.difference && "bg-warning/5")}>
            <div className="min-w-0">
              <p className="truncate font-medium">{l.name}</p>
              <p className="text-xs text-muted-foreground">
                {l.reference}
                {l.category && ` · ${l.category}`}
              </p>
            </div>
            <div className="text-sm sm:text-right">
              <span className="text-muted-foreground sm:hidden">Attendu : </span>
              {fmt(l.expectedQty, l.unit)}
            </div>
            <div>
              <Input
                ref={(el) => {
                  if (el) inputs.current.set(l.productId, el);
                  else inputs.current.delete(l.productId);
                }}
                inputMode="decimal"
                aria-label={`Quantité comptée : ${l.name}`}
                placeholder="Compté"
                disabled={!editable}
                className={cn("h-11 text-right text-base", errors[l.productId] && "border-destructive")}
                value={drafts[l.productId] ?? ""}
                onChange={(e) => setDrafts((d) => ({ ...d, [l.productId]: e.target.value }))}
                onBlur={() => save(l)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void save(l);
                    focusNext(l.productId);
                  }
                }}
              />
              {errors[l.productId] && <p className="mt-1 text-xs text-destructive">{errors[l.productId]}</p>}
            </div>
            <div className="text-sm sm:text-right">
              {l.difference === null ? (
                <span className="text-muted-foreground">—</span>
              ) : l.difference === 0 ? (
                <span className="text-success">Aucun écart</span>
              ) : (
                <span className={l.difference < 0 ? "text-destructive" : "text-success"}>
                  {l.difference > 0 ? "+" : ""}
                  {fmt(l.difference, l.unit)}
                  {l.differenceValue ? <span className="block text-xs">{formatGnf(l.differenceValue)}</span> : null}
                </span>
              )}
            </div>
          </div>
        ))}
      </Card>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm === "validate" ? "Valider l'inventaire ?" : "Annuler l'inventaire ?"}
        description={
          confirm === "validate" ? (
            <p>
              {s.withDifference} écart{s.withDifference > 1 ? "s" : ""} {s.withDifference > 1 ? "seront appliqués" : "sera appliqué"} au stock sous forme d'ajustements tracés
              (manquant : {formatGnf(s.missingValue)}, excédent : {formatGnf(s.surplusValue)}). Les {s.lines - s.counted} produit(s) non compté(s) ne seront pas modifiés.
              Cette opération est définitive.
            </p>
          ) : (
            <p>Les quantités saisies seront abandonnées. Le stock ne sera pas modifié.</p>
          )
        }
        confirmLabel={confirm === "validate" ? "Valider et ajuster le stock" : "Annuler l'inventaire"}
        destructive={confirm === "cancel"}
        pending={validate.isPending || cancel.isPending}
        onConfirm={async () => {
          try {
            if (confirm === "validate") {
              await validate.mutateAsync(id);
              toast.success("Inventaire validé : le stock a été ajusté.");
            } else {
              await cancel.mutateAsync(id);
              toast.success("Inventaire annulé.");
            }
            setConfirm(null);
          } catch (err) {
            toast.error(err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
          }
        }}
      />
    </div>
  );
}
