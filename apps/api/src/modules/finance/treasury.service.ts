import { journalQuerySchema, MONEY_FLOW_LABELS, moneyAdjustmentSchema, periodQuerySchema, type MoneyFlowKind } from "@micka/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { toCsv } from "../../lib/csv.js";
import { HttpError } from "../../lib/http-error.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { resolveBranchId } from "../../lib/stock.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";
import { formatAmount } from "../partners/partners.shared.js";

/**
 * Trésorerie (section 4.7) : « chaque mode de paiement dispose de son propre total reçu et de son
 * propre solde ». Le solde n'est pas stocké : il est recalculé à partir des opérations elles-mêmes,
 * qui ne sont jamais modifiées ni supprimées (une annulation les retire du calcul) :
 *
 *   + paiements reçus (ventes, règlements de créances, prestations)   − remboursements aux clients
 *   − règlements fournisseurs   − dépenses payées   ± transferts entre modes
 *   ± écarts de caisse validés   ± solde de départ et corrections (motif obligatoire)
 *
 * Le fond de caisse n'est pas une entrée : ce sont des espèces déjà comptées, placées dans la caisse.
 */

type Db = Prisma.TransactionClient | typeof prisma;

/** Toutes les entrées (+) et sorties (−) d'argent de l'entreprise, une ligne par opération. */
export function flowsSql(companyId: string) {
  return Prisma.sql`
    SELECT p."createdAt" AS "at", p."paymentMethodId" AS "methodId", p."amount" AS "amount",
      CASE WHEN p."amount" < 0 THEN 'refund' WHEN p."serviceOrderId" IS NOT NULL THEN 'service'
           WHEN p."receiptNumber" IS NOT NULL THEN 'customer_payment' ELSE 'sale' END AS "kind",
      concat_ws(' · ', s."number", so."number", p."receiptNumber", c."name") AS "label",
      CASE WHEN p."serviceOrderId" IS NOT NULL THEN 'service_order' WHEN p."saleId" IS NOT NULL THEN 'sale' ELSE 'receipt' END AS "sourceType",
      COALESCE(p."serviceOrderId", p."saleId", p."id") AS "sourceId", p."receivedById" AS "userId", p."reference" AS "reference"
    FROM "payments" p
    LEFT JOIN "sales" s ON s."id" = p."saleId"
    LEFT JOIN "service_orders" so ON so."id" = p."serviceOrderId"
    LEFT JOIN "customers" c ON c."id" = p."customerId"
    WHERE p."companyId" = ${companyId}::uuid AND p."cancelledAt" IS NULL
    UNION ALL
    SELECT MIN(sp."paidAt"), sp."paymentMethodId", -SUM(sp."amount"), 'supplier_payment', sup."name",
      'supplier_payment', COALESCE(sp."groupId", sp."id"), sp."createdById", MIN(sp."reference")
    FROM "supplier_payments" sp JOIN "suppliers" sup ON sup."id" = sp."supplierId"
    WHERE sp."companyId" = ${companyId}::uuid AND sp."cancelledAt" IS NULL
    GROUP BY COALESCE(sp."groupId", sp."id"), sp."paymentMethodId", sup."name", sp."createdById"
    UNION ALL
    SELECT e."paidAt", e."paymentMethodId", -e."amount", 'expense', concat_ws(' · ', e."number", e."description"),
      'expense', e."id", e."createdById", e."reference"
    FROM "expenses" e
    WHERE e."companyId" = ${companyId}::uuid AND e."status" = 'APPROVED' AND e."cancelledAt" IS NULL AND e."paidAt" IS NOT NULL
    UNION ALL
    SELECT t."createdAt", t."fromPaymentMethodId", -t."amount", 'transfer_out', concat('Vers ', pm."name"),
      'fund_transfer', t."id", t."createdById", t."reference"
    FROM "fund_transfers" t JOIN "payment_methods" pm ON pm."id" = t."toPaymentMethodId"
    WHERE t."companyId" = ${companyId}::uuid AND t."cancelledAt" IS NULL
    UNION ALL
    SELECT t."createdAt", t."toPaymentMethodId", t."amount", 'transfer_in', concat('Depuis ', pm."name"),
      'fund_transfer', t."id", t."createdById", t."reference"
    FROM "fund_transfers" t JOIN "payment_methods" pm ON pm."id" = t."fromPaymentMethodId"
    WHERE t."companyId" = ${companyId}::uuid AND t."cancelledAt" IS NULL
    UNION ALL
    SELECT m."createdAt", m."paymentMethodId", CASE WHEN m."direction" = 'IN' THEN m."amount" ELSE -m."amount" END,
      CASE WHEN m."type" = 'OPENING_BALANCE' THEN 'opening_balance' ELSE 'adjustment' END, m."note",
      'money_movement', m."id", m."createdById", NULL
    FROM "money_movements" m
    WHERE m."companyId" = ${companyId}::uuid AND m."type" IN ('OPENING_BALANCE', 'ADJUSTMENT')
    UNION ALL
    SELECT cs."validatedAt", k."paymentMethodId", k."difference", 'cash_difference', concat('Clôture ', cr."name"),
      'cash_session', cs."id", cs."validatedById", NULL
    FROM "cash_session_counts" k
    JOIN "cash_sessions" cs ON cs."id" = k."cashSessionId"
    JOIN "cash_registers" cr ON cr."id" = cs."cashRegisterId"
    JOIN "branches" b ON b."id" = cr."branchId"
    WHERE b."companyId" = ${companyId}::uuid AND cs."status" = 'VALIDATED' AND k."difference" <> 0 AND cs."validatedAt" IS NOT NULL`;
}

