import { DASHBOARD_PERIOD_LABELS, dashboardQuerySchema, type DashboardChart, type DashboardPeriod } from "@micka/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";
import { flowsSql, getTreasury } from "../finance/treasury.service.js";

/**
 * Tableau de bord (section 4.1). Tout est recalculé à partir des opérations elles-mêmes, comme la
 * trésorerie : les chiffres sont toujours cohérents avec les ventes, le stock et les finances.
 * Chaque bloc n'est renvoyé qu'avec la permission correspondante ; « ses données » (portée own)
 * limite les ventes à celles du vendeur et les prestations à celles qui le concernent.
 *
 * - Chiffre d'affaires = ventes non annulées de la période − retours de la période
 *   + prestations livrées sur la période (hors celles déjà vendues au comptoir).
 * - Bénéfice estimé = (ventes − coût d'achat des articles vendus, retours déduits)
 *   + prestations livrées − dépenses payées.
 * - Recettes = argent réellement encaissé (ventes, règlements clients, prestations) − remboursements.
 *
 * Fuseau Africa/Conakry = UTC : les journées sont des journées UTC.
 */

const DAY = 86_400_000;
const n = (v: bigint | number | Prisma.Decimal | null | undefined) => Math.round(Number(v ?? 0));
const ymd = (d: Date) => d.toISOString().slice(0, 10);

function periodRange(period: DashboardPeriod, now: Date) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const start = {
    jour: today,
    "7j": today - 6 * DAY,
    "30j": today - 29 * DAY,
    mois: Date.UTC(y, m, 1),
    "12m": Date.UTC(y, m - 11, 1),
  }[period];
  return { start: new Date(start), end: new Date(today + DAY), today: new Date(today) };
}

/** Plage et découpage des graphiques : un point par jour (7 ou 30 jours) ou par mois (12 mois). */
function chartBuckets(chart: DashboardChart, now: Date) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (chart === "12m") {
    const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1)));
    return { unit: "month" as const, buckets: months, start: months[0]!, end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)) };
  }
  const days = chart === "7j" ? 7 : 30;
  const buckets = Array.from({ length: days }, (_, i) => new Date(today - (days - 1 - i) * DAY));
  return { unit: "day" as const, buckets, start: buckets[0]!, end: new Date(today + DAY) };
}

