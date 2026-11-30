import { createRequire } from "node:module";
import type { ReportData, ReportValueType } from "@micka/shared";
import { formatReportDateTime, formatReportValue } from "./format.js";
import { needsLandscape, pdfFontSize, type ReportLogo } from "./report-layout.js";

/**
 * Rapport → PDF A4 (pdfmake, polices Roboto embarquées) : en-tête de l'entreprise, titre, filtres,
 * chiffres clés, tableau dont l'en-tête se répète sur chaque page, ligne de total, « Page x / y ».
 * Paysage automatique quand le tableau ne tient pas en largeur (en-têtes longs, nombreuses colonnes).
 */

interface PdfMake {
  addFonts(fonts: Record<string, Record<string, string>>): void;
  setLocalAccessPolicy(callback: (path: string) => boolean): void;
  setUrlAccessPolicy(callback: (url: string) => boolean): void;
  createPdf(doc: Record<string, unknown>): { getBuffer(): Promise<Buffer> };
}

const require = createRequire(import.meta.url);
const pdfmake = require("pdfmake") as PdfMake;
const Roboto = require("pdfmake/fonts/Roboto") as { Roboto: Record<string, string> };
pdfmake.addFonts(Roboto);
// Seules les polices peuvent être lues sur le disque ; les images arrivent en « data: ».
const fontFiles = new Set(Object.values(Roboto.Roboto));
pdfmake.setLocalAccessPolicy((path) => fontFiles.has(path));
// Aucun téléchargement depuis Internet.
pdfmake.setUrlAccessPolicy(() => false);

const PRIMARY = "#0b7a1f";
const MUTED = "#6b7280";
const BORDER = "#d1d5db";
const ZEBRA = "#f6f8f6";

/** Montants et quantités à droite ; textes et dates à gauche. */
const isNumeric = (type: ReportValueType) => type === "money" || type === "quantity" || type === "count";

