import { REPORT_MAX_DAYS } from "@micka/shared";
import { HttpError } from "../../lib/http-error.js";

/** Période d'un rapport : par défaut les 30 derniers jours. Fuseau Africa/Conakry = UTC. */

export const DAY = 86_400_000;
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const frDay = (day: string | Date) => (typeof day === "string" ? new Date(`${day}T00:00:00Z`) : day).toLocaleDateString("fr-FR", { timeZone: "UTC" });

export interface ReportPeriod {
  from: string;
  to: string;
  /** Début inclus, fin exclue (lendemain de `to` à minuit). */
  gte: Date;
  lt: Date;
  label: string;
}

export function reportPeriod(from?: string, to?: string): ReportPeriod {
  const end = to ?? (from && from > isoDay(new Date()) ? from : isoDay(new Date()));
  const start = from ?? isoDay(new Date(new Date(`${end}T00:00:00Z`).getTime() - 29 * DAY));
  const gte = new Date(`${start}T00:00:00Z`);
  const lt = new Date(new Date(`${end}T00:00:00Z`).getTime() + DAY);
  if ((lt.getTime() - gte.getTime()) / DAY > REPORT_MAX_DAYS) {
    throw new HttpError(400, "PERIOD_TOO_LONG", `La période ne peut pas dépasser ${REPORT_MAX_DAYS} jours.`, [{ champ: "from", message: `${REPORT_MAX_DAYS} jours au maximum.` }]);
  }
  return { from: start, to: end, gte, lt, label: start === end ? `le ${frDay(start)}` : `du ${frDay(start)} au ${frDay(end)}` };
}
