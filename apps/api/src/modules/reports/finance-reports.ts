import {
  CASH_CLOSING_FILTERS,
  REPORT_MAX_ROWS,
  cashClosingsReportSchema,
  incomeExpenseReportSchema,
  paymentMethodsReportSchema,
  type ReportCell,
} from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";
import { flowsSql } from "../finance/treasury.service.js";
import { reportPeriod } from "./report-period.js";
import type { ReportBody } from "./reports.service.js";

/**
 * Rapports des finances. Mêmes chiffres que l'écran Trésorerie : chaque opération compte à la date où
 * l'argent a bougé (paiement reçu, dépense payée, règlement, transfert, écart de caisse validé), les
 * opérations annulées sont retirées.
 */

const n = (v: unknown) => Number(v ?? 0);

const methodsOf = (companyId: string) =>
  prisma.paymentMethod.findMany({ where: { companyId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, isActive: true } });

// ---------------------------------------------------------------------------
// Recettes et dépenses
// ---------------------------------------------------------------------------

const INCOME = [
  ["sale", "Ventes"],
  ["customer_payment", "Règlements de créances clients"],
  ["service", "Prestations (acomptes et soldes)"],
  ["refund", "Remboursements aux clients"],
] as const;

export async function incomeExpenseReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = incomeExpenseReportSchema.parse(rawQuery);
  const period = reportPeriod(query.from, query.to);

  const [flows, expenses, pending] = await Promise.all([
    prisma.$queryRaw<{ kind: string; count: bigint; total: bigint | null }[]>`
      SELECT f."kind", COUNT(*)::bigint AS "count", SUM(f."amount")::bigint AS "total" FROM (${flowsSql(auth.companyId)}) f
      WHERE f."at" >= ${period.gte} AND f."at" < ${period.lt} AND f."kind" IN ('sale', 'customer_payment', 'service', 'refund', 'supplier_payment')
      GROUP BY f."kind"`,
    // Mêmes dépenses que la trésorerie : validées, payées sur la période, non annulées.
    prisma.$queryRaw<{ category: string; count: bigint; total: bigint }[]>`
      SELECT c."name" AS "category", COUNT(*)::bigint AS "count", SUM(e."amount")::bigint AS "total"
      FROM "expenses" e JOIN "expense_categories" c ON c."id" = e."categoryId"
      WHERE e."companyId" = ${auth.companyId}::uuid AND e."status" = 'APPROVED' AND e."cancelledAt" IS NULL
        AND e."paidAt" >= ${period.gte} AND e."paidAt" < ${period.lt}
      GROUP BY c."name"
      ORDER BY 3 DESC, 1 ASC`,
    prisma.expense.aggregate({ where: { companyId: auth.companyId, status: "PENDING_APPROVAL" }, _count: true, _sum: { amount: true } }),
  ]);
  const flow = (kind: string) => flows.find((f) => f.kind === kind);

  const rows: Record<string, ReportCell>[] = [];
  let income = 0;
  for (const [kind, label] of INCOME) {
    const f = flow(kind);
    const amount = n(f?.total);
    income += amount;
    rows.push({ nature: "Recette", label, count: n(f?.count), income: amount, expense: null });
  }
  const suppliers = -n(flow("supplier_payment")?.total);
  rows.push({ nature: "Dépense", label: "Règlements fournisseurs", count: n(flow("supplier_payment")?.count), income: null, expense: suppliers });
  let operating = 0;
  for (const e of expenses) {
    operating += n(e.total);
    rows.push({ nature: "Dépense", label: `Dépenses : ${e.category}`, count: n(e.count), income: null, expense: n(e.total) });
  }
  const expense = suppliers + operating;

  return {
    filters: [{ label: "Période", value: period.label }],
    summary: [
      { label: "Recettes (remboursements déduits)", value: income, type: "money" },
      { label: "Dépenses", value: expense, type: "money" },
      { label: "dont règlements fournisseurs", value: suppliers, type: "money" },
      { label: "dont dépenses de fonctionnement", value: operating, type: "money" },
      { label: "Résultat de trésorerie", value: income - expense, type: "money" },
      ...(pending._count > 0 ? [{ label: `Dépenses à valider (${pending._count}), non comptées`, value: n(pending._sum.amount), type: "money" as const }] : []),
    ],
    columns: [
      { key: "nature", header: "Nature", type: "text" },
      { key: "label", header: "Poste", type: "text", width: 3 },
      { key: "count", header: "Opérations", type: "count" },
      { key: "income", header: "Recettes", type: "money" },
      { key: "expense", header: "Dépenses", type: "money" },
    ],
    rows,
    totals: { label: "Résultat : recettes − dépenses", income, expense },
    truncated: false,
    emptyMessage: "Aucune recette ni dépense sur cette période.",
  };
}