const startOf = (day: string) => new Date(`${day}T00:00:00.000Z`);
const endOf = (day: string) => new Date(startOf(day).getTime() + 86_400_000);

/** Solde actuel d'un mode de paiement (toutes opérations confondues). */
export async function methodBalance(db: Db, companyId: string, paymentMethodId: string): Promise<number> {
  const [row] = await db.$queryRaw<{ total: bigint | null }[]>`
    SELECT SUM(f."amount")::bigint AS "total" FROM (${flowsSql(companyId)}) f WHERE f."methodId" = ${paymentMethodId}::uuid`;
  return Number(row?.total ?? 0);
}

/**
 * Sortie d'argent d'un mode (dépense, transfert, correction) : jamais plus que son solde.
 * Le verrou sérialise les sorties d'un même mode jusqu'à la fin de la transaction,
 * pour que deux sorties simultanées ne passent pas toutes les deux sur le même solde.
 */
export async function assertMethodBalance(tx: Db, companyId: string, method: { id: string; name: string }, amount: number) {
  await tx.$queryRaw`SELECT 1 AS "ok" FROM (SELECT pg_advisory_xact_lock(hashtext(${`balance:${method.id}`}))) AS "l"`;
  const balance = await methodBalance(tx, companyId, method.id);
  if (amount > balance) {
    throw new HttpError(409, "INSUFFICIENT_BALANCE", `Solde insuffisant : « ${method.name} » ne contient que ${formatAmount(Math.max(0, balance))}.`, { balance });
  }
}

// ---------------------------------------------------------------------------
// État par mode de paiement
// ---------------------------------------------------------------------------

