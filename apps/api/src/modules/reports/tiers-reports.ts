import {
  PAYABLES_FILTERS,
  RECEIVABLES_FILTERS,
  REPORT_MAX_ROWS,
  employeePerformanceReportSchema,
  payablesReportSchema,
  receivablesReportSchema,
  type ReportCell,
} from "@micka/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";
import { DAY, isoDay, reportPeriod } from "./report-period.js";
import type { ReportBody } from "./reports.service.js";

/**
 * Créances clients, dettes fournisseurs et performances des employés.
 * Créances et dettes : situation d'aujourd'hui (pas de période). Les règlements clients soldent d'abord
 * les factures et prestations les plus anciennes, puis le solde de départ : l'ancienneté se calcule donc
 * sur les documents encore impayés.
 */

const n = (v: unknown) => Number(v ?? 0);
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const todayStart = () => new Date(`${isoDay(new Date())}T00:00:00Z`);

// ---------------------------------------------------------------------------
// Créances clients
// ---------------------------------------------------------------------------

export async function receivablesReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = receivablesReportSchema.parse(rawQuery);
  const today = todayStart();
  const ago = (days: number) => new Date(today.getTime() - days * DAY);
  const state = {
    toutes: Prisma.empty,
    plafond_depasse: Prisma.sql`AND c."balance" > c."creditLimit"`,
    plus_90j: Prisma.sql`AND a."oldest" < ${ago(90)}`,
  }[query.etat];

  const rows = await prisma.$queryRaw<
    {
      name: string;
      phone: string | null;
      creditLimit: bigint;
      balance: bigint;
      d30: bigint | null;
      d60: bigint | null;
      d90: bigint | null;
      older: bigint | null;
      docs: bigint | null;
      oldest: Date | null;
      lastPayment: Date | null;
    }[]
  >`
    WITH docs AS (
      SELECT s."customerId" AS "cid", s."createdAt" AS "at", s."total" - s."returnedAmount" - s."paidAmount" AS "due"
      FROM "sales" s
      WHERE s."companyId" = ${auth.companyId}::uuid AND s."customerId" IS NOT NULL AND s."status" <> 'CANCELLED'
        AND s."total" - s."returnedAmount" - s."paidAmount" > 0
      UNION ALL
      SELECT o."customerId", o."deliveredAt", o."total" - o."paidAmount"
      FROM "service_orders" o
      WHERE o."companyId" = ${auth.companyId}::uuid AND o."customerId" IS NOT NULL AND o."status" = 'DELIVERED' AND o."total" - o."paidAmount" > 0
    ),
    a AS (
      SELECT "cid",
        SUM("due") FILTER (WHERE "at" >= ${ago(30)})::bigint AS "d30",
        SUM("due") FILTER (WHERE "at" < ${ago(30)} AND "at" >= ${ago(60)})::bigint AS "d60",
        SUM("due") FILTER (WHERE "at" < ${ago(60)} AND "at" >= ${ago(90)})::bigint AS "d90",
        SUM("due") FILTER (WHERE "at" < ${ago(90)})::bigint AS "older",
        SUM("due")::bigint AS "docs", MIN("at") AS "oldest"
      FROM docs GROUP BY "cid"
    ),
    lp AS (
      SELECT "customerId", MAX("createdAt") AS "last" FROM "payments"
      WHERE "companyId" = ${auth.companyId}::uuid AND "customerId" IS NOT NULL AND "cancelledAt" IS NULL AND "amount" > 0
      GROUP BY 1
    )
    SELECT c."name", c."phone", c."creditLimit", c."balance", a."d30", a."d60", a."d90", a."older", a."docs", a."oldest", lp."last" AS "lastPayment"
    FROM "customers" c
    LEFT JOIN a ON a."cid" = c."id"
    LEFT JOIN lp ON lp."customerId" = c."id"
    WHERE c."companyId" = ${auth.companyId}::uuid AND c."balance" > 0 ${state}
    ORDER BY c."balance" DESC, c."name" ASC
    LIMIT ${REPORT_MAX_ROWS + 1}`;
  const truncated = rows.length > REPORT_MAX_ROWS;

  const t = { balance: 0, d30: 0, d60: 0, d90: 0, older: 0, other: 0, over: 0 };
  let overCount = 0;
  const lines = rows.slice(0, REPORT_MAX_ROWS).map((r): Record<string, ReportCell> => {
    const balance = n(r.balance);
    const limit = n(r.creditLimit);
    const over = Math.max(0, balance - limit);
    if (over > 0) overCount++;
    const line = { balance, d30: n(r.d30), d60: n(r.d60), d90: n(r.d90), older: n(r.older), other: balance - n(r.docs), over };
    for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += line[k];
    return {
      customer: r.name,
      phone: r.phone,
      creditLimit: limit,
      ...line,
      oldest: iso(r.oldest),
      lastPayment: iso(r.lastPayment),
    };
  });

  return {
    filters: [
      { label: "Situation au", value: today.toLocaleDateString("fr-FR", { timeZone: "UTC" }) },
      { label: "Clients", value: RECEIVABLES_FILTERS[query.etat] },
    ],
    summary: [
      { label: "Clients débiteurs", value: lines.length, type: "count" },
      { label: "Total des créances", value: t.balance, type: "money" },
      { label: "Impayé depuis plus de 90 jours", value: t.older, type: "money" },
      { label: "Clients au-delà de leur plafond", value: overCount, type: "count" },
      { label: "Dépassement des plafonds", value: t.over, type: "money" },
    ],
    columns: [
      { key: "customer", header: "Client", type: "text", width: 2 },
      { key: "phone", header: "Téléphone", type: "text" },
      { key: "creditLimit", header: "Plafond", type: "money" },
      { key: "balance", header: "Créance", type: "money" },
      { key: "d30", header: "0 à 30 j", type: "money" },
      { key: "d60", header: "31 à 60 j", type: "money" },
      { key: "d90", header: "61 à 90 j", type: "money" },
      { key: "older", header: "Plus de 90 j", type: "money" },
      { key: "other", header: "Solde de départ", type: "money" },
      { key: "over", header: "Dépassement", type: "money" },
      { key: "oldest", header: "Plus ancien impayé", type: "date" },
      { key: "lastPayment", header: "Dernier paiement", type: "date" },
    ],
    rows: lines,
    totals: t,
    truncated,
    emptyMessage: "Aucun client ne nous doit d'argent.",
  };
}

