import { formatGnf, type ExpenseStatus } from "@micka/shared";
import { AlertCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useSearchParams } from "react-router";
import { cn } from "@/lib/utils";
import type { FinanceMethod } from "./api";

export { dateOnly, Empty, errorText, LoadError, Loading, ReasonDialog, Summary, today } from "@/features/purchases/purchase-bits";

/** Filtres dans l'adresse de la page (partageables, conservés au retour) ; tout changement revient à la page 1. */
export function useFilters() {
  const [params, setParams] = useSearchParams();
  const setMany = (values: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!("page" in values)) next.delete("page");
    setParams(next, { replace: true });
  };
  return { get: (key: string) => params.get(key) ?? "", set: (key: string, value: string) => setMany({ [key]: value }), setMany, page: Number(params.get("page") ?? 1) };
}
export type Filters = ReturnType<typeof useFilters>;

/** « + 120 000 GNF » / « − 50 000 GNF ». */
export const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""} ${formatGnf(Math.abs(n))}`.trim();

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Périodes proposées en un clic (dates locales). */
export function periodPresets() {
  const now = new Date();
  const day = (offset: number) => iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  return [
    { key: "jour", label: "Aujourd'hui", from: day(0), to: day(0) },
    { key: "7j", label: "7 jours", from: day(-6), to: day(0) },
    { key: "mois", label: "Ce mois", from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: day(0) },
    { key: "mois-1", label: "Mois dernier", from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: iso(new Date(now.getFullYear(), now.getMonth(), 0)) },
    { key: "tout", label: "Tout", from: "", to: "" },
  ];
}

/** Période (dans l'adresse de la page : ?du=…&au=…) avec raccourcis. */
export function PeriodBar({ filters, children }: { filters: Filters; children?: ReactNode }) {
  const from = filters.get("du");
  const to = filters.get("au");
  const apply = (f: string, t: string) => filters.setMany({ du: f, au: t });
  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Période">
        {periodPresets().map((p) => {
          const active = p.from === from && p.to === to;
          return (
            <Button key={p.key} type="button" size="sm" variant={active ? "default" : "outline"} onClick={() => apply(p.from, p.to)}>
              {p.label}
            </Button>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap">
        <Input type="date" aria-label="Du" value={from} onChange={(e) => filters.set("du", e.target.value)} className="sm:w-40" />
        <Input type="date" aria-label="Au" value={to} onChange={(e) => filters.set("au", e.target.value)} className="sm:w-40" />
        {children}
      </div>
    </div>
  );
}

export function MethodSelect({
  id,
  methods,
  value,
  onChange,
  placeholder,
  exclude,
}: {
  id?: string;
  methods: FinanceMethod[];
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  exclude?: string;
}) {
  return (
    <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {methods
        .filter((m) => m.id !== exclude)
        .map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
    </NativeSelect>
  );
}

export function FormError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertCircle />
      <span>{error}</span>
    </Alert>
  );
}

export function ExpenseStatusBadge({ status, label }: { status: ExpenseStatus; label: string }) {
  const variant = { PENDING_APPROVAL: "warning", APPROVED: "success", REJECTED: "destructive", CANCELLED: "muted" } as const;
  return <Badge variant={variant[status]}>{label}</Badge>;
}

export function Amount({ value, className }: { value: number; className?: string }) {
  return <span className={cn("whitespace-nowrap", value < 0 ? "text-destructive" : value > 0 ? "text-success" : "text-muted-foreground", className)}>{signed(value)}</span>;
}
