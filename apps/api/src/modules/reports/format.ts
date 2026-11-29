import { formatGnf, type ReportCell, type ReportValueType } from "@micka/shared";

/** Mise en forme française des valeurs d'un rapport (PDF, largeurs Excel). Heure de Conakry (= UTC). */

const TZ = "Africa/Conakry";
const NBSP = " ";

export function formatReportDateTime(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return `${d.toLocaleDateString("fr-FR", { timeZone: TZ })} à ${d.toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}`;
}

export function formatReportDate(value: string): string {
  const d = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString("fr-FR", { timeZone: TZ });
}

const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);

export function formatQuantity(n: number): string {
  const [int, dec] = Math.abs(n).toFixed(3).replace(/\.?0+$/, "").split(".");
  return `${n < 0 ? "-" : ""}${group(int!)}${dec ? `,${dec}` : ""}`;
}

export function formatReportValue(type: ReportValueType, value: ReportCell): string {
  if (value === null || value === "") return "";
  switch (type) {
    case "money":
      return formatGnf(Math.round(Number(value)), { withCurrency: false });
    case "quantity":
      return formatQuantity(Number(value));
    case "count":
      return group(String(Math.round(Number(value))));
    case "date":
      return formatReportDate(String(value));
    case "datetime": {
      const d = new Date(String(value));
      return Number.isNaN(d.getTime())
        ? String(value)
        : `${d.toLocaleDateString("fr-FR", { timeZone: TZ })} ${d.toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}`;
    }
    default:
      return String(value);
  }
}