// ---------------------------------------------------------------------------
// Dettes fournisseurs
// ---------------------------------------------------------------------------

export async function payablesReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = payablesReportSchema.parse(rawQuery);
  const today = todayStart();

  const rows = await prisma.$queryRaw<
    { name: string; phone: string | null; paymentTerms: string | null; balance: bigint; invoices: bigint | null; open: bigint | null; overdue: bigint | null; oldestDue: Date | null; lastPayment: Date | null }[]
  >`
    WITH inv AS (
      SELECT "supplierId", COUNT(*)::bigint AS "invoices", SUM("rem")::bigint AS "open",
             SUM("rem") FILTER (WHERE "dueDate" < ${today})::bigint AS "overdue", MIN("dueDate") AS "oldestDue"
      FROM (
        SELECT "supplierId", "dueDate", "amount" - "returnedAmount" - "paidAmount" AS "rem"
        FROM "supplier_invoices"
        WHERE "companyId" = ${auth.companyId}::uuid AND "status" <> 'CANCELLED'
      ) x
      WHERE "rem" > 0
      GROUP BY 1
    ),
    lp AS (
      SELECT "supplierId", MAX("paidAt") AS "last" FROM "supplier_payments"
      WHERE "companyId" = ${auth.companyId}::uuid AND "cancelledAt" IS NULL GROUP BY 1
    )
    SELECT s."name", s."phone", s."paymentTerms", s."balance", inv."invoices", inv."open", inv."overdue", inv."oldestDue", lp."last" AS "lastPayment"
    FROM "suppliers" s
    LEFT JOIN inv ON inv."supplierId" = s."id"
    LEFT JOIN lp ON lp."supplierId" = s."id"
    WHERE s."companyId" = ${auth.companyId}::uuid AND s."balance" > 0
      ${query.etat === "en_retard" ? Prisma.sql`AND COALESCE(inv."overdue", 0) > 0` : Prisma.empty}
    ORDER BY COALESCE(inv."overdue", 0) DESC, s."balance" DESC, s."name" ASC
    LIMIT ${REPORT_MAX_ROWS + 1}`;
  const truncated = rows.length > REPORT_MAX_ROWS;

  const t = { balance: 0, overdue: 0, notDue: 0, other: 0 };
  let lateCount = 0;
  const lines = rows.slice(0, REPORT_MAX_ROWS).map((r): Record<string, ReportCell> => {
    const balance = n(r.balance);
    const open = n(r.open);
    const overdue = n(r.overdue);
    if (overdue > 0) lateCount++;
    // Sans facture : solde de départ, ou retour au fournisseur avant facturation.
    const line = { balance, overdue, notDue: open - overdue, other: balance - open };
    for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += line[k];
    return {
      supplier: r.name,
      phone: r.phone,
      terms: r.paymentTerms,
      invoices: n(r.invoices),
      ...line,
      oldestDue: iso(r.oldestDue),
      lastPayment: iso(r.lastPayment),
    };
  });

  return {
    filters: [
      { label: "Situation au", value: today.toLocaleDateString("fr-FR", { timeZone: "UTC" }) },
      { label: "Fournisseurs", value: PAYABLES_FILTERS[query.etat] },
    ],
    summary: [
      { label: "Fournisseurs à payer", value: lines.length, type: "count" },
      { label: "Total des dettes", value: t.balance, type: "money" },
      { label: "Échu (à payer déjà)", value: t.overdue, type: "money" },
      { label: "Fournisseurs en retard", value: lateCount, type: "count" },
    ],
    columns: [
      { key: "supplier", header: "Fournisseur", type: "text", width: 2 },
      { key: "phone", header: "Téléphone", type: "text" },
      { key: "terms", header: "Conditions", type: "text" },
      { key: "balance", header: "Dette", type: "money" },
      { key: "invoices", header: "Factures non soldées", type: "count" },
      { key: "overdue", header: "Échu", type: "money" },
      { key: "notDue", header: "À échoir", type: "money" },
      { key: "other", header: "Sans facture", type: "money" },
      { key: "oldestDue", header: "Plus ancienne échéance", type: "date" },
      { key: "lastPayment", header: "Dernier règlement", type: "date" },
    ],
    rows: lines,
    totals: t,
    truncated,
    emptyMessage: "Aucune dette envers les fournisseurs.",
  };
}

