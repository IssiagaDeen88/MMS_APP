import {
  REPORT_MAX_ROWS,
  SALES_GROUPINGS,
  SALES_ITEM_KINDS,
  SALES_JOURNAL_FILTERS,
  SALE_STATUS_LABELS,
  salesByPeriodReportSchema,
  salesByProductReportSchema,
  salesJournalReportSchema,
  salesPaymentsReportSchema,
  type ReportCell,
  type SaleStatus,
} from "@micka/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { flowsSql } from "../finance/treasury.service.js";
import type { AuthContext } from "../../types/express.js";
import { DAY, frDay, reportPeriod } from "./report-period.js";
import type { ReportBody } from "./reports.service.js";

/**
 * Rapports des ventes. Mêmes règles que le tableau de bord, pour des chiffres identiques partout :
 * - une vente compte à sa date, sauf si elle est annulée ;
 * - un retour (avoir) compte à sa propre date et diminue le chiffre d'affaires de cette période ;
 * - chiffre d'affaires = ventes − retours ; marge = chiffre d'affaires − coût d'achat figé à la vente.
 */

const n = (v: unknown) => Number(v ?? 0);
const round3 = (v: number) => Math.round(v * 1000) / 1000;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------------------
// Ventes par période (jour, semaine, mois)
// ---------------------------------------------------------------------------

const UNIT = { jour: "day", semaine: "week", mois: "month" } as const;

/** Début de chaque tranche entre deux dates (semaines du lundi, mois calendaires ; heure de Conakry = UTC). */
function buckets(grouping: keyof typeof UNIT, gte: Date, lt: Date): Date[] {
  const first = new Date(gte);
  if (grouping === "semaine") first.setUTCDate(first.getUTCDate() - ((first.getUTCDay() + 6) % 7));
  if (grouping === "mois") first.setUTCDate(1);
  const list: Date[] = [];
  for (let d = first; d < lt; ) {
    list.push(new Date(d));
    d = grouping === "mois" ? new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)) : new Date(d.getTime() + (grouping === "semaine" ? 7 : 1) * DAY);
  }
  return list;
}

function bucketLabel(grouping: keyof typeof UNIT, d: Date) {
  if (grouping === "mois") return capitalize(d.toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }));
  if (grouping === "semaine") return `Semaine du ${frDay(d)}`;
  return capitalize(`${d.toLocaleDateString("fr-FR", { weekday: "short", timeZone: "UTC" })} ${frDay(d)}`);
}

