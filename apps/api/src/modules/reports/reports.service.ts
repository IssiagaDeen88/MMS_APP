import { REPORTS, isReportKey, reportFormatSchema, type ReportData, type ReportFormat, type ReportKey } from "@micka/shared";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";
import { renderPdf } from "./render-pdf.js";
import { renderXlsx } from "./render-xlsx.js";
import { reportLogo } from "./report-layout.js";
import { salesByPeriodReport, salesByProductReport, salesJournalReport, salesPaymentsReport } from "./sales-reports.js";
import { cashClosingsReport, incomeExpenseReport, paymentMethodsReport } from "./finance-reports.js";
import { purchaseReceiptsReport, purchasesBySupplierReport } from "./purchase-reports.js";
import { serviceJournalReport, servicesByServiceReport } from "./service-reports.js";
import { employeePerformanceReport, payablesReport, receivablesReport } from "./tiers-reports.js";
import { inventoriesReport, stockAlertsReport, stockMovementsReport, stockValuationReport } from "./stock-reports.js";

/**
 * Rapports (section 4.9). Un rapport est calculé une seule fois, puis :
 * - JSON : aperçu à l'écran (« Consulter les rapports ») ;
 * - PDF ou Excel : fichier téléchargé (« Exporter les rapports »), inscrit au journal d'audit.
 */

/** Ce que chaque rapport calcule ; l'en-tête (entreprise, date, auteur) est ajouté ici. */
export type ReportBody = Pick<ReportData, "filters" | "summary" | "columns" | "rows" | "totals" | "truncated" | "emptyMessage">;

const BUILDERS: Record<ReportKey, (auth: AuthContext, query: unknown) => Promise<ReportBody>> = {
  "ventes-periode": salesByPeriodReport,
  "ventes-produits": salesByProductReport,
  "ventes-paiements": salesPaymentsReport,
  "ventes-journal": salesJournalReport,
  "stock-alertes": stockAlertsReport,
  "stock-valorisation": stockValuationReport,
  "stock-mouvements": stockMovementsReport,
  "stock-inventaires": inventoriesReport,
  "achats-fournisseurs": purchasesBySupplierReport,
  "achats-receptions": purchaseReceiptsReport,
  "prestations-journal": serviceJournalReport,
  "prestations-services": servicesByServiceReport,
  "finances-recettes-depenses": incomeExpenseReport,
  "finances-modes": paymentMethodsReport,
  "finances-clotures": cashClosingsReport,
  "tiers-creances": receivablesReport,
  "tiers-dettes": payablesReport,
  "employes-performances": employeePerformanceReport,
};

export interface ReportFile {
  format: ReportFormat;
  report: ReportData;
  file?: { data: Buffer; contentType: string; filename: string };
}

export async function getReport(auth: AuthContext, key: string, rawQuery: Record<string, unknown>, meta: RequestMeta): Promise<ReportFile> {
  if (!isReportKey(key)) throw new HttpError(404, "REPORT_NOT_FOUND", "Rapport introuvable.");
  const { format: rawFormat, ...filters } = rawQuery;
  const format = reportFormatSchema.parse(rawFormat);
  if (format !== "json" && !auth.permissions.has("reports.export")) {
    throw new HttpError(403, "FORBIDDEN", "Vous n'avez pas l'autorisation d'exporter les rapports.", {
      permissionsManquantes: [{ code: "reports.export", libelle: "Exporter les rapports (PDF / Excel)" }],
    });
  }

  const [body, company, user] = await Promise.all([
    BUILDERS[key](auth, filters),
    prisma.company.findUniqueOrThrow({
      where: { id: auth.companyId },
      select: { name: true, legalName: true, address: true, phone: true, email: true, nif: true, rccm: true },
    }),
    prisma.user.findUnique({ where: { id: auth.userId }, select: { fullName: true } }),
  ]);
  const report: ReportData = {
    key,
    title: REPORTS[key].title,
    company,
    generatedAt: new Date().toISOString(),
    generatedBy: user?.fullName ?? "—",
    ...body,
  };
  if (format === "json") return { format, report };

  const day = report.generatedAt.slice(0, 10);
  const filename = `${REPORTS[key].file}-${day}.${format}`;
  let data: Buffer;
  const stored = await prisma.companyLogo.findUnique({ where: { companyId: auth.companyId }, select: { data: true, mimeType: true } });
  const logo = reportLogo(stored && { data: Buffer.from(stored.data), mimeType: stored.mimeType });
  if (format === "pdf") {
    data = await renderPdf(report, logo);
  } else {
    data = await renderXlsx(report, logo);
  }

  await writeAudit({
    companyId: auth.companyId,
    userId: auth.userId,
    action: "report.export",
    entityType: "report",
    after: { report: key, format, filters: report.filters, rows: report.rows.length },
    meta,
  });
  return {
    format,
    report,
    file: {
      data,
      filename,
      contentType: format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
  };
}