// ---------------------------------------------------------------------------
// Performances des employés
// ---------------------------------------------------------------------------

/**
 * Sur la période : ventes faites (hors annulées ; chiffre d'affaires net des retours sur ces ventes),
 * remises accordées, ventes annulées par l'employé, prestations qui lui étaient attribuées et livrées,
 * argent encaissé, et écarts des caisses qu'il a ouvertes.
 */
export async function employeePerformanceReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = employeePerformanceReportSchema.parse(rawQuery);
  const period = reportPeriod(query.from, query.to);
  const { gte, lt } = period;
  const company = auth.companyId;

  const [users, sales, cancels, services, collected, cash] = await Promise.all([
    prisma.user.findMany({ where: { companyId: company }, select: { id: true, fullName: true } }),
    prisma.$queryRaw<{ uid: string; count: bigint; revenue: bigint | null; discount: bigint | null }[]>`
      SELECT "sellerId" AS "uid", COUNT(*)::bigint AS "count", SUM("total" - "returnedAmount")::bigint AS "revenue", SUM("discountTotal")::bigint AS "discount"
      FROM "sales" WHERE "companyId" = ${company}::uuid AND "status" <> 'CANCELLED' AND "createdAt" >= ${gte} AND "createdAt" < ${lt}
      GROUP BY 1`,
    prisma.$queryRaw<{ uid: string; count: bigint }[]>`
      SELECT "cancelledById" AS "uid", COUNT(*)::bigint AS "count" FROM "sales"
      WHERE "companyId" = ${company}::uuid AND "cancelledById" IS NOT NULL AND "cancelledAt" >= ${gte} AND "cancelledAt" < ${lt}
      GROUP BY 1`,
    prisma.$queryRaw<{ uid: string; count: bigint; total: bigint | null }[]>`
      SELECT "assignedToId" AS "uid", COUNT(*)::bigint AS "count", SUM("total")::bigint AS "total" FROM "service_orders"
      WHERE "companyId" = ${company}::uuid AND "assignedToId" IS NOT NULL AND "status" = 'DELIVERED' AND "deliveredAt" >= ${gte} AND "deliveredAt" < ${lt}
      GROUP BY 1`,
    prisma.$queryRaw<{ uid: string; total: bigint | null }[]>`
      SELECT "receivedById" AS "uid", SUM("amount")::bigint AS "total" FROM "payments"
      WHERE "companyId" = ${company}::uuid AND "cancelledAt" IS NULL AND "createdAt" >= ${gte} AND "createdAt" < ${lt}
      GROUP BY 1`,
    prisma.$queryRaw<{ uid: string; sessions: bigint; difference: bigint | null }[]>`
      SELECT s."openedById" AS "uid", COUNT(DISTINCT s."id")::bigint AS "sessions", SUM(k."difference")::bigint AS "difference"
      FROM "cash_sessions" s
      JOIN "cash_registers" r ON r."id" = s."cashRegisterId"
      JOIN "branches" b ON b."id" = r."branchId"
      LEFT JOIN "cash_session_counts" k ON k."cashSessionId" = s."id"
      WHERE b."companyId" = ${company}::uuid AND s."status" IN ('CLOSED', 'VALIDATED') AND s."closedAt" >= ${gte} AND s."closedAt" < ${lt}
      GROUP BY 1`,
  ]);
  const by = <T extends { uid: string }>(list: T[]) => new Map(list.map((x) => [x.uid, x]));
  const [s, c, sv, p, k] = [by(sales), by(cancels), by(services), by(collected), by(cash)];

  const t = { sales: 0, revenue: 0, discount: 0, cancelled: 0, services: 0, servicesTotal: 0, collected: 0, sessions: 0, cashDifference: 0 };
  const lines = users
    .map((u) => {
      const line = {
        sales: n(s.get(u.id)?.count),
        revenue: n(s.get(u.id)?.revenue),
        discount: n(s.get(u.id)?.discount),
        cancelled: n(c.get(u.id)?.count),
        services: n(sv.get(u.id)?.count),
        servicesTotal: n(sv.get(u.id)?.total),
        collected: n(p.get(u.id)?.total),
        sessions: n(k.get(u.id)?.sessions),
        cashDifference: n(k.get(u.id)?.difference),
      };
      return { name: u.fullName, line };
    })
    // Seulement les employés qui ont une activité sur la période.
    .filter(({ line }) => Object.values(line).some((v) => v !== 0))
    .sort((a, b) => b.line.revenue + b.line.servicesTotal - (a.line.revenue + a.line.servicesTotal) || a.name.localeCompare(b.name, "fr"))
    .map(({ name, line }): Record<string, ReportCell> => {
      for (const key of Object.keys(t) as (keyof typeof t)[]) t[key] += line[key];
      return { employee: name, ...line, average: line.sales ? Math.round(line.revenue / line.sales) : 0 };
    });

  return {
    filters: [{ label: "Période", value: period.label }],
    summary: [
      { label: "Employés actifs sur la période", value: lines.length, type: "count" },
      { label: "Chiffre d'affaires des ventes", value: t.revenue, type: "money" },
      { label: "Remises accordées", value: t.discount, type: "money" },
      { label: "Ventes annulées", value: t.cancelled, type: "count" },
      { label: "Prestations livrées", value: t.services, type: "count" },
      { label: "Écarts de caisse", value: t.cashDifference, type: "money" },
    ],
    columns: [
      { key: "employee", header: "Employé", type: "text", width: 2 },
      { key: "sales", header: "Ventes", type: "count" },
      { key: "revenue", header: "Chiffre d'affaires", type: "money" },
      { key: "average", header: "Panier moyen", type: "money" },
      { key: "discount", header: "Remises", type: "money" },
      { key: "cancelled", header: "Annulations", type: "count" },
      { key: "services", header: "Prestations livrées", type: "count" },
      { key: "servicesTotal", header: "Montant prestations", type: "money" },
      { key: "collected", header: "Encaissé", type: "money" },
      { key: "sessions", header: "Caisses tenues", type: "count" },
      { key: "cashDifference", header: "Écart de caisse", type: "money" },
    ],
    rows: lines,
    totals: { ...t, average: t.sales ? Math.round(t.revenue / t.sales) : 0 },
    truncated: false,
    emptyMessage: "Aucune activité des employés sur cette période.",
  };
}