export async function salesByPeriodReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = salesByPeriodReportSchema.parse(rawQuery);
  const period = reportPeriod(query.from, query.to);
  const unit = UNIT[query.regroupement];

  const [sales, returns] = await Promise.all([
    prisma.$queryRaw<{ bucket: Date; count: bigint; total: bigint | null; discount: bigint | null; cost: bigint | null }[]>`
      SELECT date_trunc(${unit}, s."createdAt") AS "bucket", COUNT(*)::bigint AS "count", SUM(s."total")::bigint AS "total",
             SUM(s."discountTotal")::bigint AS "discount", SUM(s."costTotal")::bigint AS "cost"
      FROM "sales" s
      WHERE s."companyId" = ${auth.companyId}::uuid AND s."status" <> 'CANCELLED' AND s."createdAt" >= ${period.gte} AND s."createdAt" < ${period.lt}
      GROUP BY 1`,
    prisma.$queryRaw<{ bucket: Date; total: bigint | null; cost: Prisma.Decimal | null }[]>`
      SELECT date_trunc(${unit}, r."createdAt") AS "bucket", SUM(ri."amount")::bigint AS "total", SUM(ri."quantity" * si."unitCost") AS "cost"
      FROM "sale_return_items" ri
      JOIN "sale_returns" r ON r."id" = ri."saleReturnId"
      JOIN "sale_items" si ON si."id" = ri."saleItemId"
      WHERE r."companyId" = ${auth.companyId}::uuid AND r."createdAt" >= ${period.gte} AND r."createdAt" < ${period.lt}
      GROUP BY 1`,
  ]);
  const salesBy = new Map(sales.map((r) => [r.bucket.getTime(), r]));
  const returnsBy = new Map(returns.map((r) => [r.bucket.getTime(), r]));

  const t = { count: 0, gross: 0, discount: 0, returns: 0, net: 0, cost: 0, margin: 0 };
  const rows = buckets(query.regroupement, period.gte, period.lt).map((start): Record<string, ReportCell> => {
    const s = salesBy.get(start.getTime());
    const r = returnsBy.get(start.getTime());
    const count = n(s?.count);
    const gross = n(s?.total);
    const discount = n(s?.discount);
    const returned = n(r?.total);
    const net = gross - returned;
    const cost = n(s?.cost) - Math.round(n(r?.cost));
    const margin = net - cost;
    t.count += count;
    t.gross += gross;
    t.discount += discount;
    t.returns += returned;
    t.net += net;
    t.cost += cost;
    t.margin += margin;
    return { period: bucketLabel(query.regroupement, start), count, gross, discount, returns: returned, net, cost, margin, basket: count ? Math.round(gross / count) : null };
  });

  return {
    filters: [
      { label: "Période", value: period.label },
      { label: "Regroupement", value: SALES_GROUPINGS[query.regroupement] },
    ],
    summary: [
      { label: "Nombre de ventes", value: t.count, type: "count" },
      { label: "Chiffre d'affaires (ventes − retours)", value: t.net, type: "money" },
      { label: "Marge brute", value: t.margin, type: "money" },
      { label: "Panier moyen", value: t.count ? Math.round(t.gross / t.count) : 0, type: "money" },
    ],
    columns: [
      { key: "period", header: query.regroupement === "jour" ? "Jour" : query.regroupement === "semaine" ? "Semaine" : "Mois", type: "text" },
      { key: "count", header: "Nb ventes", type: "count" },
      { key: "gross", header: "Montant des ventes", type: "money" },
      { key: "discount", header: "Remises accordées", type: "money" },
      { key: "returns", header: "Retours", type: "money" },
      { key: "net", header: "Chiffre d'affaires", type: "money" },
      { key: "cost", header: "Coût d'achat", type: "money" },
      { key: "margin", header: "Marge", type: "money" },
      { key: "basket", header: "Panier moyen", type: "money" },
    ],
    rows,
    totals: { count: t.count, gross: t.gross, discount: t.discount, returns: t.returns, net: t.net, cost: t.cost, margin: t.margin, basket: t.count ? Math.round(t.gross / t.count) : null },
    truncated: false,
    emptyMessage: "Aucune vente sur cette période.",
  };
}

// ---------------------------------------------------------------------------
// Ventes par produit (et prestation vendue en caisse)
// ---------------------------------------------------------------------------

interface ItemAggregate {
  key: string;
  kind: "product" | "service" | "other";
  reference: string | null;
  name: string;
  category: string | null;
  parentCategory: string | null;
  unit: string | null;
  quantity: Prisma.Decimal | null;
  amount: bigint | null;
  cost: Prisma.Decimal | null;
}

