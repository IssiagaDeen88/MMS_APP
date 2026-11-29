import { formatGnf } from "@micka/shared";
import { useMemo, useState } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { Dashboard } from "./api";

/**
 * Évolution du chiffre d'affaires et des dépenses : colonnes groupées sur un seul axe (même unité,
 * le GNF). Couleurs validées (daltonisme, contraste) ; infobulle au survol de chaque période ;
 * vue en tableau pour une lecture exacte.
 */

const SERIES = [
  { key: "revenue", label: "Chiffre d'affaires", color: "#257de0" },
  { key: "expenses", label: "Dépenses", color: "#f47230" },
] as const;

const H = 220;
const PAD = { top: 12, right: 8, bottom: 26, left: 52 };

/** 1 250 000 → « 1,3 M » ; 45 000 → « 45 k ». */
function compact(v: number) {
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${(v / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M`;
  if (a >= 1_000) return `${Math.round(v / 1_000).toLocaleString("fr-FR")} k`;
  return String(v);
}

/** Pas d'axe « rond » (1, 2 ou 5 × 10ⁿ) donnant 4 lignes environ. */
function niceMax(max: number) {
  if (max <= 0) return { top: 1, step: 1 };
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  return { top: Math.ceil(max / step) * step, step };
}

export function EvolutionChart({ chart }: { chart: Dashboard["chart"] }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const [hover, setHover] = useState<number | null>(null);
  const series = SERIES.filter((s) => chart[s.key]);
  const points = chart.points;
  const label = (date: string, long = false) => {
    const d = new Date(`${date}T00:00:00Z`);
    return chart.unit === "month"
      ? d.toLocaleDateString("fr-FR", { month: long ? "long" : "short", year: long ? "numeric" : undefined, timeZone: "UTC" })
      : d.toLocaleDateString("fr-FR", { day: "numeric", month: long ? "long" : "short", weekday: long ? "long" : undefined, timeZone: "UTC" });
  };

  const { top, step } = useMemo(() => niceMax(Math.max(0, ...points.flatMap((p) => series.map((s) => p[s.key])))), [points, series]);
  const W = 720;
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const band = innerW / Math.max(1, points.length);
  const gap = 2;
  const barW = Math.max(2, Math.min(24, (band * 0.7 - gap * (series.length - 1)) / Math.max(1, series.length)));
  const y = (v: number) => PAD.top + innerH - (Math.max(0, v) / top) * innerH;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  // Étiquettes d'abscisse : au plus une dizaine pour rester lisibles.
  const every = chart.unit === "month" ? 1 : Math.ceil(points.length / 10);

  if (series.length === 0) return null;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        {series.length > 1 ? (
          <ul className="flex flex-wrap gap-4 text-sm text-muted-foreground" aria-label="Légende">
            {series.map((s) => (
              <li key={s.key} className="flex items-center gap-2">
                <span className="size-3 rounded-sm" style={{ background: s.color }} aria-hidden />
                {s.label}
              </li>
            ))}
          </ul>
        ) : (
          <span />
        )}
        <div className="flex rounded-md border p-0.5 text-xs" role="group" aria-label="Affichage">
          {(["chart", "table"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={cn("rounded px-2.5 py-1", view === v ? "bg-secondary font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}
              aria-pressed={view === v}
            >
              {v === "chart" ? "Graphique" : "Tableau"}
            </button>
          ))}
        </div>
      </div>

      {view === "table" ? (
        <div className="max-h-72 overflow-y-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{chart.unit === "month" ? "Mois" : "Jour"}</TableHead>
                {series.map((s) => (
                  <TableHead key={s.key} className="text-right">
                    {s.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...points].reverse().map((p) => (
                <TableRow key={p.date}>
                  <TableCell className="capitalize">{label(p.date, true)}</TableCell>
                  {series.map((s) => (
                    <TableCell key={s.key} className="text-right whitespace-nowrap">
                      {formatGnf(p[s.key])}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Évolution ${series.map((s) => s.label.toLowerCase()).join(" et ")}`} onMouseLeave={() => setHover(null)}>
            {/* Grille et axe des montants (discrets). */}
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="currentColor" className={t === 0 ? "text-border" : "text-border/60"} strokeDasharray={t === 0 ? undefined : "3 3"} />
                <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px]">
                  {compact(t)}
                </text>
              </g>
            ))}
            {points.map((p, i) => {
              const x0 = PAD.left + i * band;
              const groupW = barW * series.length + gap * (series.length - 1);
              const start = x0 + (band - groupW) / 2;
              return (
                <g key={p.date}>
                  {hover === i && <rect x={x0} y={PAD.top} width={band} height={innerH} className="fill-muted/60" />}
                  {series.map((s, k) => {
                    const v = p[s.key];
                    if (v <= 0) return null;
                    const h = Math.max(1, y(0) - y(v));
                    const r = Math.min(4, barW / 2, h);
                    const x = start + k * (barW + gap);
                    const yTop = y(0) - h;
                    // Coins arrondis en haut seulement, base carrée sur la ligne de zéro.
                    const d = `M${x},${y(0)} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + barW - r} Q${x + barW},${yTop} ${x + barW},${yTop + r} V${y(0)} Z`;
                    return <path key={s.key} d={d} fill={s.color} />;
                  })}
                  {i % every === 0 && (
                    <text x={x0 + band / 2} y={H - 8} textAnchor="middle" className="fill-muted-foreground text-[11px]">
                      {label(p.date)}
                    </text>
                  )}
                  {/* Zone de survol : toute la colonne de la période. */}
                  <rect x={x0} y={PAD.top} width={band} height={innerH} fill="transparent" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0} aria-label={`${label(p.date, true)} : ${series.map((s) => `${s.label} ${formatGnf(p[s.key])}`).join(", ")}`} />
                </g>
              );
            })}
          </svg>
          {hover !== null && points[hover] && (
            <div
              className="pointer-events-none absolute top-2 z-10 min-w-44 rounded-md border bg-card px-3 py-2 text-xs shadow-md"
              style={{ left: `${((PAD.left + (hover + 0.5) * band) / W) * 100}%`, transform: hover > points.length / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)" }}
            >
              <p className="mb-1 font-medium capitalize">{label(points[hover].date, true)}</p>
              {series.map((s) => (
                <p key={s.key} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <span className="size-2 rounded-sm" style={{ background: s.color }} aria-hidden />
                    {s.label}
                  </span>
                  <span className="font-medium">{formatGnf(points[hover]![s.key])}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