// ---------------------------------------------------------------------------
// État par mode de paiement
// ---------------------------------------------------------------------------

export async function paymentMethodsReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = paymentMethodsReportSchema.parse(rawQuery);
  const period = reportPeriod(query.from, query.to);

  const [methods, before, during] = await Promise.all([
    methodsOf(auth.companyId),
    prisma.$queryRaw<{ methodId: string; total: bigint }[]>`
      SELECT f."methodId", SUM(f."amount")::bigint AS "total" FROM (${flowsSql(auth.companyId)}) f
      WHERE f."at" < ${period.gte} GROUP BY f."methodId"`,
    prisma.$queryRaw<{ methodId: string; received: bigint; paid: bigint; transferIn: bigint; transferOut: bigint; count: bigint }[]>`
      SELECT f."methodId",
        SUM(CASE WHEN f."kind" <> 'transfer_in' AND f."amount" > 0 THEN f."amount" ELSE 0 END)::bigint AS "received",
        SUM(CASE WHEN f."kind" <> 'transfer_out' AND f."amount" < 0 THEN -f."amount" ELSE 0 END)::bigint AS "paid",
        SUM(CASE WHEN f."kind" = 'transfer_in' THEN f."amount" ELSE 0 END)::bigint AS "transferIn",
        SUM(CASE WHEN f."kind" = 'transfer_out' THEN -f."amount" ELSE 0 END)::bigint AS "transferOut",
        COUNT(*)::bigint AS "count"
      FROM (${flowsSql(auth.companyId)}) f
      WHERE f."at" >= ${period.gte} AND f."at" < ${period.lt}
      GROUP BY f."methodId"`,
  ]);
  const opening = new Map(before.map((b) => [b.methodId, n(b.total)]));

  const t = { opening: 0, received: 0, paid: 0, transferIn: 0, transferOut: 0, closing: 0 };
  const rows = methods
    .map((m) => {
      const d = during.find((x) => x.methodId === m.id);
      const line = {
        opening: opening.get(m.id) ?? 0,
        received: n(d?.received),
        paid: n(d?.paid),
        transferIn: n(d?.transferIn),
        transferOut: n(d?.transferOut),
        closing: 0,
      };
      line.closing = line.opening + line.received - line.paid + line.transferIn - line.transferOut;
      return { m, line, count: n(d?.count) };
    })
    // Modes désactivés : seulement s'ils ont un solde ou des opérations sur la période (comme la trésorerie).
    .filter(({ m, line, count }) => m.isActive || line.opening !== 0 || line.closing !== 0 || count > 0)
    .map(({ m, line }): Record<string, ReportCell> => {
      for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += line[k];
      return { method: m.name, ...line };
    });

  return {
    filters: [{ label: "Période", value: period.label }],
    summary: [
      { label: "Solde au début", value: t.opening, type: "money" },
      { label: "Reçu", value: t.received, type: "money" },
      { label: "Sorti", value: t.paid, type: "money" },
      { label: "Solde à la fin", value: t.closing, type: "money" },
    ],
    columns: [
      { key: "method", header: "Mode de paiement", type: "text", width: 2 },
      { key: "opening", header: "Solde au début", type: "money" },
      { key: "received", header: "Reçu", type: "money" },
      { key: "paid", header: "Payé / sorti", type: "money" },
      { key: "transferIn", header: "Transferts reçus", type: "money" },
      { key: "transferOut", header: "Transferts envoyés", type: "money" },
      { key: "closing", header: "Solde à la fin", type: "money" },
    ],
    rows,
    // Les transferts s'annulent dans le total : un mode baisse, l'autre monte.
    totals: t,
    truncated: false,
    emptyMessage: "Aucun mode de paiement.",
  };
}

// ---------------------------------------------------------------------------
// Clôtures de caisse
// ---------------------------------------------------------------------------