export async function salesByProductReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = salesByProductReportSchema.parse(rawQuery);
  const period = reportPeriod(query.from, query.to);
  let categoryName: string | null = null;
  if (query.categoryId) {
    const category = await prisma.category.findFirst({ where: { id: query.categoryId, companyId: auth.companyId }, select: { name: true } });
    if (!category) throw new HttpError(400, "INVALID_CATEGORY", "Catégorie introuvable.", [{ champ: "categoryId", message: "Catégorie introuvable." }]);
    categoryName = category.name;
  }
  // Une catégorie de produits exclut les prestations.
  const kind = query.categoryId ? "produits" : query.type;
  const filter = Prisma.sql`
    ${kind === "produits" ? Prisma.sql`AND si."productId" IS NOT NULL` : kind === "prestations" ? Prisma.sql`AND si."serviceId" IS NOT NULL` : Prisma.empty}
    ${query.categoryId ? Prisma.sql`AND (p."categoryId" = ${query.categoryId}::uuid OR c."parentId" = ${query.categoryId}::uuid)` : Prisma.empty}`;

  // Même désignation que la fiche (le nom figé sur la facture sert pour les lignes libres).
  const select = Prisma.sql`
    COALESCE(si."productId"::text, si."serviceId"::text, 'libre:' || si."description") AS "key",
    CASE WHEN si."productId" IS NOT NULL THEN 'product' WHEN si."serviceId" IS NOT NULL THEN 'service' ELSE 'other' END AS "kind",
    MAX(p."reference") AS "reference", COALESCE(MAX(p."name"), MAX(sv."name"), MAX(si."description")) AS "name",
    COALESCE(MAX(c."name"), MAX(sc."name")) AS "category", MAX(parent."name") AS "parentCategory", MAX(u."symbol") AS "unit"`;
  const joins = Prisma.sql`
    LEFT JOIN "products" p ON p."id" = si."productId"
    LEFT JOIN "categories" c ON c."id" = p."categoryId"
    LEFT JOIN "categories" parent ON parent."id" = c."parentId"
    LEFT JOIN "units" u ON u."id" = p."unitId"
    LEFT JOIN "services" sv ON sv."id" = si."serviceId"
    LEFT JOIN "service_categories" sc ON sc."id" = sv."categoryId"`;

  const [sold, returned] = await Promise.all([
    prisma.$queryRaw<ItemAggregate[]>`
      SELECT ${select}, SUM(si."quantity") AS "quantity", SUM(si."lineTotal")::bigint AS "amount", SUM(si."quantity" * si."unitCost") AS "cost"
      FROM "sale_items" si JOIN "sales" s ON s."id" = si."saleId" ${joins}
      WHERE s."companyId" = ${auth.companyId}::uuid AND s."status" <> 'CANCELLED' AND s."createdAt" >= ${period.gte} AND s."createdAt" < ${period.lt} ${filter}
      GROUP BY 1, 2`,
    prisma.$queryRaw<ItemAggregate[]>`
      SELECT ${select}, SUM(ri."quantity") AS "quantity", SUM(ri."amount")::bigint AS "amount", SUM(ri."quantity" * si."unitCost") AS "cost"
      FROM "sale_return_items" ri JOIN "sale_returns" r ON r."id" = ri."saleReturnId" JOIN "sale_items" si ON si."id" = ri."saleItemId" ${joins}
      WHERE r."companyId" = ${auth.companyId}::uuid AND r."createdAt" >= ${period.gte} AND r."createdAt" < ${period.lt} ${filter}
      GROUP BY 1, 2`,
  ]);

  const byKey = new Map<string, { info: ItemAggregate; qty: number; amount: number; cost: number; rQty: number; rAmount: number; rCost: number }>();
  for (const r of sold) byKey.set(r.key, { info: r, qty: n(r.quantity), amount: n(r.amount), cost: n(r.cost), rQty: 0, rAmount: 0, rCost: 0 });
  for (const r of returned) {
    const line = byKey.get(r.key) ?? { info: r, qty: 0, amount: 0, cost: 0, rQty: 0, rAmount: 0, rCost: 0 };
    line.rQty += n(r.quantity);
    line.rAmount += n(r.amount);
    line.rCost += n(r.cost);
    byKey.set(r.key, line);
  }

  const lines = [...byKey.values()]
    .map((l) => {
      const net = l.amount - l.rAmount;
      const cost = Math.round(l.cost - l.rCost);
      return { l, net, cost, margin: net - cost };
    })
    .sort((a, b) => b.net - a.net || a.l.info.name.localeCompare(b.l.info.name, "fr"));
  const truncated = lines.length > REPORT_MAX_ROWS;
  const totals = lines.reduce((t, x) => ({ net: t.net + x.net, cost: t.cost + x.cost, margin: t.margin + x.margin }), { net: 0, cost: 0, margin: 0 });

  return {
    filters: [
      { label: "Période", value: period.label },
      { label: "Articles", value: SALES_ITEM_KINDS[kind] },
      ...(categoryName ? [{ label: "Catégorie", value: categoryName }] : []),
    ],
    summary: [
      { label: "Articles vendus", value: lines.length, type: "count" },
      { label: "Chiffre d'affaires", value: totals.net, type: "money" },
      { label: "Marge brute", value: totals.margin, type: "money" },
    ],
    columns: [
      { key: "kind", header: "Type", type: "text" },
      { key: "reference", header: "Référence", type: "text" },
      { key: "name", header: "Désignation", type: "text", width: 2 },
      { key: "category", header: "Catégorie", type: "text" },
      { key: "unit", header: "Unité", type: "text" },
      { key: "sold", header: "Qté vendue", type: "quantity" },
      { key: "returned", header: "Qté retournée", type: "quantity" },
      { key: "net", header: "Chiffre d'affaires", type: "money" },
      { key: "cost", header: "Coût d'achat", type: "money" },
      { key: "margin", header: "Marge", type: "money" },
    ],
    rows: lines.slice(0, REPORT_MAX_ROWS).map(({ l, net, cost, margin }) => ({
      kind: l.info.kind === "product" ? "Produit" : l.info.kind === "service" ? "Prestation" : "Article libre",
      reference: l.info.reference,
      name: l.info.name,
      category: l.info.category ? (l.info.parentCategory ? `${l.info.parentCategory} › ${l.info.category}` : l.info.category) : null,
      unit: l.info.unit,
      sold: round3(l.qty),
      returned: l.rQty ? round3(l.rQty) : null,
      net,
      cost,
      margin,
    })),
    totals,
    truncated,
    emptyMessage: "Aucun article vendu sur cette période.",
  };
}