export async function getDashboard(auth: AuthContext, rawQuery: unknown) {
  const query = dashboardQuerySchema.parse(rawQuery);
  const now = new Date();
  const { start, end, today } = periodRange(query.periode, now);
  const can = (code: Parameters<AuthContext["permissions"]["has"]>[0]) => auth.permissions.has(code);
  const company = Prisma.sql`${auth.companyId}::uuid`;

  // Portées « ses données ».
  const ownSales = auth.scopes.get("sales.view") === "own";
  const ownServices = auth.scopes.get("services.view") === "own";
  const sellerFilter = ownSales ? Prisma.sql`AND s."sellerId" = ${auth.userId}::uuid` : Prisma.empty;
  const serviceFilter = ownServices ? Prisma.sql`AND (o."assignedToId" = ${auth.userId}::uuid OR o."createdById" = ${auth.userId}::uuid)` : Prisma.empty;

  const showSales = can("sales.view");
  const showServices = can("services.view");
  const showFinance = can("finance.view");
  const showProfit = can("reports.view");

  // --- Ventes, retours, prestations livrées (période) ------------------------
  async function salesFigures(from: Date, to: Date) {
    const [[s], [r], [c]] = await Promise.all([
      prisma.$queryRaw<{ count: bigint; total: bigint | null; cost: bigint | null }[]>`
        SELECT COUNT(*)::bigint AS "count", SUM(s."total")::bigint AS "total", SUM(s."costTotal")::bigint AS "cost"
        FROM "sales" s WHERE s."companyId" = ${company} AND s."status" <> 'CANCELLED'
          AND s."createdAt" >= ${from} AND s."createdAt" < ${to} ${sellerFilter}`,
      prisma.$queryRaw<{ total: bigint | null }[]>`
        SELECT SUM(r."refundAmount" + r."creditAmount")::bigint AS "total"
        FROM "sale_returns" r JOIN "sales" s ON s."id" = r."saleId"
        WHERE r."companyId" = ${company} AND r."createdAt" >= ${from} AND r."createdAt" < ${to} ${sellerFilter}`,
      prisma.$queryRaw<{ cost: Prisma.Decimal | null }[]>`
        SELECT SUM(ri."quantity" * si."unitCost") AS "cost"
        FROM "sale_return_items" ri JOIN "sale_returns" r ON r."id" = ri."saleReturnId"
        JOIN "sale_items" si ON si."id" = ri."saleItemId" JOIN "sales" s ON s."id" = r."saleId"
        WHERE r."companyId" = ${company} AND r."createdAt" >= ${from} AND r."createdAt" < ${to} ${sellerFilter}`,
    ]);
    return { count: n(s?.count), gross: n(s?.total), cost: n(s?.cost) - n(c?.cost), returns: n(r?.total) };
  }
  async function deliveredServices(from: Date, to: Date) {
    const [row] = await prisma.$queryRaw<{ count: bigint; total: bigint | null }[]>`
      SELECT COUNT(*)::bigint AS "count", SUM(o."total")::bigint AS "total" FROM "service_orders" o
      WHERE o."companyId" = ${company} AND o."status" = 'DELIVERED' AND o."saleItemId" IS NULL
        AND o."deliveredAt" >= ${from} AND o."deliveredAt" < ${to} ${serviceFilter}`;
    return { count: n(row?.count), total: n(row?.total) };
  }
  async function flowTotals(from: Date, to: Date) {
    const rows = await prisma.$queryRaw<{ kind: string; total: bigint | null }[]>`
      SELECT f."kind", SUM(f."amount")::bigint AS "total" FROM (${flowsSql(auth.companyId)}) f
      WHERE f."at" >= ${from} AND f."at" < ${to} AND f."kind" IN ('sale', 'customer_payment', 'service', 'refund', 'expense')
      GROUP BY f."kind"`;
    const by = new Map(rows.map((r) => [r.kind, n(r.total)]));
    return {
      received: (by.get("sale") ?? 0) + (by.get("customer_payment") ?? 0) + (by.get("service") ?? 0) + (by.get("refund") ?? 0),
      expenses: -(by.get("expense") ?? 0),
    };
  }

  const [sales, services, flows] = await Promise.all([
    showSales || showProfit ? salesFigures(start, end) : null,
    showServices || showProfit ? deliveredServices(start, end) : null,
    showFinance || showProfit ? flowTotals(start, end) : null,
  ]);

  const result: Record<string, unknown> = {
    period: { key: query.periode, label: DASHBOARD_PERIOD_LABELS[query.periode], from: ymd(start), to: ymd(today) },
  };

  if (showSales || showServices) {
    const salesNet = showSales && sales ? sales.gross - sales.returns : 0;
    const servicesTotal = showServices && services ? services.total : 0;
    result.revenue = {
      total: salesNet + servicesTotal,
      ...(showSales && sales && { sales: salesNet, salesCount: sales.count, returns: sales.returns }),
      ...(showServices && services && { services: servicesTotal, servicesCount: services.count }),
      ownOnly: (showSales && ownSales) || (showServices && ownServices),
    };
  }
  if (showProfit && sales && services && flows) {
    const margin = sales.gross - sales.returns - sales.cost;
    result.profit = { salesMargin: margin, services: services.total, expenses: flows.expenses, estimate: margin + services.total - flows.expenses };
  }
  if (showFinance && flows) result.cash = { received: flows.received, expenses: flows.expenses };

  // --- Clients, stock, prestations, soldes, créances, dettes, alertes ---------
  const alerts: { key: string; count: number; amount?: number }[] = [];
  const tasks: Promise<void>[] = [];

  if (can("customers.view")) {
    tasks.push(
      (async () => {
        const [[c], [d]] = await Promise.all([
          prisma.$queryRaw<{ total: bigint; created: bigint }[]>`
            SELECT COUNT(*)::bigint AS "total", COUNT(*) FILTER (WHERE "createdAt" >= ${start} AND "createdAt" < ${end})::bigint AS "created"
            FROM "customers" WHERE "companyId" = ${company} AND "archivedAt" IS NULL`,
          prisma.$queryRaw<{ total: bigint | null; count: bigint; over: bigint; overAmount: bigint | null }[]>`
            SELECT SUM("balance")::bigint AS "total", COUNT(*)::bigint AS "count",
              COUNT(*) FILTER (WHERE "balance" > "creditLimit")::bigint AS "over",
              SUM("balance" - "creditLimit") FILTER (WHERE "balance" > "creditLimit")::bigint AS "overAmount"
            FROM "customers" WHERE "companyId" = ${company} AND "balance" > 0`,
        ]);
        result.customers = { total: n(c?.total), new: n(c?.created) };
        result.receivables = { total: n(d?.total), customers: n(d?.count) };
        if (n(d?.over)) alerts.push({ key: "credit_exceeded", count: n(d?.over), amount: n(d?.overAmount) });
      })(),
    );
  }

  if (can("stock.view") || can("products.view")) {
    tasks.push(
      (async () => {
        const [[v], [a]] = await Promise.all([
          can("stock.view")
            ? prisma.$queryRaw<{ value: Prisma.Decimal | null; products: bigint }[]>`
                SELECT SUM(ps."quantity" * ps."averageCost") AS "value", COUNT(DISTINCT ps."productId")::bigint AS "products"
                FROM "product_stocks" ps JOIN "products" p ON p."id" = ps."productId"
                WHERE p."companyId" = ${company} AND p."trackStock" AND p."archivedAt" IS NULL AND ps."quantity" > 0`
            : Promise.resolve([undefined]),
          prisma.$queryRaw<{ low: bigint; out: bigint }[]>`
            SELECT COUNT(*) FILTER (WHERE q > 0 AND q <= t)::bigint AS "low", COUNT(*) FILTER (WHERE q <= 0)::bigint AS "out"
            FROM (SELECT p."alertThreshold" AS t, COALESCE(SUM(ps."quantity"), 0) AS q
                  FROM "products" p LEFT JOIN "product_stocks" ps ON ps."productId" = p."id"
                  WHERE p."companyId" = ${company} AND p."trackStock" AND p."archivedAt" IS NULL
                  GROUP BY p."id") x`,
        ]);
        if (v) result.stock = { value: n(v.value), products: n(v.products) };
        if (n(a?.out)) alerts.push({ key: "stock_out", count: n(a?.out) });
        if (n(a?.low)) alerts.push({ key: "stock_low", count: n(a?.low) });
      })(),
    );
  }

  if (showServices) {
    tasks.push(
      (async () => {
        const [row] = await prisma.$queryRaw<{ pending: bigint; inProgress: bigint; done: bigint; late: bigint }[]>`
          SELECT COUNT(*) FILTER (WHERE o."status" = 'PENDING')::bigint AS "pending",
            COUNT(*) FILTER (WHERE o."status" = 'IN_PROGRESS')::bigint AS "inProgress",
            COUNT(*) FILTER (WHERE o."status" = 'DONE')::bigint AS "done",
            COUNT(*) FILTER (WHERE o."dueAt" < ${today})::bigint AS "late"
          FROM "service_orders" o
          WHERE o."companyId" = ${company} AND o."status" IN ('PENDING', 'IN_PROGRESS', 'DONE') ${serviceFilter}`;
        result.services = { pending: n(row?.pending), inProgress: n(row?.inProgress), done: n(row?.done), late: n(row?.late) };
        if (n(row?.late)) alerts.push({ key: "services_late", count: n(row?.late) });
      })(),
    );
  }

  if (showFinance) {
    tasks.push(
      (async () => {
        const t = await getTreasury(auth, { from: ymd(start), to: ymd(today) });
        result.balances = {
          total: t.totals.balance,
          methods: t.methods.map((m) => ({ id: m.paymentMethodId, name: m.name, kind: m.kind, balance: m.balance, received: m.received })),
        };
      })(),
    );
  }

  if (can("suppliers.view") || can("purchases.view")) {
    tasks.push(
      (async () => {
        const [[d], [o]] = await Promise.all([
          prisma.$queryRaw<{ total: bigint | null; count: bigint }[]>`
            SELECT SUM("balance")::bigint AS "total", COUNT(*)::bigint AS "count" FROM "suppliers" WHERE "companyId" = ${company} AND "balance" > 0`,
          can("purchases.view")
            ? prisma.$queryRaw<{ count: bigint; due: bigint | null }[]>`
                SELECT COUNT(*)::bigint AS "count", SUM("amount" - "returnedAmount" - "paidAmount")::bigint AS "due" FROM "supplier_invoices"
                WHERE "companyId" = ${company} AND "cancelledAt" IS NULL AND "status" IN ('UNPAID', 'PARTIAL') AND "dueDate" < ${today}`
            : Promise.resolve([undefined]),
        ]);
        result.payables = { total: n(d?.total), suppliers: n(d?.count), ...(o && { overdueCount: n(o.count), overdueAmount: n(o.due) }) };
        if (o && n(o.count)) alerts.push({ key: "invoices_overdue", count: n(o.count), amount: n(o.due) });
      })(),
    );
  }

  if (can("finance.expense_validate")) {
    tasks.push(
      (async () => {
        const agg = await prisma.expense.aggregate({ where: { companyId: auth.companyId, status: "PENDING_APPROVAL" }, _count: true, _sum: { amount: true } });
        if (agg._count) alerts.push({ key: "expenses_pending", count: agg._count, amount: n(agg._sum.amount) });
      })(),
    );
  }

  // Clôtures à compter ou à valider : l'administrateur seul s'en charge.
  if (auth.isSystemAdmin) {
    tasks.push(
      (async () => {
        const count = await prisma.cashSession.count({ where: { status: "CLOSED", cashRegister: { branch: { companyId: auth.companyId } } } });
        if (count) alerts.push({ key: "cash_to_validate", count });
      })(),
    );
  }

  // --- Graphique d'évolution -------------------------------------------------
  tasks.push(
    (async () => {
      const { unit, buckets, start: from, end: to } = chartBuckets(query.graphique, now);
      const series = new Map(buckets.map((b) => [b.getTime(), { revenue: 0, expenses: 0 }]));
      const add = (rows: { b: Date; v: bigint | null }[], key: "revenue" | "expenses", sign = 1) => {
        for (const r of rows) {
          const point = series.get(new Date(r.b).getTime());
          if (point) point[key] += sign * n(r.v);
        }
      };
      const jobs: Promise<void>[] = [];
      if (showSales) {
        jobs.push(
          prisma.$queryRaw<{ b: Date; v: bigint | null }[]>`
            SELECT date_trunc(${unit}, s."createdAt") AS "b", SUM(s."total")::bigint AS "v" FROM "sales" s
            WHERE s."companyId" = ${company} AND s."status" <> 'CANCELLED' AND s."createdAt" >= ${from} AND s."createdAt" < ${to} ${sellerFilter}
            GROUP BY 1`.then((rows) => add(rows, "revenue")),
          prisma.$queryRaw<{ b: Date; v: bigint | null }[]>`
            SELECT date_trunc(${unit}, r."createdAt") AS "b", SUM(r."refundAmount" + r."creditAmount")::bigint AS "v"
            FROM "sale_returns" r JOIN "sales" s ON s."id" = r."saleId"
            WHERE r."companyId" = ${company} AND r."createdAt" >= ${from} AND r."createdAt" < ${to} ${sellerFilter}
            GROUP BY 1`.then((rows) => add(rows, "revenue", -1)),
        );
      }
      if (showServices) {
        jobs.push(
          prisma.$queryRaw<{ b: Date; v: bigint | null }[]>`
            SELECT date_trunc(${unit}, o."deliveredAt") AS "b", SUM(o."total")::bigint AS "v" FROM "service_orders" o
            WHERE o."companyId" = ${company} AND o."status" = 'DELIVERED' AND o."saleItemId" IS NULL
              AND o."deliveredAt" >= ${from} AND o."deliveredAt" < ${to} ${serviceFilter}
            GROUP BY 1`.then((rows) => add(rows, "revenue")),
        );
      }
      if (showFinance) {
        jobs.push(
          prisma.$queryRaw<{ b: Date; v: bigint | null }[]>`
            SELECT date_trunc(${unit}, f."at") AS "b", -SUM(f."amount")::bigint AS "v" FROM (${flowsSql(auth.companyId)}) f
            WHERE f."kind" = 'expense' AND f."at" >= ${from} AND f."at" < ${to}
            GROUP BY 1`.then((rows) => add(rows, "expenses")),
        );
      }
      await Promise.all(jobs);
      result.chart = {
        range: query.graphique,
        unit,
        revenue: showSales || showServices,
        expenses: showFinance,
        points: buckets.map((b) => ({ date: ymd(b), ...series.get(b.getTime())! })),
      };
    })(),
  );

  await Promise.all(tasks);
  const order = ["stock_out", "cash_to_validate", "expenses_pending", "invoices_overdue", "services_late", "credit_exceeded", "stock_low"];
  result.alerts = alerts.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return result;
}

