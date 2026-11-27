import { normalizeHeader, type ImportColumn, type ImportError } from "@micka/shared";
import { decodeCsv, parseCsv } from "./csv.js";

/**
 * Lecture d'un fichier CSV d'import : colonnes reconnues par leur en-tête (ordre libre, accents et
 * majuscules indifférents, synonymes acceptés), contrôles communs (fichier vide, trop gros, trop de lignes,
 * colonnes obligatoires absentes).
 */

export interface CsvTableRow<K extends string> {
  /** Ligne du fichier (1 = en-têtes). */
  line: number;
  /** Valeur de la cellule, sans espaces aux extrémités ("" si absente). */
  get(key: K): string;
}

export interface CsvTable<K extends string> {
  /** Erreurs qui concernent tout le fichier : si non vide, `rows` est vide. */
  errors: ImportError[];
  ignoredColumns: string[];
  totalRows: number;
  rows: CsvTableRow<K>[];
}

export function readCsvTable<K extends string>(
  body: unknown,
  columns: readonly ImportColumn<K>[],
  limits: { maxRows: number; maxBytes: number; noun: string },
): CsvTable<K> {
  const errors: ImportError[] = [];
  const fail = (message: string, line: number | null = null, column: string | null = null): CsvTable<K> => {
    errors.push({ line, column, message });
    return { errors, ignoredColumns: [], totalRows: 0, rows: [] };
  };

  if (!Buffer.isBuffer(body) || body.length === 0) return fail("Le fichier est vide.");
  if (body.length > limits.maxBytes) return fail(`Le fichier dépasse ${Math.round(limits.maxBytes / 1024 / 1024)} Mo : découpez-le en plusieurs fichiers.`);

  const [header, ...data] = parseCsv(decodeCsv(body));
  if (!header) return fail("Le fichier est vide.");

  const index = new Map<K, number>();
  const ignoredColumns: string[] = [];
  header.cells.forEach((cell, i) => {
    const h = normalizeHeader(cell);
    if (!h) return;
    const column = columns.find((c) => normalizeHeader(c.header) === h || c.aliases.includes(h));
    if (!column) return void ignoredColumns.push(cell.trim());
    if (index.has(column.key)) errors.push({ line: 1, column: column.header, message: `La colonne « ${column.header} » apparaît 2 fois.` });
    else index.set(column.key, i);
  });
  for (const c of columns.filter((c) => c.required && !index.has(c.key))) {
    errors.push({ line: 1, column: c.header, message: `Colonne obligatoire absente : « ${c.header} ». Utilisez le modèle à télécharger.` });
  }
  if (data.length === 0) errors.push({ line: null, column: null, message: `Le fichier ne contient aucun ${limits.noun} (seulement la ligne d'en-têtes).` });
  if (data.length > limits.maxRows) {
    errors.push({ line: null, column: null, message: `${thousands(data.length)} lignes : ${thousands(limits.maxRows)} au maximum par fichier. Découpez-le en plusieurs fichiers.` });
  }
  if (errors.length > 0) return { errors, ignoredColumns, totalRows: data.length, rows: [] };

  return {
    errors,
    ignoredColumns,
    totalRows: data.length,
    rows: data.map((record) => ({
      line: record.line,
      get: (key: K) => {
        const i = index.get(key);
        return i === undefined ? "" : (record.cells[i] ?? "").trim();
      },
    })),
  };
}

/** « 2 000 » (espace simple, lisible partout). */
export const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, " ");

/** Montant GNF : « 15 000 », « 15000 », « 15.000 » ou « 15 000 GNF ». null si invalide. */
export function parseAmount(raw: string): number | null {
  let v = raw.replace(/[\s  ]/g, "").replace(/gnf$/i, "");
  if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, "");
  if (!/^\d+$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : null;
}