// ---------------------------------------------------------------------------
// Encaissements par mode de paiement
// ---------------------------------------------------------------------------

export async function salesPaymentsReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = salesPaymentsReportSchema.parse(rawQuery);
  const period = reportPeriod(query.from, query.to);
  const [methods, flows] = await Promise.all([
    prisma.paymentMethod.findMany({ where: { companyId: auth.companyId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, isActive: true } }),
    prisma.$queryRaw<{ methodId: string; kind: string; count: bigint; total: bigint | null }[]>`
      SELECT f."methodId", f."kind", COUNT(*)::bigint AS "count", SUM(f."amount")::bigint AS "total" FROM (${flowsSql(auth.companyId)}) f
      WHERE f."at" >= ${period.gte} AND f."at" < ${period.lt} AND f."kind" IN ('sale', 'customer_payment', 'service', 'refund')
      GROUP BY f."methodId", f."kind"`,
  ]);
  const get = (methodId: string, kind: string) => flows.find((f) => f.methodId === methodId && f.kind === kind);

  const t = { count: 0, sale: 0, customer_payment: 0, service: 0, refund: 0, total: 0 };
  const rows = methods
    .map((m) => {
      const row = { method: m.name, count: 0, sale: 0, customer_payment: 0, service: 0, refund: 0, total: 0 };
      for (const kind of ["sale", "customer_payment", "service", "refund"] as const) {
        const f = get(m.id, kind);
        row[kind] = n(f?.total);
        row.count += n(f?.count);
      }
      row.total = row.sale + row.customer_payment + row.service + row.refund;
      return { m, row };
    })
    // Modes désactivés : affichés seulement s'ils ont servi sur la période.
    .filter(({ m, row }) => m.isActive || row.count > 0)
    .map(({ row }) => {
      for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += row[k];
      return row as Record<string, ReportCell>;
    });

  return {
    filters: [{ label: "Période", value: period.label }],
    summary: [
      { label: "Total encaissé", value: t.total, type: "money" },
      { label: "Encaissé sur les ventes", value: t.sale, type: "money" },
      { label: "Règlements de créances", value: t.customer_payment, type: "money" },
      { label: "Remboursements", value: -t.refund, type: "money" },
    ],
    columns: [
      { key: "method", header: "Mode de paiement", type: "text", width: 2 },
      { key: "count", header: "Opérations", type: "count" },
      { key: "sale", header: "Ventes", type: "money" },
      { key: "customer_payment", header: "Règlements de créances", type: "money" },
      { key: "service", header: "Prestations", type: "money" },
      { key: "refund", header: "Remboursements", type: "money" },
      { key: "total", header: "Total encaissé", type: "money" },
    ],
    rows,
    totals: { count: t.count, sale: t.sale, customer_payment: t.customer_payment, service: t.service, refund: t.refund, total: t.total },
    truncated: false,
    emptyMessage: "Aucun mode de paiement.",
  };
}

// ---------------------------------------------------------------------------
// Journal des ventes (factures de la période)
// ---------------------------------------------------------------------------

