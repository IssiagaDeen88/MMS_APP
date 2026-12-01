import {
  REPORT_MAX_ROWS,
  SERVICE_JOURNAL_FILTERS,
  SERVICE_ORDER_STATUS_LABELS,
  SERVICE_REPORT_GROUPINGS,
  serviceJournalReportSchema,
  servicesByServiceReportSchema,
  type ReportCell,
} from "@micka/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";
import { isoDay, reportPeriod } from "./report-period.js";
import type { ReportBody } from "./reports.service.js";

/**
 * Rapports des prestations (module Services). Mêmes règles que l'écran des prestations :
 * - une prestation compte à sa date d'enregistrement ; les prestations annulées ne comptent pas dans les montants ;
 * - reste dû = montant − versé ; à la livraison, le reste passe en créance du client (colonne « Passé en créance », conservée après règlement) ;
 * - en retard = non livrée, non annulée, date promise dépassée.
 * Les prestations vendues directement en caisse sont des ventes : elles figurent dans les rapports des ventes.
 */

const n = (v: unknown) => Number(v ?? 0);
const OPEN = ["PENDING", "IN_PROGRESS", "DONE"] as const;

// ---------------------------------------------------------------------------
// Prestations par période (journal)
// ---------------------------------------------------------------------------

export async function serviceJournalReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = serviceJournalReportSchema.parse(rawQuery);
  const period = reportPeriod(query.from, query.to);
  const today = new Date(`${isoDay(new Date())}T00:00:00Z`);

  const state: Prisma.ServiceOrderWhereInput = {
    toutes: {},
    ouvertes: { status: { in: [...OPEN] } },
    en_retard: { status: { in: [...OPEN] }, dueAt: { lt: today } },
    impayees: { status: { not: "CANCELLED" }, total: { gt: prisma.serviceOrder.fields.paidAmount } },
    livrees: { status: "DELIVERED" },
    annulees: { status: "CANCELLED" },
  }[query.etat] as Prisma.ServiceOrderWhereInput;
  const where: Prisma.ServiceOrderWhereInput = { companyId: auth.companyId, createdAt: { gte: period.gte, lt: period.lt }, ...state };

  const [rows, totals, cancelled, late] = await Promise.all([
    prisma.serviceOrder.findMany({
      where,
      orderBy: [{ createdAt: "asc" }, { number: "asc" }],
      take: REPORT_MAX_ROWS + 1,
      include: {
        service: { select: { name: true } },
        customer: { select: { name: true } },
        assignedTo: { select: { fullName: true } },
      },
    }),
    // Totaux sur toute la période (hors annulées), même si le détail est tronqué.
    prisma.serviceOrder.aggregate({
      where: { AND: [where, { status: { not: "CANCELLED" } }] },
      _count: true,
      _sum: { total: true, paidAmount: true, creditAmount: true },
    }),
    prisma.serviceOrder.count({ where: { AND: [where, { status: "CANCELLED" }] } }),
    prisma.serviceOrder.count({ where: { AND: [where, { status: { in: [...OPEN] }, dueAt: { lt: today } }] } }),
  ]);
  const truncated = rows.length > REPORT_MAX_ROWS;
  const total = n(totals._sum.total);
  const paid = n(totals._sum.paidAmount);
  const credit = n(totals._sum.creditAmount);

  return {
    filters: [
      { label: "Période", value: period.label },
      { label: "Prestations", value: SERVICE_JOURNAL_FILTERS[query.etat] },
    ],
    summary: [
      { label: "Prestations (hors annulées)", value: totals._count, type: "count" },
      { label: "Montant des prestations", value: total, type: "money" },
      { label: "Versé", value: paid, type: "money" },
      { label: "Reste dû", value: total - paid, type: "money" },
      { label: "En retard", value: late, type: "count" },
      { label: "Annulées", value: cancelled, type: "count" },
    ],
    columns: [
      { key: "date", header: "Date", type: "datetime" },
      { key: "number", header: "N°", type: "text" },
      { key: "service", header: "Service", type: "text", width: 2 },
      { key: "customer", header: "Client", type: "text" },
      { key: "assignedTo", header: "Employé", type: "text" },
      { key: "status", header: "Statut", type: "text" },
      { key: "dueAt", header: "Promise le", type: "date" },
      { key: "total", header: "Montant", type: "money" },
      { key: "paid", header: "Versé", type: "money" },
      { key: "due", header: "Reste dû", type: "money" },
      { key: "credit", header: "Passé en créance", type: "money" },
    ],
    rows: rows.slice(0, REPORT_MAX_ROWS).map((o): Record<string, ReportCell> => {
      const isCancelled = o.status === "CANCELLED";
      const isLate = (OPEN as readonly string[]).includes(o.status) && o.dueAt !== null && o.dueAt < today;
      return {
        date: o.createdAt.toISOString(),
        number: o.number,
        service: o.description ? `${o.service.name} — ${o.description}` : o.service.name,
        customer: o.customer?.name ?? "Client comptoir",
        assignedTo: o.assignedTo?.fullName ?? "Non attribuée",
        status: isLate ? "En retard" : SERVICE_ORDER_STATUS_LABELS[o.status],
        dueAt: o.dueAt ? o.dueAt.toISOString() : null,
        total: isCancelled ? 0 : n(o.total),
        paid: isCancelled ? 0 : n(o.paidAmount),
        due: isCancelled ? 0 : n(o.total) - n(o.paidAmount),
        credit: n(o.creditAmount),
      };
    }),
    totals: { total, paid, due: total - paid, credit },
    truncated,
    emptyMessage: "Aucune prestation sur cette période.",
  };
}