// ---------------------------------------------------------------------------
// Mon activité (application mobile) : chiffres personnels de l'utilisateur connecté
// ---------------------------------------------------------------------------

export type MyPeriod = "jour" | "mois" | "annee";
export interface MyActivityFigures {
  revenue: { total: number; sales: number; salesCount: number; services: number; servicesCount: number };
  expenses: { total: number; count: number; pending: number; pendingCount: number };
}

/**
 * Chiffres de l'utilisateur connecté pour aujourd'hui, le mois civil et l'année civile en cours.
 * Même règle que le rapport « Performances des employés » :
 * - ventes : celles dont il est le vendeur (non annulées), retours déduits ;
 * - prestations : celles qui lui sont attribuées, livrées sur la période (hors celles vendues au comptoir) ;
 * - dépenses : celles qu'il a enregistrées, validées (les rejetées et annulées ne comptent pas),
 *   celles en attente de validation étant données à part. Date retenue : date de la dépense.
 * Aucune permission requise : chacun ne voit que ses propres chiffres.
 */
export async function getMyActivity(auth: AuthContext, now = new Date()): Promise<Record<MyPeriod, MyActivityFigures>> {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const year = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const end = new Date(today.getTime() + DAY);
  const company = Prisma.sql`${auth.companyId}::uuid`;
  const me = Prisma.sql`${auth.userId}::uuid`;

  /** Somme et nombre pour chacune des trois périodes (la plus large, l'année, borne la requête). */
  const per = (column: Prisma.Sql, date: Prisma.Sql) => Prisma.sql`
    COUNT(*) FILTER (WHERE ${date} >= ${today})::bigint AS "dCount", SUM(${column}) FILTER (WHERE ${date} >= ${today})::bigint AS "dSum",
    COUNT(*) FILTER (WHERE ${date} >= ${month})::bigint AS "mCount", SUM(${column}) FILTER (WHERE ${date} >= ${month})::bigint AS "mSum",
    COUNT(*)::bigint AS "yCount", SUM(${column})::bigint AS "ySum"`;
  type Row = { dCount: bigint; dSum: bigint | null; mCount: bigint; mSum: bigint | null; yCount: bigint; ySum: bigint | null };

  const [[sales], [services], [approved], [pending]] = await Promise.all([
    prisma.$queryRaw<Row[]>`
      SELECT ${per(Prisma.sql`s."total" - s."returnedAmount"`, Prisma.sql`s."createdAt"`)} FROM "sales" s
      WHERE s."companyId" = ${company} AND s."sellerId" = ${me} AND s."status" <> 'CANCELLED'
        AND s."createdAt" >= ${year} AND s."createdAt" < ${end}`,
    prisma.$queryRaw<Row[]>`
      SELECT ${per(Prisma.sql`o."total"`, Prisma.sql`o."deliveredAt"`)} FROM "service_orders" o
      WHERE o."companyId" = ${company} AND o."assignedToId" = ${me} AND o."status" = 'DELIVERED' AND o."saleItemId" IS NULL
        AND o."deliveredAt" >= ${year} AND o."deliveredAt" < ${end}`,
    prisma.$queryRaw<Row[]>`
      SELECT ${per(Prisma.sql`e."amount"`, Prisma.sql`e."expenseDate"`)} FROM "expenses" e
      WHERE e."companyId" = ${company} AND e."createdById" = ${me} AND e."status" = 'APPROVED'
        AND e."expenseDate" >= ${year} AND e."expenseDate" < ${end}`,
    prisma.$queryRaw<Row[]>`
      SELECT ${per(Prisma.sql`e."amount"`, Prisma.sql`e."expenseDate"`)} FROM "expenses" e
      WHERE e."companyId" = ${company} AND e."createdById" = ${me} AND e."status" = 'PENDING_APPROVAL'
        AND e."expenseDate" >= ${year} AND e."expenseDate" < ${end}`,
  ]);

  const pick = (r: Row | undefined, p: "d" | "m" | "y") => ({ sum: n(r?.[`${p}Sum`]), count: n(r?.[`${p}Count`]) });
  const figures = (p: "d" | "m" | "y"): MyActivityFigures => {
    const s = pick(sales, p);
    const o = pick(services, p);
    const a = pick(approved, p);
    const w = pick(pending, p);
    return {
      revenue: { total: s.sum + o.sum, sales: s.sum, salesCount: s.count, services: o.sum, servicesCount: o.count },
      expenses: { total: a.sum, count: a.count, pending: w.sum, pendingCount: w.count },
    };
  };
  return { jour: figures("d"), mois: figures("m"), annee: figures("y") };
}