export async function salesJournalReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = salesJournalReportSchema.parse(rawQuery);
  const period = reportPeriod(query.from, query.to);
  const state =
    query.etat === "annulees"
      ? Prisma.sql`AND s."status" = 'CANCELLED'`
      : query.etat === "impayees"
        ? Prisma.sql`AND s."status" <> 'CANCELLED' AND s."total" - s."returnedAmount" - s."paidAmount" > 0`
        : Prisma.sql`AND s."status" <> 'CANCELLED'`;

  const rows = await prisma.$queryRaw<
    {
      createdAt: Date;
      number: string;
      customer: string | null;
      seller: string;
      status: SaleStatus;
      total: bigint;
      discountTotal: bigint;
      returnedAmount: bigint;
      paidAmount: bigint;
      cancelReason: string | null;
      methods: string | null;
    }[]
  >`
    SELECT s."createdAt", s."number", c."name" AS "customer", u."fullName" AS "seller", s."status", s."total", s."discountTotal",
           s."returnedAmount", s."paidAmount", s."cancelReason",
           (SELECT string_agg(DISTINCT pm."name", ', ') FROM "payments" p JOIN "payment_methods" pm ON pm."id" = p."paymentMethodId"
             WHERE p."saleId" = s."id" AND p."amount" > 0 AND (p."cancelledAt" IS NULL OR s."status" = 'CANCELLED')) AS "methods"
    FROM "sales" s
    LEFT JOIN "customers" c ON c."id" = s."customerId"
    JOIN "users" u ON u."id" = s."sellerId"
    WHERE s."companyId" = ${auth.companyId}::uuid AND s."createdAt" >= ${period.gte} AND s."createdAt" < ${period.lt} ${state}
    ORDER BY s."createdAt" ASC, s."number" ASC
    LIMIT ${REPORT_MAX_ROWS + 1}`;
  const truncated = rows.length > REPORT_MAX_ROWS;

  const t = { total: 0, discount: 0, returned: 0, paid: 0, due: 0 };
  const lines = rows.slice(0, REPORT_MAX_ROWS).map((s): Record<string, ReportCell> => {
    const cancelled = s.status === "CANCELLED";
    const total = n(s.total);
    const returned = n(s.returnedAmount);
    // Vente annulée : l'argent est sorti de la caisse.
    const paid = cancelled ? 0 : n(s.paidAmount);
    const due = cancelled ? 0 : Math.max(total - returned - paid, 0);
    t.total += total;
    t.discount += n(s.discountTotal);
    t.returned += returned;
    t.paid += paid;
    t.due += due;
    return {
      date: s.createdAt.toISOString(),
      number: s.number,
      customer: s.customer ?? "Client comptoir",
      seller: s.seller,
      total,
      discount: n(s.discountTotal) || null,
      returned: returned || null,
      paid,
      due: due || null,
      methods: s.methods,
      status: cancelled && s.cancelReason ? `Annulée : ${s.cancelReason}` : SALE_STATUS_LABELS[s.status],
    };
  });

  return {
    filters: [
      { label: "Période", value: period.label },
      { label: "Ventes", value: SALES_JOURNAL_FILTERS[query.etat] },
    ],
    summary: [
      { label: "Factures", value: lines.length, type: "count" },
      { label: "Montant facturé", value: t.total, type: "money" },
      { label: "Encaissé", value: t.paid, type: "money" },
      { label: "Reste dû", value: t.due, type: "money" },
    ],
    columns: [
      { key: "date", header: "Date", type: "datetime" },
      { key: "number", header: "Facture", type: "text" },
      { key: "customer", header: "Client", type: "text", width: 2 },
      { key: "seller", header: "Vendeur", type: "text" },
      { key: "total", header: "Montant", type: "money" },
      { key: "discount", header: "Remise", type: "money" },
      { key: "returned", header: "Retours", type: "money" },
      { key: "paid", header: "Encaissé", type: "money" },
      { key: "due", header: "Reste dû", type: "money" },
      { key: "methods", header: "Modes de paiement", type: "text" },
      { key: "status", header: "Statut", type: "text" },
    ],
    rows: lines,
    totals: { total: t.total, discount: t.discount, returned: t.returned, paid: t.paid, due: t.due },
    truncated,
    emptyMessage: query.etat === "annulees" ? "Aucune vente annulée sur cette période." : "Aucune vente sur cette période.",
  };
}
