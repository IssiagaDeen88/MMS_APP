/**
 * Lecture des fichiers CSV produits par Excel (ou LibreOffice, Google Sheets).
 *
 * - Encodage : UTF-8 (avec ou sans BOM) ; à défaut, Windows-1252, l'encodage d'Excel français
 *   « CSV (séparateur : point-virgule) » : les accents restent intacts dans les deux cas.
 * - Séparateur : « ; » (Excel français) ou « , », détecté sur la ligne d'en-têtes ; tabulation acceptée.
 * - Champs entre guillemets (avec « "" » pour un guillemet, retours à la ligne possibles).
 */

export function decodeCsv(buffer: Buffer): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    text = new TextDecoder("windows-1252").decode(buffer);
  }
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Séparateur le plus présent sur la première ligne (hors guillemets). */
function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const unquoted = firstLine.replace(/"[^"]*"/g, "");
  const counts = [";", ",", "\t"].map((d) => ({ d, n: unquoted.split(d).length - 1 }));
  counts.sort((a, b) => b.n - a.n);
  return counts[0]!.n > 0 ? counts[0]!.d : ";";
}

export interface CsvRecord {
  /** Numéro de la ligne du fichier où commence l'enregistrement (1 = première ligne). */
  line: number;
  cells: string[];
}

export function parseCsv(text: string): CsvRecord[] {
  const delimiter = detectDelimiter(text);
  const records: CsvRecord[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let startLine = 1;

  const endCell = () => {
    cells.push(cell);
    cell = "";
  };
  const endRecord = () => {
    endCell();
    records.push({ line: startLine, cells });
    cells = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (ch === "\n") line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (ch === delimiter) endCell();
    else if (ch === "\r" && text[i + 1] === "\n") continue;
    else if (ch === "\n" || ch === "\r") {
      endRecord();
      line++;
      startLine = line;
    } else cell += ch;
  }
  if (cell !== "" || cells.length > 0) endRecord();

  // Lignes entièrement vides (fréquentes en fin de fichier Excel) : ignorées.
  return records.filter((r) => r.cells.some((c) => c.trim() !== ""));
}

/** Cellule de fichier CSV pour Excel (guillemets si nécessaire). */
export const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? "" : String(value);
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Fichier CSV pour Excel français : BOM UTF-8, séparateur « ; », fins de ligne Windows. */
export const toCsv = (rows: unknown[][]) => `﻿${rows.map((r) => r.map(csvCell).join(";")).join("\r\n")}\r\n`;