export async function renderPdf(report: ReportData, logo?: ReportLogo | null): Promise<Buffer> {
  const landscape = needsLandscape(report);
  const fontSize = pdfFontSize(report);
  const logoUrl = logo ? `data:${logo.mimeType};base64,${logo.data.toString("base64")}` : null;

  const contact = [report.company.address, report.company.phone, report.company.email].filter(Boolean).join(" · ");
  const legal = [report.company.nif && `NIF ${report.company.nif}`, report.company.rccm && `RCCM ${report.company.rccm}`].filter(Boolean).join(" · ");

  const headerRow = report.columns.map((c) => ({
    text: c.type === "money" ? `${c.header} (GNF)` : c.header,
    style: "th",
    alignment: isNumeric(c.type) ? "right" : "left",
  }));
  const bodyRows = report.rows.map((r) =>
    report.columns.map((c) => ({
      text: formatReportValue(c.type, r[c.key] ?? null),
      alignment: isNumeric(c.type) ? "right" : "left",
      noWrap: c.type !== "text",
    })),
  );
  const totalRow =
    report.totals && report.rows.length > 0
      ? report.columns.map((c, i) => {
          const v = report.totals![c.key];
          return { text: i === 0 && v == null ? "Total" : formatReportValue(c.type, v ?? null), bold: true, alignment: isNumeric(c.type) ? "right" : "left", noWrap: isNumeric(c.type), fillColor: "#eef2ee" };
        })
      : null;

  const table =
    report.rows.length > 0
      ? {
          table: {
            headerRows: 1,
            // Une colonne large (désignation, client…) prend la place libre ; sinon le tableau occupe toute la largeur.
            widths: report.columns.some((c) => c.width && c.width > 1)
              ? report.columns.map((c) => (!isNumeric(c.type) && c.width && c.width > 1 ? "*" : "auto"))
              : report.columns.map(() => "*"),
            body: [headerRow, ...bodyRows, ...(totalRow ? [totalRow] : [])],
            dontBreakRows: true,
          },
          layout: {
            hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (i === 0 || i === 1 || i === node.table.body.length ? 0.8 : 0.3),
            vLineWidth: () => 0,
            hLineColor: (i: number) => (i <= 1 ? PRIMARY : BORDER),
            fillColor: (i: number) => (i === 0 ? "#e8f3ea" : i % 2 === 0 ? ZEBRA : null),
            paddingTop: () => 3,
            paddingBottom: () => 3,
            paddingLeft: () => 4,
            paddingRight: () => 4,
          },
        }
      : { text: report.emptyMessage, italics: true, color: MUTED, margin: [0, 12, 0, 0] };

  // Chiffres clés : une rangée de cases (3 ou 4 par ligne).
  const perRow = Math.min(landscape ? 4 : 3, Math.max(report.summary.length, 1));
  const summaryRows: unknown[][] = [];
  for (let i = 0; i < report.summary.length; i += perRow) {
    const slice: unknown[] = report.summary.slice(i, i + perRow).map((s) => ({
      stack: [
        { text: s.label, fontSize: 7.5, color: MUTED },
        { text: `${formatReportValue(s.type, s.value)}${s.type === "money" ? " GNF" : ""}`, fontSize: 11, bold: true, margin: [0, 2, 0, 0] },
      ],
    }));
    while (slice.length < perRow) slice.push({ stack: [{ text: "" }] });
    summaryRows.push(slice);
  }

  const doc = {
    pageSize: "A4",
    pageOrientation: landscape ? "landscape" : "portrait",
    pageMargins: [32, 36, 32, 40],
    info: { title: report.title, author: report.company.name, creator: report.company.name },
    defaultStyle: { font: "Roboto", fontSize, lineHeight: 1.1 },
    styles: { th: { bold: true, fontSize, color: "#1f2937" } },
    footer: (current: number, total: number) => ({
      margin: [32, 12, 32, 0],
      columns: [
        { text: `${report.company.name} — ${report.title}`, fontSize: 7, color: MUTED },
        { text: `Page ${current} / ${total}`, alignment: "right", fontSize: 7, color: MUTED },
      ],
    }),
    content: [
      {
        columns: [
          ...(logoUrl ? [{ image: logoUrl, fit: [130, 52], width: 135 }] : []),
          {
            width: "*",
            stack: [
              { text: report.company.name, fontSize: 12, bold: true, color: PRIMARY },
              ...(report.company.legalName && report.company.legalName !== report.company.name ? [{ text: report.company.legalName, fontSize: 8, color: MUTED }] : []),
              ...(contact ? [{ text: contact, fontSize: 8, color: MUTED }] : []),
              ...(legal ? [{ text: legal, fontSize: 8, color: MUTED }] : []),
            ],
          },
          {
            width: "auto",
            stack: [{ text: `Édité le ${formatReportDateTime(report.generatedAt)}`, fontSize: 8, color: MUTED, alignment: "right" }, { text: `par ${report.generatedBy}`, fontSize: 8, color: MUTED, alignment: "right" }],
          },
        ],
        columnGap: 12,
      },
      { canvas: [{ type: "line", x1: 0, y1: 0, x2: landscape ? 778 : 531, y2: 0, lineWidth: 1.2, lineColor: PRIMARY }], margin: [0, 8, 0, 10] },
      { text: report.title, fontSize: 15, bold: true, margin: [0, 0, 0, 4] },
      ...report.filters.map((f) => ({ text: [{ text: `${f.label} : `, color: MUTED }, f.value], fontSize: 8.5 })),
      ...(summaryRows.length > 0
        ? [
            {
              margin: [0, 10, 0, 4],
              table: { widths: Array(perRow).fill("*"), body: summaryRows },
              layout: {
                hLineWidth: () => 0.5,
                vLineWidth: () => 0.5,
                hLineColor: () => BORDER,
                vLineColor: () => BORDER,
                paddingTop: () => 5,
                paddingBottom: () => 5,
                paddingLeft: () => 6,
                paddingRight: () => 6,
              },
            },
          ]
        : []),
      { ...table, margin: [0, 10, 0, 0] },
      ...(report.truncated
        ? [{ text: `Rapport limité aux ${report.rows.length} premières lignes : réduisez la période ou ajoutez un filtre.`, color: "#b45309", italics: true, margin: [0, 8, 0, 0] }]
        : []),
    ],
  };

  return pdfmake.createPdf(doc).getBuffer();
}