export async function getTreasury(auth: AuthContext, rawQuery: unknown) {
  const { from, to } = periodQuerySchema.parse(rawQuery);
  if (from && to && from > to) throw new HttpError(400, "INVALID_PERIOD", "La date de début doit précéder la date de fin.");
  const start = from ? startOf(from) : new Date(0);
  const end = to ? endOf(to) : new Date(8_640_000_000_000_000);

  const [methods, before, during] = await Promise.all([
    prisma.paymentMethod.findMany({ where: { companyId: auth.companyId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.$queryRaw<{ methodId: string; total: bigint }[]>`
      SELECT f."methodId", SUM(f."amount")::bigint AS "total" FROM (${flowsSql(auth.companyId)}) f
      WHERE f."at" < ${start} GROUP BY f."methodId"`,
    prisma.$queryRaw<{ methodId: string; kind: MoneyFlowKind; received: bigint; paid: bigint; count: bigint }[]>`
      SELECT f."methodId", f."kind",
        SUM(CASE WHEN f."amount" > 0 THEN f."amount" ELSE 0 END)::bigint AS "received",
        SUM(CASE WHEN f."amount" < 0 THEN -f."amount" ELSE 0 END)::bigint AS "paid",
        COUNT(*)::bigint AS "count"
      FROM (${flowsSql(auth.companyId)}) f
      WHERE f."at" >= ${start} AND f."at" < ${end} GROUP BY f."methodId", f."kind"`,
  ]);

  const opening = new Map(before.map((b) => [b.methodId, Number(b.total)]));
  const lines = methods
    .map((m) => {
      const rows = during.filter((d) => d.methodId === m.id);
      const received = rows.reduce((s, r) => s + Number(r.received), 0);
      const paid = rows.reduce((s, r) => s + Number(r.paid), 0);
      const openingBalance = opening.get(m.id) ?? 0;
      return {
        paymentMethodId: m.id,
        name: m.name,
        kind: m.kind,
        isActive: m.isActive,
        opening: openingBalance,
        received,
        paid,
        balance: openingBalance + received - paid,
        detail: rows
          .map((r) => ({ kind: r.kind, label: MONEY_FLOW_LABELS[r.kind], received: Number(r.received), paid: Number(r.paid), count: Number(r.count) }))
          .sort((a, b) => b.received + b.paid - (a.received + a.paid)),
      };
    })
    // Modes désactivés : seulement s'ils ont un solde ou des opérations sur la période.
    .filter((l) => l.isActive || l.opening !== 0 || l.received !== 0 || l.paid !== 0);

  const sum = (k: "opening" | "received" | "paid" | "balance") => lines.reduce((s, l) => s + l[k], 0);
  return {
    from: from ?? null,
    to: to ?? null,
    methods: lines,
    /** Les transferts s'annulent dans le total général (un mode baisse, l'autre monte). */
    totals: { opening: sum("opening"), received: sum("received"), paid: sum("paid"), balance: sum("balance") },
  };
}

// ---------------------------------------------------------------------------
// Journal des opérations
// ---------------------------------------------------------------------------

function journalFilters(query: ReturnType<typeof journalQuerySchema.parse>) {
  const parts: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (query.from) parts.push(Prisma.sql`f."at" >= ${startOf(query.from)}`);
  if (query.to) parts.push(Prisma.sql`f."at" < ${endOf(query.to)}`);
  if (query.paymentMethodId) parts.push(Prisma.sql`f."methodId" = ${query.paymentMethodId}::uuid`);
  if (query.kind) parts.push(Prisma.sql`f."kind" = ${query.kind}`);
  if (query.direction === "in") parts.push(Prisma.sql`f."amount" > 0`);
  if (query.direction === "out") parts.push(Prisma.sql`f."amount" < 0`);
  return Prisma.join(parts, " AND ");
}

interface FlowRow {
  at: Date;
  methodId: string;
  amount: bigint;
  kind: MoneyFlowKind;
  label: string | null;
  sourceType: string;
  sourceId: string;
  userId: string | null;
  reference: string | null;
}

async function journalRows(auth: AuthContext, query: ReturnType<typeof journalQuerySchema.parse>, limit: number, offset: number) {
  const rows = await prisma.$queryRaw<FlowRow[]>`
    SELECT * FROM (${flowsSql(auth.companyId)}) f WHERE ${journalFilters(query)}
    ORDER BY f."at" DESC, f."sourceId" DESC LIMIT ${limit} OFFSET ${offset}`;
  const [methods, users] = await Promise.all([
    prisma.paymentMethod.findMany({ where: { companyId: auth.companyId }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId).filter((v): v is string => !!v))] } }, select: { id: true, fullName: true } }),
  ]);
  const method = new Map(methods.map((m) => [m.id, m.name]));
  const user = new Map(users.map((u) => [u.id, u.fullName]));
  return rows.map((r) => ({
    at: r.at,
    paymentMethodId: r.methodId,
    method: method.get(r.methodId) ?? "—",
    amount: Number(r.amount),
    kind: r.kind,
    kindLabel: MONEY_FLOW_LABELS[r.kind],
    label: r.label,
    reference: r.reference,
    sourceType: r.sourceType,
    sourceId: r.sourceId,
    by: r.userId ? (user.get(r.userId) ?? "—") : "—",
  }));
}

