import type { ReportData, ReportValueType } from "@micka/shared";
import ExcelJS from "exceljs";
import { formatReportDateTime, formatReportValue } from "./format.js";
import { needsLandscape, type ReportLogo } from "./report-layout.js";

/**
 * Rapport → classeur Excel (.xlsx) : en-tête (entreprise, titre, filtres, chiffres clés), puis le tableau
 * avec de vrais nombres (additionnables, triables), en-têtes figés et filtres automatiques, ligne de total.
 * Logo de l'entreprise en haut ; impression en paysage quand le tableau est large (même règle que le PDF).
 */

const NUMBER_FORMATS: Partial<Record<ReportValueType, string>> = {
  money: "#,##0",
  quantity: "#,##0.###",
  count: "#,##0",
  date: "dd/mm/yyyy",
  datetime: "dd/mm/yyyy hh:mm",
};

const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8F3EA" } };
const TOTAL_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F4F6" } };
const THIN: Partial<ExcelJS.Border> = { style: "thin", color: { argb: "FFD1D5DB" } };

/** Valeur stockée dans la cellule : nombres et dates restent des nombres et des dates pour Excel. */
function cellValue(type: ReportValueType, value: string | number | null): ExcelJS.CellValue {
  if (value === null || value === "") return null;
  if (type === "date" || type === "datetime") {
    // Excel n'a pas de fuseau : la date affichée est l'heure de Conakry (= UTC).
    const d = new Date(type === "date" && String(value).length === 10 ? `${value}T00:00:00Z` : value);
    return Number.isNaN(d.getTime()) ? String(value) : d;
  }
  return value;
}

/** Nom d'onglet valide : 31 caractères, sans : \ / ? * [ ]. */
const sheetName = (title: string) => title.replace(/[:\\/?*[\]]/g, " ").slice(0, 31);

export async function renderXlsx(report: ReportData, logo?: ReportLogo | null): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = report.company.name;
  wb.created = new Date(report.generatedAt);
  const ws = wb.addWorksheet(sheetName(report.title), {
    pageSetup: { paperSize: 9, orientation: needsLandscape(report) ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    headerFooter: { oddFooter: `&L${report.title}&RPage &P / &N` },
  });

  const lastCol = Math.max(report.columns.length, 2);
  const line = (text: string, font: Partial<ExcelJS.Font> = {}) => {
    const row = ws.addRow([text]);
    row.getCell(1).font = font;
    ws.mergeCells(row.number, 1, row.number, lastCol);
    return row;
  };

  if (logo) {
    // Une ligne haute porte le logo (60 px de haut, proportions conservées).
    const height = 60;
    const width = Math.round((logo.width / logo.height) * height);
    const image = wb.addImage({ buffer: logo.data as unknown as ExcelJS.Buffer, extension: logo.mimeType === "image/png" ? "png" : "jpeg" });
    ws.addRow([]).height = 50;
    ws.addImage(image, { tl: { col: 0, row: 0 }, ext: { width, height }, editAs: "oneCell" });
  }
  line(report.company.name, { bold: true, size: 12 });
  const contact = [report.company.address, report.company.phone, report.company.email].filter(Boolean).join(" · ");
  if (contact) line(contact, { color: { argb: "FF6B7280" } });
  ws.addRow([]);
  line(report.title, { bold: true, size: 14 });
  for (const f of report.filters) line(`${f.label} : ${f.value}`);
  line(`Édité le ${formatReportDateTime(report.generatedAt)} par ${report.generatedBy}`, { italic: true, color: { argb: "FF6B7280" } });

  if (report.summary.length > 0) {
    ws.addRow([]);
    for (const s of report.summary) {
      const row = ws.addRow([s.label, s.value]);
      row.getCell(1).font = { color: { argb: "FF374151" } };
      const value = row.getCell(2);
      value.font = { bold: true };
      value.numFmt = NUMBER_FORMATS[s.type] ?? "General";
      value.alignment = { horizontal: "right" };
      if (s.type === "money") row.getCell(3).value = "GNF";
    }
  }
  ws.addRow([]);

  // Tableau.
  const header = ws.addRow(report.columns.map((c) => (c.type === "money" ? `${c.header} (GNF)` : c.header)));
  header.eachCell((cell, i) => {
    const type = report.columns[i - 1]!.type;
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
    cell.border = { top: THIN, bottom: THIN, left: THIN, right: THIN };
    cell.alignment = { vertical: "middle", wrapText: true, horizontal: type === "money" || type === "quantity" || type === "count" ? "right" : "left" };
  });
  header.height = 30;

  for (const r of report.rows) {
    const row = ws.addRow(report.columns.map((c) => cellValue(c.type, r[c.key] ?? null)));
    report.columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      if (NUMBER_FORMATS[c.type]) cell.numFmt = NUMBER_FORMATS[c.type]!;
      cell.border = { bottom: THIN };
    });
  }
  if (report.rows.length === 0) line(report.emptyMessage, { italic: true, color: { argb: "FF6B7280" } });

  if (report.totals && report.rows.length > 0) {
    const t = report.totals;
    const row = ws.addRow(report.columns.map((c, i) => (i === 0 && t[c.key] == null ? "Total" : cellValue(c.type, t[c.key] ?? null))));
    report.columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      cell.font = { bold: true };
      cell.fill = TOTAL_FILL;
      cell.border = { top: THIN, bottom: THIN };
      if (NUMBER_FORMATS[c.type]) cell.numFmt = NUMBER_FORMATS[c.type]!;
    });
  }
  if (report.truncated) line(`Rapport limité aux ${report.rows.length} premières lignes : réduisez la période ou ajoutez un filtre.`, { italic: true, color: { argb: "FFB45309" } });

  // Largeurs : selon le contenu, bornées.
  report.columns.forEach((c, i) => {
    const longest = Math.max(
      c.header.length + (c.type === "money" ? 6 : 0),
      ...report.rows.slice(0, 500).map((r) => formatReportValue(c.type, r[c.key] ?? null).length),
    );
    ws.getColumn(i + 1).width = Math.min(Math.max(longest + 2, c.type === "text" ? 10 : 12), c.type === "text" ? 45 : 22);
  });
  // La première colonne porte aussi les libellés des chiffres clés.
  ws.getColumn(1).width = Math.max(ws.getColumn(1).width ?? 10, Math.min(40, Math.max(0, ...report.summary.map((s) => s.label.length)) + 2));

  ws.views = [{ state: "frozen", ySplit: header.number }];
  if (report.rows.length > 0) ws.autoFilter = { from: { row: header.number, column: 1 }, to: { row: header.number + report.rows.length, column: report.columns.length } };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