export async function cashClosingsReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = cashClosingsReportSchema.parse(rawQuery);
  const period = reportPeriod(query.from, query.to);

  const filters: Record<keyof typeof CASH_CLOSING_FILTERS, Prisma.CashSessionWhereInput> = {
    toutes: {},
    avec_ecart: { counts: { some: { difference: { not: 0n } } } },
    a_valider: { status: "CLOSED", counts: { some: {} } },
    a_compter: { status: "CLOSED", counts: { none: {} } },
    validees: { status: "VALIDATED" },
  };
  const state = filters[query.etat];
  const where: Prisma.CashSessionWhereInput = {
    cashRegister: { branch: { companyId: auth.companyId } },
    status: { in: ["CLOSED", "VALIDATED"] },
    closedAt: { gte: period.gte, lt: period.lt },
    ...state,
  };

  const [sessions, methods] = await Promise.all([
    prisma.cashSession.findMany({
      where,
      orderBy: [{ closedAt: "asc" }, { id: "asc" }],
      take: REPORT_MAX_ROWS + 1,
      include: {
        cashRegister: { select: { name: true } },
        openedBy: { select: { fullName: true } },
        closedBy: { select: { fullName: true } },
        counts: true,
      },
    }),
    methodsOf(auth.companyId),
  ]);
  const kept = sessions.slice(0, REPORT_MAX_ROWS);
  const validators = new Map(
    (await prisma.user.findMany({ where: { id: { in: [...new Set(kept.map((s) => s.validatedById).filter((v): v is string => !!v))] } }, select: { id: true, fullName: true } })).map(
      (u) => [u.id, u.fullName],
    ),
  );
  const order = new Map(methods.map((m, i) => [m.id, i]));
  const methodName = new Map(methods.map((m) => [m.id, m.name]));

  const sum = { expected: 0, declared: 0, difference: 0, shortage: 0, surplus: 0 };
  let withDifference = 0;
  let toValidate = 0;
  let toCount = 0;
  const rows: Record<string, ReportCell>[] = [];
  for (const s of kept) {
    const counted = s.counts.length > 0;
    const stateLabel = s.status === "VALIDATED" ? "Validée" : counted ? "À valider" : "Comptage à faire";
    if (stateLabel === "À valider") toValidate++;
    if (stateLabel === "Comptage à faire") toCount++;
    if (s.counts.some((c) => c.difference !== 0n)) withDifference++;
    const base = {
      closedAt: s.closedAt ? s.closedAt.toISOString() : null,
      register: s.cashRegister.name,
      openedBy: s.openedBy.fullName,
      closedBy: s.autoClosed ? "Automatique (23 h 55)" : (s.closedBy?.fullName ?? "—"),
      state: stateLabel,
      validatedBy: s.validatedById ? (validators.get(s.validatedById) ?? "—") : s.status === "VALIDATED" ? "Sans écart" : "—",
    };
    if (!counted) {
      rows.push({ ...base, method: "—", expected: null, declared: null, difference: null });
      continue;
    }
    // Modes sans mouvement ni montant constaté : omis, sauf s'ils sont tous vides.
    const lines = [...s.counts].sort((a, b) => (order.get(a.paymentMethodId) ?? 99) - (order.get(b.paymentMethodId) ?? 99));
    const useful = lines.filter((c) => c.expectedAmount !== 0n || c.declaredAmount !== 0n);
    for (const c of useful.length ? useful : lines.slice(0, 1)) {
      const expected = n(c.expectedAmount);
      const declared = n(c.declaredAmount);
      const difference = n(c.difference);
      sum.expected += expected;
      sum.declared += declared;
      sum.difference += difference;
      if (difference < 0) sum.shortage -= difference;
      else sum.surplus += difference;
      rows.push({ ...base, method: methodName.get(c.paymentMethodId) ?? "—", expected, declared, difference });
    }
  }

  return {
    filters: [
      { label: "Période", value: period.label },
      { label: "Clôtures", value: CASH_CLOSING_FILTERS[query.etat] },
    ],
    summary: [
      { label: "Clôtures", value: kept.length, type: "count" },
      { label: "Clôtures avec un écart", value: withDifference, type: "count" },
      { label: "Manquants", value: sum.shortage, type: "money" },
      { label: "Surplus", value: sum.surplus, type: "money" },
      { label: "Écart net", value: sum.difference, type: "money" },
      { label: "Écarts à valider", value: toValidate, type: "count" },
      { label: "Comptages à faire", value: toCount, type: "count" },
    ],
    columns: [
      { key: "closedAt", header: "Clôturée le", type: "datetime" },
      { key: "register", header: "Caisse", type: "text" },
      { key: "openedBy", header: "Caissier", type: "text" },
      { key: "closedBy", header: "Clôturée par", type: "text" },
      { key: "method", header: "Mode", type: "text" },
      { key: "expected", header: "Attendu", type: "money" },
      { key: "declared", header: "Constaté", type: "money" },
      { key: "difference", header: "Écart", type: "money" },
      { key: "state", header: "État", type: "text" },
      { key: "validatedBy", header: "Validée par", type: "text" },
    ],
    rows: rows.slice(0, REPORT_MAX_ROWS),
    totals: { expected: sum.expected, declared: sum.declared, difference: sum.difference },
    truncated: sessions.length > REPORT_MAX_ROWS || rows.length > REPORT_MAX_ROWS,
    emptyMessage: "Aucune clôture de caisse sur cette période.",
  };
}