export async function getJournal(auth: AuthContext, rawQuery: unknown) {
  const query = journalQuerySchema.parse(rawQuery);
  const { skip, take } = toSkipTake(query);
  const [items, [agg]] = await Promise.all([
    journalRows(auth, query, take, skip),
    prisma.$queryRaw<{ count: bigint; received: bigint | null; paid: bigint | null }[]>`
      SELECT COUNT(*)::bigint AS "count",
        SUM(CASE WHEN f."amount" > 0 THEN f."amount" ELSE 0 END)::bigint AS "received",
        SUM(CASE WHEN f."amount" < 0 THEN -f."amount" ELSE 0 END)::bigint AS "paid"
      FROM (${flowsSql(auth.companyId)}) f WHERE ${journalFilters(query)}`,
  ]);
  return {
    ...toPage(items, Number(agg?.count ?? 0), query),
    summary: { received: Number(agg?.received ?? 0), paid: Number(agg?.paid ?? 0) },
  };
}

export async function exportJournalCsv(auth: AuthContext, rawQuery: unknown): Promise<string> {
  const query = journalQuerySchema.parse({ ...(rawQuery as object), page: 1, pageSize: 100 });
  const rows = await journalRows(auth, query, 100_000, 0);
  return toCsv([
    ["Date", "Mode", "Nature", "Opération", "Référence", "Entrée (GNF)", "Sortie (GNF)", "Par"],
    ...rows.map((r) => [
      r.at.toISOString().replace("T", " ").slice(0, 16),
      r.method,
      r.kindLabel,
      r.label ?? "",
      r.reference ?? "",
      r.amount > 0 ? r.amount : "",
      r.amount < 0 ? -r.amount : "",
      r.by,
    ]),
  ]);
}

// ---------------------------------------------------------------------------
// Solde de départ et corrections
// ---------------------------------------------------------------------------

export async function recordAdjustment(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = moneyAdjustmentSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const method = await tx.paymentMethod.findFirst({ where: { id: input.paymentMethodId, companyId: auth.companyId } });
    if (!method) throw new HttpError(404, "PAYMENT_METHOD_NOT_FOUND", "Mode de paiement introuvable.");
    if (input.type === "opening_balance") {
      const already = await tx.moneyMovement.findFirst({ where: { companyId: auth.companyId, paymentMethodId: method.id, type: "OPENING_BALANCE" }, select: { id: true } });
      if (already) throw new HttpError(409, "OPENING_EXISTS", `Le solde de départ de « ${method.name} » est déjà saisi : faites une correction.`);
    }
    if (input.direction === "out") {
      await assertMethodBalance(tx, auth.companyId, method, input.amount);
    }
    const movement = await tx.moneyMovement.create({
      data: {
        companyId: auth.companyId,
        branchId: await resolveBranchId(tx, auth.companyId, auth.branchId),
        paymentMethodId: method.id,
        direction: input.direction === "in" ? "IN" : "OUT",
        type: input.type === "opening_balance" ? "OPENING_BALANCE" : "ADJUSTMENT",
        amount: BigInt(input.amount),
        note: input.reason,
        // Trace seulement : les corrections ne modifient pas l'attendu d'une session de caisse.
        cashSessionId: null,
        createdById: auth.userId,
      },
      select: { id: true },
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: input.type === "opening_balance" ? "treasury.opening_balance" : "treasury.adjustment",
        entityType: "PaymentMethod",
        entityId: method.id,
        after: { mouvement: movement.id, mode: method.name, sens: input.direction === "in" ? "entrée" : "sortie", montant: input.amount, motif: input.reason },
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);
  return getTreasury(auth, {});
}
