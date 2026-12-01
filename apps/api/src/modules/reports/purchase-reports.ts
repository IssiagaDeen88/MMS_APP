import { REPORT_MAX_ROWS, purchaseReceiptsReportSchema, purchasesBySupplierReportSchema, type ReportCell } from "@micka/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";
import { reportPeriod } from "./report-period.js";
import type { ReportBody } from "./reports.service.js";

/**
 * Rapports des achats. Mêmes règles que les écrans d'achat :
 * - commandé : commandes passées sur la période (date de commande), hors brouillons et commandes annulées ;
 * - reçu : réceptions à leur date de réception ; retourné : retours au fournisseur à leur date ;
 * - facturé : factures fournisseurs à leur date de facture, hors factures annulées ;
 * - réglé : règlements à leur date, hors règlements annulés ;
 * - dette : ce que nous devons au fournisseur aujourd'hui (factures − retours − règlements).
 */

const n = (v: unknown) => Number(v ?? 0);

// ---------------------------------------------------------------------------
// Achats par fournisseur
// ---------------------------------------------------------------------------

export async function purchasesBySupplierReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = purchasesBySupplierReportSchema.parse(rawQuery);
  const period = reportPeriod(query.from, query.to);
  const company = Prisma.sql`"companyId" = ${auth.companyId}::uuid`;

  const [rows, debt] = await Promise.all([
    prisma.$queryRaw<
      { name: string; phone: string | null; balance: bigint; ordered: bigint | null; received: bigint | null; returned: bigint | null; invoiced: bigint | null; paid: bigint | null }[]
    >`
      WITH
        o AS (SELECT "supplierId", SUM("total") AS v FROM "purchase_orders"
              WHERE ${company} AND "status" NOT IN ('DRAFT', 'CANCELLED') AND "orderedAt" >= ${period.gte} AND "orderedAt" < ${period.lt} GROUP BY 1),
        r AS (SELECT "supplierId", SUM("total") AS v FROM "goods_receipts"
              WHERE ${company} AND "receivedAt" >= ${period.gte} AND "receivedAt" < ${period.lt} GROUP BY 1),
        rt AS (SELECT "supplierId", SUM("amount") AS v FROM "supplier_returns"
              WHERE ${company} AND "createdAt" >= ${period.gte} AND "createdAt" < ${period.lt} GROUP BY 1),
        i AS (SELECT "supplierId", SUM("amount") AS v FROM "supplier_invoices"
              WHERE ${company} AND "status" <> 'CANCELLED' AND "invoiceDate" >= ${period.gte} AND "invoiceDate" < ${period.lt} GROUP BY 1),
        p AS (SELECT "supplierId", SUM("amount") AS v FROM "supplier_payments"
              WHERE ${company} AND "cancelledAt" IS NULL AND "paidAt" >= ${period.gte} AND "paidAt" < ${period.lt} GROUP BY 1)
      SELECT s."name", s."phone", s."balance",
             o.v::bigint AS "ordered", r.v::bigint AS "received", rt.v::bigint AS "returned", i.v::bigint AS "invoiced", p.v::bigint AS "paid"
      FROM "suppliers" s
      LEFT JOIN o ON o."supplierId" = s."id"
      LEFT JOIN r ON r."supplierId" = s."id"
      LEFT JOIN rt ON rt."supplierId" = s."id"
      LEFT JOIN i ON i."supplierId" = s."id"
      LEFT JOIN p ON p."supplierId" = s."id"
      WHERE s."companyId" = ${auth.companyId}::uuid
        AND (o.v IS NOT NULL OR r.v IS NOT NULL OR rt.v IS NOT NULL OR i.v IS NOT NULL OR p.v IS NOT NULL)
      ORDER BY COALESCE(r.v, 0) DESC, s."name" ASC
      LIMIT ${REPORT_MAX_ROWS + 1}`,
    prisma.supplier.aggregate({ where: { companyId: auth.companyId, balance: { gt: 0 } }, _sum: { balance: true } }),
  ]);
  const truncated = rows.length > REPORT_MAX_ROWS;

  const totals = { ordered: 0, received: 0, returned: 0, invoiced: 0, paid: 0, balance: 0 };
  const lines = rows.slice(0, REPORT_MAX_ROWS).map((r): Record<string, ReportCell> => {
    const line = { ordered: n(r.ordered), received: n(r.received), returned: n(r.returned), invoiced: n(r.invoiced), paid: n(r.paid), balance: n(r.balance) };
    for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += line[k];
    return { supplier: r.name, phone: r.phone, ...line };
  });

  return {
    filters: [{ label: "Période", value: period.label }],
    summary: [
      { label: "Fournisseurs actifs sur la période", value: lines.length, type: "count" },
      { label: "Marchandises reçues", value: totals.received, type: "money" },
      { label: "Retours aux fournisseurs", value: totals.returned, type: "money" },
      { label: "Règlements effectués", value: totals.paid, type: "money" },
      { label: "Dette fournisseurs aujourd'hui", value: n(debt._sum.balance), type: "money" },
    ],
    columns: [
      { key: "supplier", header: "Fournisseur", type: "text", width: 2 },
      { key: "phone", header: "Téléphone", type: "text" },
      { key: "ordered", header: "Commandé", type: "money" },
      { key: "received", header: "Reçu", type: "money" },
      { key: "returned", header: "Retourné", type: "money" },
      { key: "invoiced", header: "Facturé", type: "money" },
      { key: "paid", header: "Réglé", type: "money" },
      { key: "balance", header: "Dette aujourd'hui", type: "money" },
    ],
    rows: lines,
    totals,
    truncated,
    emptyMessage: "Aucun achat sur cette période.",
  };
}