// ---------------------------------------------------------------------------
// Prestations par service ou par catégorie
// ---------------------------------------------------------------------------

export async function servicesByServiceReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = servicesByServiceReportSchema.parse(rawQuery);
  const period = reportPeriod(query.from, query.to);
  const byCategory = query.regroupement === "categorie";
  const label = byCategory ? Prisma.sql`COALESCE(c."name", 'Sans catégorie')` : Prisma.sql`s."name"`;

  const rows = await prisma.$queryRaw<
    { label: string; category: string | null; count: bigint; delivered: bigint; cancelled: bigint; total: bigint | null; paid: bigint | null }[]
  >`
    SELECT ${label} AS "label", ${byCategory ? Prisma.sql`NULL` : Prisma.sql`MAX(c."name")`} AS "category",
           COUNT(*) FILTER (WHERE o."status" <> 'CANCELLED') AS "count",
           COUNT(*) FILTER (WHERE o."status" = 'DELIVERED') AS "delivered",
           COUNT(*) FILTER (WHERE o."status" = 'CANCELLED') AS "cancelled",
           SUM(o."total") FILTER (WHERE o."status" <> 'CANCELLED')::bigint AS "total",
           SUM(o."paidAmount") FILTER (WHERE o."status" <> 'CANCELLED')::bigint AS "paid"
    FROM "service_orders" o
    JOIN "services" s ON s."id" = o."serviceId"
    LEFT JOIN "service_categories" c ON c."id" = s."categoryId"
    WHERE o."companyId" = ${auth.companyId}::uuid AND o."createdAt" >= ${period.gte} AND o."createdAt" < ${period.lt}
    GROUP BY ${byCategory ? Prisma.sql`1` : Prisma.sql`s."id", s."name"`}
    ORDER BY "total" DESC NULLS LAST, "label" ASC
    LIMIT ${REPORT_MAX_ROWS + 1}`;
  const truncated = rows.length > REPORT_MAX_ROWS;

  const sum = { count: 0, delivered: 0, cancelled: 0, total: 0, paid: 0 };
  const lines = rows.slice(0, REPORT_MAX_ROWS).map((r): Record<string, ReportCell> => {
    const line = { count: n(r.count), delivered: n(r.delivered), cancelled: n(r.cancelled), total: n(r.total), paid: n(r.paid) };
    for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += line[k];
    return {
      label: r.label,
      ...(byCategory ? {} : { category: r.category ?? "Sans catégorie" }),
      ...line,
      due: line.total - line.paid,
      average: line.count ? Math.round(line.total / line.count) : 0,
    };
  });

  return {
    filters: [
      { label: "Période", value: period.label },
      { label: "Regroupement", value: SERVICE_REPORT_GROUPINGS[query.regroupement] },
    ],
    summary: [
      { label: "Prestations (hors annulées)", value: sum.count, type: "count" },
      { label: "Livrées", value: sum.delivered, type: "count" },
      { label: "Chiffre d'affaires des prestations", value: sum.total, type: "money" },
      { label: "Versé", value: sum.paid, type: "money" },
      { label: "Reste dû", value: sum.total - sum.paid, type: "money" },
    ],
    columns: [
      { key: "label", header: byCategory ? "Catégorie" : "Service", type: "text", width: 2 },
      ...(byCategory ? [] : [{ key: "category", header: "Catégorie", type: "text" as const }]),
      { key: "count", header: "Prestations", type: "count" },
      { key: "delivered", header: "Livrées", type: "count" },
      { key: "cancelled", header: "Annulées", type: "count" },
      { key: "total", header: "Montant", type: "money" },
      { key: "average", header: "Montant moyen", type: "money" },
      { key: "paid", header: "Versé", type: "money" },
      { key: "due", header: "Reste dû", type: "money" },
    ],
    rows: lines,
    totals: { ...sum, due: sum.total - sum.paid, average: sum.count ? Math.round(sum.total / sum.count) : 0 },
    truncated,
    emptyMessage: "Aucune prestation sur cette période.",
  };
}
