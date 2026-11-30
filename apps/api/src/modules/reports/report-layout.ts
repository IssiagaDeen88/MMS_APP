import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ReportData } from "@micka/shared";
import { formatReportValue } from "./format.js";

/**
 * Mise en page commune des exports PDF et Excel : orientation de la page et logo.
 */

/** Taille du texte du tableau PDF (plus petite quand il y a beaucoup de colonnes). */
export const pdfFontSize = (report: ReportData) => (report.columns.length > 9 ? 7 : 8);

/** Largeur utile d'une page A4 portrait dans le PDF (points : 595 − marges de 32). */
const PORTRAIT_WIDTH_PT = 531;
/** Un texte (désignation, client…) peut passer à la ligne : on ne le compte pas au-delà de ce nombre de caractères. */
const WRAPPABLE_CHARS = 28;

/**
 * Paysage quand le tableau ne tient pas en largeur sur une page portrait : en-têtes longs, beaucoup de
 * colonnes, grands montants. Estimation à partir de la longueur des textes (largeur moyenne d'un caractère Roboto).
 */
export function needsLandscape(report: ReportData): boolean {
  const charWidth = pdfFontSize(report) * 0.53;
  const sample = report.rows.slice(0, 300);
  const width = report.columns.reduce((sum, c) => {
    const header = (c.type === "money" ? `${c.header} (GNF)` : c.header).length;
    const values = [...sample.map((r) => r[c.key] ?? null), report.totals?.[c.key] ?? null].map((v) => formatReportValue(c.type, v).length);
    const longest = Math.max(0, ...values);
    const body = c.type === "text" ? Math.min(longest, WRAPPABLE_CHARS) : longest;
    // + marges intérieures de la cellule (4 points de chaque côté).
    return sum + Math.max(header, body) * charWidth + 8;
  }, 0);
  return width > PORTRAIT_WIDTH_PT;
}

export interface ReportLogo {
  data: Buffer;
  mimeType: "image/png" | "image/jpeg";
  width: number;
  height: number;
}

/** Dimensions d'une image PNG ou JPEG (lues dans l'en-tête du fichier). */
export function imageSize(data: Buffer, mimeType: string): { width: number; height: number } | null {
  if (mimeType === "image/png" && data.length >= 24) return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  if (mimeType === "image/jpeg") {
    let i = 2;
    while (i + 9 < data.length) {
      if (data[i] !== 0xff) return null;
      const marker = data[i + 1]!;
      // Marqueurs SOF0 à SOF15 (sauf DHT, JPG, DAC) : hauteur puis largeur.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: data.readUInt16BE(i + 5), width: data.readUInt16BE(i + 7) };
      }
      i += 2 + data.readUInt16BE(i + 2);
    }
  }
  return null;
}

/** Fichier livré avec l'API (dossier assets/), trouvé depuis src/ comme depuis dist/. */
function assetPath(name: string): string | null {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(dir, "assets", name);
    if (existsSync(candidate)) return candidate;
    dir = path.dirname(dir);
  }
  return null;
}

let defaultLogo: ReportLogo | null | undefined;
/** Logo Micka Multi-Services : utilisé tant que l'entreprise n'a pas envoyé le sien (comme dans l'application). */
function defaultReportLogo(): ReportLogo | null {
  if (defaultLogo !== undefined) return defaultLogo;
  const file = assetPath("logo-mms-compact.png");
  const data = file ? readFileSync(file) : null;
  const size = data && imageSize(data, "image/png");
  defaultLogo = data && size ? { data, mimeType: "image/png", ...size } : null;
  return defaultLogo;
}

/**
 * Logo à placer sur un export : celui de l'entreprise (PNG ou JPEG), sinon le logo par défaut.
 * Un ancien logo WebP (format que PDF et Excel ne savent pas lire) n'est pas affiché : le renvoyer
 * depuis les Paramètres le convertit en PNG.
 */
export function reportLogo(stored: { data: Buffer; mimeType: string } | null): ReportLogo | null {
  if (!stored) return defaultReportLogo();
  if (stored.mimeType !== "image/png" && stored.mimeType !== "image/jpeg") return null;
  const size = imageSize(stored.data, stored.mimeType);
  return size ? { data: stored.data, mimeType: stored.mimeType, ...size } : null;
}