// ---------------------------------------------------------------------------
// Journal des réceptions
// ---------------------------------------------------------------------------

export async function purchaseReceiptsReport(auth: AuthContext, rawQuery: unknown): Promise<ReportBody> {
  const query = purchaseReceiptsReportSchema.parse(rawQuery);
  const period = reportPeriod(query.from, query.to);
  const supplier = query.supplierId ? await prisma.supplier.findFirst({ where: { id: query.supplierId, companyId: auth.companyId }, select: { name: true } }) : null;
  if (query.supplierId && !supplier) throw new HttpError(400, "INVALID_SUPPLIER", "Fournisseur introuvable.", [{ champ: "supplierId", message: "Fournisseur introuvable." }]);

  const where: Prisma.GoodsReceiptWhereInput = {
    companyId: auth.companyId,
    receivedAt: { gte: period.gte, lt: period.lt },
    ...(query.supplierId && { supplierId: query.supplierId }),
  };
  const [rows, sums] = await Promise.all([
    prisma.goodsReceipt.findMany({
      where,
      orderBy: [{ receivedAt: "asc" }, { number: "asc" }],
      take: REPORT_MAX_ROWS + 1,
      include: {
        supplier: { select: { name: true } },
        purchaseOrder: { select: { number: true } },
        invoices: { where: { status: { not: "CANCELLED" } }, select: { number: true }, orderBy: { number: "asc" } },
        _count: { select: { items: true } },
      },
    }),
    // Totaux sur toute la période, même si le détail est tronqué.
    prisma.goodsReceipt.aggregate({ where, _count: true, _sum: { total: true, returnedAmount: true } }),
  ]);
  const truncated = rows.length > REPORT_MAX_ROWS;
  const kept = rows.slice(0, REPORT_MAX_ROWS);
  const users = new Map(
    (await prisma.user.findMany({ where: { id: { in: [...new Set(kept.map((r) => r.createdById))] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]),
  );
  const total = n(sums._sum.total);
  const returned = n(sums._sum.returnedAmount);

  return {
    filters: [{ label: "Période", value: period.label }, ...(supplier ? [{ label: "Fournisseur", value: supplier.name }] : [])],
    summary: [
      { label: "Réceptions", value: sums._count, type: "count" },
      { label: "Valeur reçue", value: total, type: "money" },
      { label: "Retournée au fournisseur", value: returned, type: "money" },
      { label: "Valeur nette", value: total - returned, type: "money" },
    ],
    columns: [
      { key: "date", header: "Date", type: "datetime" },
      { key: "number", header: "Réception", type: "text" },
      { key: "supplier", header: "Fournisseur", type: "text", width: 2 },
      { key: "order", header: "Commande", type: "text" },
      { key: "lines", header: "Produits", type: "count" },
      { key: "total", header: "Valeur", type: "money" },
      { key: "returned", header: "Retourné", type: "money" },
      { key: "net", header: "Net", type: "money" },
      { key: "invoices", header: "Facture", type: "text" },
      { key: "user", header: "Reçu par", type: "text" },
    ],
    rows: kept.map((r) => ({
      date: r.receivedAt.toISOString(),
      number: r.number,
      supplier: r.supplier.name,
      order: r.purchaseOrder?.number ?? "Achat direct",
      lines: r._count.items,
      total: n(r.total),
      returned: n(r.returnedAmount),
      net: n(r.total) - n(r.returnedAmount),
      invoices: r.invoices.length ? r.invoices.map((i) => i.number).join(", ") : "Non facturée",
      user: users.get(r.createdById) ?? "—",
    })),
    totals: { total, returned, net: total - returned },
    truncated,
    emptyMessage: "Aucune réception sur cette période.",
  };
}
