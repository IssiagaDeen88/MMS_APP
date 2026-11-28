import { formatGnf, type ServiceOrderStatus } from "@micka/shared";
import { Loader2, Search, X } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { usePartners } from "@/features/partners/api";
import { formatPhone } from "@/features/partners/config";
import { ApiError } from "@/lib/api-client";
import { useDebouncedValue } from "@/lib/use-debounced-value";

export const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);
export const today = () => new Date().toISOString().slice(0, 10);
export const dateOnly = (v: string | null | undefined) => (v ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "short" }).format(new Date(v)) : "—");

/** Ouvre le bon de prestation (à remettre au client au dépôt), prêt à imprimer. */
export function printServiceOrder(id: string, format: "ticket" | "a4" = "ticket") {
  window.open(`/impression-prestation/${id}?format=${format}`, "_blank", "noopener");
}

const STATUS_VARIANTS: Record<ServiceOrderStatus, "outline" | "default" | "warning" | "success" | "muted"> = {
  PENDING: "outline",
  IN_PROGRESS: "default",
  DONE: "warning",
  DELIVERED: "success",
  CANCELLED: "muted",
};

export function ServiceStatusBadge({ status, label, late }: { status: ServiceOrderStatus; label: string; late?: boolean }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      <Badge variant={STATUS_VARIANTS[status]}>{label}</Badge>
      {late && <Badge variant="destructive">En retard</Badge>}
    </span>
  );
}

/** Libellés des boutons de changement de statut. */
export const STATUS_ACTIONS: Record<ServiceOrderStatus, string> = {
  PENDING: "Remettre en attente",
  IN_PROGRESS: "Démarrer",
  DONE: "Marquer terminé",
  DELIVERED: "Livrer au client",
  CANCELLED: "Annuler",
};

/** Choix d'un client (fiches non archivées), ou aucun (client de passage). */
export function CustomerPicker({ id, value, onChange }: { id: string; value: { id: string; name: string } | null; onChange: (c: { id: string; name: string; balance: number; creditLimit?: number } | null) => void }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const q = useDebouncedValue(text.trim(), 250);
  const results = usePartners("customer", { q, page: 1 });
  if (value) {
    return (
      <div className="flex h-10 items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 text-sm">
        <span className="truncate font-medium">{value.name}</span>
        <button type="button" className="text-muted-foreground hover:text-foreground" aria-label="Retirer le client" onClick={() => onChange(null)}>
          <X className="size-4" />
        </button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        id={id}
        className="pl-9"
        autoComplete="off"
        placeholder="Nom ou téléphone du client (facultatif)…"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && (
        <div className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-md border bg-popover p-1 shadow-lg">
          {results.isError ? (
            <p className="p-3 text-sm text-muted-foreground">{errorText(results.error, "Recherche impossible.")}</p>
          ) : !results.data ? (
            <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Recherche…
            </p>
          ) : results.data.items.filter((c) => !c.archivedAt).length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">Aucun client trouvé.</p>
          ) : (
            results.data.items
              .filter((c) => !c.archivedAt)
              .map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="flex w-full items-center justify-between gap-3 rounded px-3 py-2 text-left text-sm hover:bg-accent"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange({ id: c.id, name: c.name, balance: c.balance, creditLimit: c.creditLimit });
                    setText("");
                    setOpen(false);
                  }}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{c.name}</span>
                    <span className="block text-xs text-muted-foreground">{formatPhone(c.phone)}</span>
                  </span>
                  {c.balance > 0 && <span className="text-xs whitespace-nowrap text-muted-foreground">doit {formatGnf(c.balance)}</span>}
                </button>
              ))
          )}
        </div>
      )}
    </div>
  );
}
