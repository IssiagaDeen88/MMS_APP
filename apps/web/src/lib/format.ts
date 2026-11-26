const dateTimeFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" });
const relativeFormat = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  return dateTimeFormat.format(new Date(value));
}

/** « il y a 5 minutes », « hier »… (au-delà de 30 jours : date complète). */
export function formatRelative(value: string | Date | null | undefined): string {
  if (!value) return "Jamais";
  const diffSeconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSeconds);
  if (abs < 60) return "à l'instant";
  if (abs < 3_600) return relativeFormat.format(Math.round(diffSeconds / 60), "minute");
  if (abs < 86_400) return relativeFormat.format(Math.round(diffSeconds / 3_600), "hour");
  if (abs < 30 * 86_400) return relativeFormat.format(Math.round(diffSeconds / 86_400), "day");
  return formatDateTime(value);
}
