import {
  createSupplierInvoiceSchema,
  listSupplierInvoicesQuerySchema,
  listSupplierPaymentsQuerySchema,
  purchaseReasonSchema,
  SUPPLIER_INVOICE_STATUS_LABELS,
  supplierPaymentSchema,
} from "@micka/shared";
import type { Prisma, SupplierInvoiceStatus } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { recordBalanceEntry } from "../../lib/balances.js";
import { assertCashAvailable } from "../../lib/cash-out.js";
import { toCsv } from "../../lib/csv.js";
import { HttpError } from "../../lib/http-error.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { uuidv7 } from "../../lib/ids.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { resolveBranchId } from "../../lib/stock.js";
import type { AuthContext } from "../../types/express.js";
import { findOpenSession } from "../cash/cash-sessions.service.js";
import { assertMethodBalance } from "../finance/treasury.service.js";
import { formatAmount } from "../partners/partners.shared.js";
import { activeSupplier, dayRange, ownOnly, parseDay, TX, userNames } from "./purchases.shared.js";

/**
 * Factures fournisseurs et règlements (section 4.4) : « factures fournisseurs, dettes, règlements
 * partiels ou complets ».
 *
 * - La DETTE naît à l'enregistrement de la facture du fournisseur (pas à la réception) :
 *   la facture fait foi, même si elle diffère de la livraison.
 * - Reste dû d'une facture = montant − retours imputés − règlements.
 * - Un règlement est rattaché à un mode de paiement (section 4.7) et déduit du solde de ce mode.
 *   Fait depuis une session de caisse ouverte, il diminue l'attendu de la caisse dans ce mode.
 * - Sans facture désignée, le règlement solde les factures les plus anciennes ; le surplus éventuel
 *   couvre le solde de départ. Il ne peut jamais dépasser la dette.
 * - Rien n'est supprimé : une facture ou un règlement s'annule, avec motif, et la dette est régularisée.
 */

export function invoiceStatusOf(amount: bigint, returned: bigint, paid: bigint): SupplierInvoiceStatus {
  const due = amount - returned - paid;
  if (due <= 0n) return "PAID";
  return paid > 0n ? "PARTIAL" : "UNPAID";
}

const invoiceNotFound = () => new HttpError(404, "SUPPLIER_INVOICE_NOT_FOUND", "Facture fournisseur introuvable.");
const paymentNotFound = () => new HttpError(404, "SUPPLIER_PAYMENT_NOT_FOUND", "Règlement introuvable.");
const today = () => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Factures
// ---------------------------------------------------------------------------

export async function createSupplierInvoice(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = createSupplierInvoiceSchema.parse(rawInput);
  if (input.invoiceDate > today()) throw new HttpError(400, "INVALID_DATE", "La date de la facture ne peut pas être dans le futur.");
  const id = await prisma.$transaction(async (tx) => {
    const supplier = await activeSupplier(tx, auth, input.supplierId);

    let receiptNumber: string | null = null;
    if (input.goodsReceiptId) {
      const [receipt] = await tx.$queryRaw<{ number: string; supplierId: string }[]>`
        SELECT "number", "supplierId" FROM "goods_receipts"
        WHERE "id" = ${input.goodsReceiptId}::uuid AND "companyId" = ${auth.companyId}::uuid FOR UPDATE`;
      if (!receipt) throw new HttpError(404, "GOODS_RECEIPT_NOT_FOUND", "Réception introuvable.");
      if (receipt.supplierId !== supplier.id) throw new HttpError(400, "SUPPLIER_MISMATCH", "Cette réception vient d'un autre fournisseur.");
      const already = await tx.supplierInvoice.findFirst({ where: { goodsReceiptId: input.goodsReceiptId, cancelledAt: null }, select: { number: true } });
      if (already) throw new HttpError(409, "RECEIPT_INVOICED", `La réception ${receipt.number} est déjà facturée (facture ${already.number}).`);
      receiptNumber = receipt.number;
    }

    // Numéro du fournisseur (facultatif) : jamais deux fois la même facture d'un même fournisseur.
    if (input.reference) {
      const duplicate = await tx.supplierInvoice.findFirst({
        where: { companyId: auth.companyId, supplierId: supplier.id, cancelledAt: null, reference: { equals: input.reference, mode: "insensitive" } },
        select: { number: true },
      });
      if (duplicate) {
        throw new HttpError(409, "INVOICE_EXISTS", `La facture « ${input.reference} » de « ${supplier.name} » est déjà enregistrée (${duplicate.number}).`, [
          { champ: "reference", message: "Facture déjà enregistrée." },
        ]);
      }
    }

    const number = await nextDocumentNumber(tx, auth.companyId, "SUPPLIER_INVOICE");

    const invoice = await tx.supplierInvoice.create({
      data: {
        companyId: auth.companyId,
        supplierId: supplier.id,
        goodsReceiptId: input.goodsReceiptId ?? null,
        number,
        reference: input.reference ?? null,
        invoiceDate: parseDay(input.invoiceDate),
        dueDate: input.dueDate ? parseDay(input.dueDate) : null,
        amount: BigInt(input.amount),
        note: input.note ?? null,
        createdById: auth.userId,
      },
      select: { id: true },
    });
    await recordBalanceEntry(tx, {
      companyId: auth.companyId,
      party: { kind: "supplier", id: supplier.id },
      type: "SUPPLIER_INVOICE",
      amount: input.amount,
      reason: `Facture ${number}${input.reference ? ` (n° fournisseur ${input.reference})` : ""}${receiptNumber ? `, réception ${receiptNumber}` : ""}`,
      sourceType: "supplier_invoice",
      sourceId: invoice.id,
      userId: auth.userId,
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "supplier_invoice.create",
        entityType: "SupplierInvoice",
        entityId: invoice.id,
        after: { facture: number, ...(input.reference && { numeroFournisseur: input.reference }), fournisseur: supplier.name, montant: input.amount, ...(receiptNumber && { reception: receiptNumber }) },
        meta,
      },
      tx,
    );
    return invoice.id;
  }, TX);
  return getSupplierInvoice(auth, id);
}

/** Annulation (erreur de saisie) : seulement si aucun règlement ni retour n'y est imputé. */
export async function cancelSupplierInvoice(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = purchaseReasonSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "supplier_invoices" WHERE "id" = ${id}::uuid AND "companyId" = ${auth.companyId}::uuid FOR UPDATE`;
    if (!row) throw invoiceNotFound();
    const invoice = await tx.supplierInvoice.findUniqueOrThrow({ where: { id }, include: { supplier: { select: { name: true } } } });
    if (invoice.cancelledAt) throw new HttpError(409, "INVOICE_CANCELLED", "Cette facture est déjà annulée.");
    if (invoice.paidAmount > 0n) throw new HttpError(409, "INVOICE_HAS_PAYMENTS", "Des règlements sont imputés à cette facture : annulez-les d'abord.");
    if (invoice.returnedAmount > 0n) throw new HttpError(409, "INVOICE_HAS_RETURNS", "Des retours au fournisseur sont imputés à cette facture : elle ne peut plus être annulée.");

    await tx.supplierInvoice.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: auth.userId, cancelReason: input.reason } });
    await recordBalanceEntry(tx, {
      companyId: auth.companyId,
      party: { kind: "supplier", id: invoice.supplierId },
      type: "SUPPLIER_INVOICE",
      amount: -Number(invoice.amount),
      reason: `Annulation de la facture ${invoice.number} : ${input.reason}`,
      sourceType: "supplier_invoice.cancel",
      sourceId: invoice.id,
      userId: auth.userId,
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "supplier_invoice.cancel",
        entityType: "SupplierInvoice",
        entityId: id,
        after: { facture: invoice.number, fournisseur: invoice.supplier.name, montant: Number(invoice.amount), motif: input.reason },
        meta,
      },
      tx,
    );
  }, TX);
  return getSupplierInvoice(auth, id);
}

const invoiceScope = (auth: AuthContext): Prisma.SupplierInvoiceWhereInput => (ownOnly(auth) ? { createdById: auth.userId } : {});

export async function getSupplierInvoice(auth: AuthContext, id: string) {
  const inv = await prisma.supplierInvoice.findFirst({
    where: { id, companyId: auth.companyId, ...invoiceScope(auth) },
    include: {
      supplier: { select: { id: true, name: true, phone: true, balance: true } },
      goodsReceipt: { select: { id: true, number: true, receivedAt: true, total: true, returnedAmount: true } },
      payments: { orderBy: { paidAt: "asc" } },
    },
  });
  if (!inv) throw invoiceNotFound();
  const [names, methods] = await Promise.all([
    userNames([inv.createdById, inv.cancelledById, ...inv.payments.map((p) => p.createdById)]),
    methodNames(inv.payments.map((p) => p.paymentMethodId)),
  ]);
  const due = Number(inv.amount - inv.returnedAmount - inv.paidAmount);
  return {
    ...toInvoiceItem(inv),
    note: inv.note,
    createdBy: names.get(inv.createdById) ?? "—",
    supplier: { id: inv.supplier.id, name: inv.supplier.name, phone: inv.supplier.phone, balance: Number(inv.supplier.balance) },
    goodsReceipt: inv.goodsReceipt && {
      id: inv.goodsReceipt.id,
      number: inv.goodsReceipt.number,
      receivedAt: inv.goodsReceipt.receivedAt,
      netTotal: Number(inv.goodsReceipt.total - inv.goodsReceipt.returnedAmount),
    },
    cancellation: inv.cancelledAt ? { at: inv.cancelledAt, by: names.get(inv.cancelledById ?? "") ?? "—", reason: inv.cancelReason } : null,
    payments: inv.payments.map((p) => ({
      id: p.id,
      groupId: p.groupId ?? p.id,
      paidAt: p.paidAt,
      amount: Number(p.amount),
      method: methods.get(p.paymentMethodId) ?? "—",
      reference: p.reference,
      by: names.get(p.createdById) ?? "—",
      cancelled: p.cancelledAt !== null,
    })),
    canPay: !inv.cancelledAt && due > 0 && auth.permissions.has("purchases.pay"),
    canCancel: !inv.cancelledAt && inv.paidAmount === 0n && inv.returnedAmount === 0n && auth.permissions.has("purchases.validate"),
  };
}
export type SupplierInvoiceDto = Awaited<ReturnType<typeof getSupplierInvoice>>;

const toInvoiceItem = (inv: {
  id: string;
  number: string;
  reference: string | null;
  invoiceDate: Date;
  dueDate: Date | null;
  amount: bigint;
  paidAmount: bigint;
  returnedAmount: bigint;
  status: SupplierInvoiceStatus;
  createdAt: Date;
  cancelledAt: Date | null;
}) => {
  const due = inv.cancelledAt ? 0 : Number(inv.amount - inv.returnedAmount - inv.paidAmount);
  return {
    id: inv.id,
    number: inv.number,
    /** Numéro porté par la facture papier du fournisseur. */
    reference: inv.reference,
    invoiceDate: inv.invoiceDate,
    dueDate: inv.dueDate,
    amount: Number(inv.amount),
    returnedAmount: Number(inv.returnedAmount),
    paidAmount: Number(inv.paidAmount),
    due,
    status: inv.status,
    statusLabel: SUPPLIER_INVOICE_STATUS_LABELS[inv.status],
    overdue: due > 0 && inv.dueDate !== null && inv.dueDate.toISOString().slice(0, 10) < today(),
    createdAt: inv.createdAt,
  };
};

function invoiceWhere(auth: AuthContext, query: ReturnType<typeof listSupplierInvoicesQuerySchema.parse>): Prisma.SupplierInvoiceWhereInput {
  const invoiceDate = dayRange(query.from, query.to);
  return {
    companyId: auth.companyId,
    ...invoiceScope(auth),
    ...(query.supplierId && { supplierId: query.supplierId }),
    ...(query.status && { status: query.status }),
    ...(query.overdue === true && { status: { in: ["UNPAID", "PARTIAL"] }, dueDate: { lt: new Date(`${today()}T00:00:00.000Z`) } }),
    ...(invoiceDate && { invoiceDate }),
    ...(query.q && {
      OR: [
        { number: { contains: query.q, mode: "insensitive" } },
        { reference: { contains: query.q, mode: "insensitive" } },
        { goodsReceipt: { number: { contains: query.q, mode: "insensitive" } } },
        { supplier: { name: { contains: query.q, mode: "insensitive" } } },
      ],
    }),
  };
}

const invoiceListInclude = {
  supplier: { select: { id: true, name: true } },
  goodsReceipt: { select: { id: true, number: true } },
} satisfies Prisma.SupplierInvoiceInclude;

export async function listSupplierInvoices(auth: AuthContext, rawQuery: unknown) {
  const query = listSupplierInvoicesQuerySchema.parse(rawQuery);
  const where = invoiceWhere(auth, query);
  const open = { ...where, cancelledAt: null, status: { in: ["UNPAID", "PARTIAL"] as SupplierInvoiceStatus[] } };
  const [rows, total, openRows] = await Promise.all([
    prisma.supplierInvoice.findMany({ where, include: invoiceListInclude, orderBy: [{ invoiceDate: "desc" }, { id: "desc" }], ...toSkipTake(query) }),
    prisma.supplierInvoice.count({ where }),
    prisma.supplierInvoice.aggregate({ where: open, _sum: { amount: true, paidAmount: true, returnedAmount: true }, _count: true }),
  ]);
  const s = openRows._sum;
  return {
    ...toPage(
      rows.map((inv) => ({ ...toInvoiceItem(inv), supplier: inv.supplier, goodsReceipt: inv.goodsReceipt })),
      total,
      query,
    ),
    /** Factures non soldées (avec les mêmes filtres) : reste à payer. */
    summary: { openCount: openRows._count, due: Number((s.amount ?? 0n) - (s.returnedAmount ?? 0n) - (s.paidAmount ?? 0n)) },
  };
}

export async function exportSupplierInvoicesCsv(auth: AuthContext, rawQuery: unknown): Promise<string> {
  const query = listSupplierInvoicesQuerySchema.parse({ ...(rawQuery as object), page: 1, pageSize: 100 });
  const rows = await prisma.supplierInvoice.findMany({ where: invoiceWhere(auth, query), include: invoiceListInclude, orderBy: [{ invoiceDate: "asc" }, { id: "asc" }], take: 100_000 });
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  return toCsv([
    ["Facture", "N° fournisseur", "Date", "Échéance", "Fournisseur", "Réception", "État", "Montant (GNF)", "Retours (GNF)", "Payé (GNF)", "Reste dû (GNF)"],
    ...rows.map((inv) => {
      const i = toInvoiceItem(inv);
      return [i.number, i.reference ?? "", day(i.invoiceDate), day(i.dueDate), inv.supplier.name, inv.goodsReceipt?.number ?? "", i.statusLabel, i.amount, i.returnedAmount, i.paidAmount, i.due];
    }),
  ]);
}

// ---------------------------------------------------------------------------
// Règlements
// ---------------------------------------------------------------------------

async function methodNames(ids: string[]) {
  if (ids.length === 0) return new Map<string, string>();
  const methods = await prisma.paymentMethod.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
  return new Map(methods.map((m) => [m.id, m.name]));
}

export async function recordSupplierPayment(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = supplierPaymentSchema.parse(rawInput);
  if (input.paidAt && input.paidAt > today()) throw new HttpError(400, "INVALID_DATE", "La date du règlement ne peut pas être dans le futur.");

  const groupId = await prisma.$transaction(async (tx) => {
    const [supplier] = await tx.$queryRaw<{ name: string; balance: bigint; archivedAt: Date | null }[]>`
      SELECT "name", "balance", "archivedAt" FROM "suppliers" WHERE "id" = ${input.supplierId}::uuid AND "companyId" = ${auth.companyId}::uuid FOR UPDATE`;
    if (!supplier) throw new HttpError(404, "SUPPLIER_NOT_FOUND", "Fournisseur introuvable.");
    const balance = Number(supplier.balance);
    if (balance <= 0) throw new HttpError(409, "NOTHING_DUE", `Nous ne devons rien à « ${supplier.name} ».`);
    if (input.amount > balance) {
      throw new HttpError(400, "OVERPAYMENT", `Nous devons ${formatAmount(balance)} à « ${supplier.name} » : le règlement ne peut pas dépasser ce montant.`, { balance });
    }

    const method = await tx.paymentMethod.findFirst({ where: { id: input.paymentMethodId, companyId: auth.companyId, isActive: true } });
    if (!method) throw new HttpError(400, "INVALID_PAYMENT_METHOD", "Mode de paiement inconnu ou désactivé.");
    if (method.requiresReference && !input.reference) throw new HttpError(400, "REFERENCE_REQUIRED", `Indiquez la référence de la transaction ${method.name}.`);

    // Jamais plus que le solde du mode ; depuis une caisse ouverte, l'argent sort de la caisse,
    // qui doit le contenir (espèces).
    await assertMethodBalance(tx, auth.companyId, method, input.amount);
    const session = await findOpenSession(tx, auth);
    let branchId: string;
    if (session) {
      await assertCashAvailable(tx, auth.companyId, session, method, input.amount);
      branchId = (await tx.cashRegister.findUniqueOrThrow({ where: { id: session.cashRegister.id }, select: { branchId: true } })).branchId;
    } else {
      branchId = await resolveBranchId(tx, auth.companyId, auth.branchId);
    }

    // Affectation : la facture désignée, sinon les factures non soldées les plus anciennes.
    const allocations: { invoiceId: string | null; number: string | null; amount: number }[] = [];
    if (input.supplierInvoiceId) {
      const [inv] = await tx.$queryRaw<{ id: string; supplierId: string; number: string; amount: bigint; paidAmount: bigint; returnedAmount: bigint; cancelledAt: Date | null }[]>`
        SELECT "id", "supplierId", "number", "amount", "paidAmount", "returnedAmount", "cancelledAt" FROM "supplier_invoices"
        WHERE "id" = ${input.supplierInvoiceId}::uuid AND "companyId" = ${auth.companyId}::uuid FOR UPDATE`;
      if (!inv) throw invoiceNotFound();
      if (inv.supplierId !== input.supplierId) throw new HttpError(400, "SUPPLIER_MISMATCH", "Cette facture est celle d'un autre fournisseur.");
      if (inv.cancelledAt) throw new HttpError(409, "INVOICE_CANCELLED", "Cette facture est annulée.");
      const due = Number(inv.amount - inv.returnedAmount - inv.paidAmount);
      if (due <= 0) throw new HttpError(409, "INVOICE_PAID", `La facture ${inv.number} est déjà soldée.`);
      if (input.amount > due) throw new HttpError(400, "OVERPAYMENT", `Il reste ${formatAmount(due)} à payer sur la facture ${inv.number}.`, { due });
      allocations.push({ invoiceId: inv.id, number: inv.number, amount: input.amount });
      const paid = inv.paidAmount + BigInt(input.amount);
      await tx.supplierInvoice.update({ where: { id: inv.id }, data: { paidAmount: paid, status: invoiceStatusOf(inv.amount, inv.returnedAmount, paid) } });
    } else {
      const unpaid = await tx.$queryRaw<{ id: string; number: string; amount: bigint; paidAmount: bigint; returnedAmount: bigint }[]>`
        SELECT "id", "number", "amount", "paidAmount", "returnedAmount" FROM "supplier_invoices"
        WHERE "companyId" = ${auth.companyId}::uuid AND "supplierId" = ${input.supplierId}::uuid AND "cancelledAt" IS NULL
          AND "amount" - "returnedAmount" - "paidAmount" > 0
        ORDER BY "invoiceDate" ASC, "createdAt" ASC, "id" ASC
        FOR UPDATE`;
      let remaining = input.amount;
      for (const inv of unpaid) {
        if (remaining <= 0) break;
        const part = Math.min(Number(inv.amount - inv.returnedAmount - inv.paidAmount), remaining);
        allocations.push({ invoiceId: inv.id, number: inv.number, amount: part });
        const paid = inv.paidAmount + BigInt(part);
        await tx.supplierInvoice.update({ where: { id: inv.id }, data: { paidAmount: paid, status: invoiceStatusOf(inv.amount, inv.returnedAmount, paid) } });
        remaining -= part;
      }
      if (remaining > 0) allocations.push({ invoiceId: null, number: null, amount: remaining }); // solde de départ
    }

    const group = uuidv7();
    const paidAt = input.paidAt && input.paidAt !== today() ? parseDay(input.paidAt) : new Date();
    for (const [index, a] of allocations.entries()) {
      await tx.supplierPayment.create({
        data: {
          ...(index === 0 && { id: group }),
          companyId: auth.companyId,
          branchId,
          supplierId: input.supplierId,
          supplierInvoiceId: a.invoiceId,
          paymentMethodId: method.id,
          cashSessionId: session?.id ?? null,
          amount: BigInt(a.amount),
          reference: input.reference ?? null,
          groupId: group,
          note: input.note ?? null,
          paidAt,
          createdById: auth.userId,
        },
      });
    }

    await recordBalanceEntry(tx, {
      companyId: auth.companyId,
      party: { kind: "supplier", id: input.supplierId },
      type: "SUPPLIER_PAYMENT",
      amount: -input.amount,
      reason: `Règlement ${method.name}${input.reference ? ` (réf. ${input.reference})` : ""}`,
      sourceType: "supplier_payment",
      sourceId: group,
      userId: auth.userId,
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "supplier.payment",
        entityType: "Supplier",
        entityId: input.supplierId,
        after: {
          fournisseur: supplier.name,
          montant: input.amount,
          mode: method.name,
          ...(input.reference && { reference: input.reference }),
          caisse: session?.cashRegister.name ?? null,
          factures: allocations.map((a) => ({ facture: a.number ?? "Solde de départ", montant: a.amount })),
          soldeApres: balance - input.amount,
        },
        meta,
      },
      tx,
    );
    return group;
  }, TX);
  return getSupplierPayment(auth, groupId);
}

/** Règlement (toutes ses lignes), retrouvé par l'une d'elles. */
export async function getSupplierPayment(auth: AuthContext, id: string) {
  const anchor = await prisma.supplierPayment.findFirst({ where: { id, companyId: auth.companyId }, select: { id: true, groupId: true } });
  if (!anchor) throw paymentNotFound();
  const groupId = anchor.groupId ?? anchor.id;
  const lines = await prisma.supplierPayment.findMany({
    where: { companyId: auth.companyId, OR: [{ groupId }, { id: groupId }] },
    orderBy: { id: "asc" },
    include: { supplier: { select: { id: true, name: true, phone: true, balance: true } }, supplierInvoice: { select: { id: true, number: true, reference: true, invoiceDate: true } } },
  });
  const first = lines[0]!;
  if (ownOnly(auth) && first.createdById !== auth.userId) throw paymentNotFound();
  const [methods, names, session] = await Promise.all([
    methodNames([first.paymentMethodId]),
    userNames([first.createdById, first.cancelledById]),
    first.cashSessionId
      ? prisma.cashSession.findUnique({ where: { id: first.cashSessionId }, select: { id: true, status: true, cashRegister: { select: { name: true } } } })
      : Promise.resolve(null),
  ]);
  const cancelled = first.cancelledAt !== null;
  return {
    id: groupId,
    paidAt: first.paidAt,
    createdAt: first.paidAt,
    supplier: { id: first.supplier.id, name: first.supplier.name, phone: first.supplier.phone, balance: Number(first.supplier.balance) },
    method: methods.get(first.paymentMethodId) ?? "—",
    paymentMethodId: first.paymentMethodId,
    reference: first.reference,
    note: first.note,
    amount: lines.reduce((s, l) => s + Number(l.amount), 0),
    allocations: lines.map((l) => ({ invoiceId: l.supplierInvoice?.id ?? null, number: l.supplierInvoice?.number ?? null, reference: l.supplierInvoice?.reference ?? null, amount: Number(l.amount) })),
    cashSession: session && { id: session.id, cashRegister: session.cashRegister.name, open: session.status === "OPEN" },
    createdBy: names.get(first.createdById) ?? "—",
    cancellation: cancelled ? { at: first.cancelledAt, by: names.get(first.cancelledById ?? "") ?? "—", reason: first.cancelReason } : null,
    canCancel: !cancelled && auth.permissions.has("purchases.pay") && (!session || session.status === "OPEN"),
  };
}
export type SupplierPaymentDto = Awaited<ReturnType<typeof getSupplierPayment>>;

/** Annulation d'un règlement (erreur de saisie) : la dette et les factures sont régularisées. */
export async function cancelSupplierPayment(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = purchaseReasonSchema.parse(rawInput);
  const groupId = await prisma.$transaction(async (tx) => {
    const anchor = await tx.supplierPayment.findFirst({ where: { id, companyId: auth.companyId }, select: { id: true, groupId: true } });
    if (!anchor) throw paymentNotFound();
    const group = anchor.groupId ?? anchor.id;
    const lines = await tx.$queryRaw<{ id: string; supplierId: string; supplierInvoiceId: string | null; amount: bigint; cashSessionId: string | null; cancelledAt: Date | null }[]>`
      SELECT "id", "supplierId", "supplierInvoiceId", "amount", "cashSessionId", "cancelledAt" FROM "supplier_payments"
      WHERE "companyId" = ${auth.companyId}::uuid AND ("groupId" = ${group}::uuid OR "id" = ${group}::uuid)
      ORDER BY "id" FOR UPDATE`;
    const first = lines[0];
    if (!first) throw paymentNotFound();
    if (first.cancelledAt) throw new HttpError(409, "PAYMENT_CANCELLED", "Ce règlement est déjà annulé.");
    if (first.cashSessionId) {
      const session = await tx.cashSession.findUniqueOrThrow({ where: { id: first.cashSessionId }, select: { status: true } });
      if (session.status !== "OPEN") throw new HttpError(409, "SESSION_CLOSED", "La session de caisse de ce règlement est clôturée : il ne peut plus être annulé.");
    }

    for (const line of lines) {
      if (!line.supplierInvoiceId) continue;
      const [inv] = await tx.$queryRaw<{ amount: bigint; paidAmount: bigint; returnedAmount: bigint }[]>`
        SELECT "amount", "paidAmount", "returnedAmount" FROM "supplier_invoices" WHERE "id" = ${line.supplierInvoiceId}::uuid FOR UPDATE`;
      const paid = inv!.paidAmount - line.amount;
      await tx.supplierInvoice.update({ where: { id: line.supplierInvoiceId }, data: { paidAmount: paid, status: invoiceStatusOf(inv!.amount, inv!.returnedAmount, paid) } });
    }
    await tx.supplierPayment.updateMany({
      where: { id: { in: lines.map((l) => l.id) } },
      data: { cancelledAt: new Date(), cancelledById: auth.userId, cancelReason: input.reason },
    });
    const amount = lines.reduce((s, l) => s + Number(l.amount), 0);
    await recordBalanceEntry(tx, {
      companyId: auth.companyId,
      party: { kind: "supplier", id: first.supplierId },
      type: "SUPPLIER_PAYMENT",
      amount,
      reason: `Annulation d'un règlement : ${input.reason}`,
      sourceType: "supplier_payment.cancel",
      sourceId: group,
      userId: auth.userId,
    });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "supplier.payment_cancel", entityType: "Supplier", entityId: first.supplierId, after: { reglement: group, montant: amount, motif: input.reason }, meta },
      tx,
    );
    return group;
  }, TX);
  return getSupplierPayment(auth, groupId);
}

/** Historique des règlements (un règlement réparti sur plusieurs factures = une ligne). */
export async function listSupplierPayments(auth: AuthContext, rawQuery: unknown) {
  const query = listSupplierPaymentsQuerySchema.parse(rawQuery);
  const paidAt = dayRange(query.from, query.to);
  const base: Prisma.SupplierPaymentWhereInput = {
    companyId: auth.companyId,
    ...(ownOnly(auth) && { createdById: auth.userId }),
    ...(query.supplierId && { supplierId: query.supplierId }),
    ...(query.paymentMethodId && { paymentMethodId: query.paymentMethodId }),
    ...(paidAt && { paidAt }),
    ...(query.q && {
      OR: [
        { reference: { contains: query.q, mode: "insensitive" } },
        { supplier: { name: { contains: query.q, mode: "insensitive" } } },
        { supplierInvoice: { number: { contains: query.q, mode: "insensitive" } } },
        { supplierInvoice: { reference: { contains: query.q, mode: "insensitive" } } },
      ],
    }),
  };
  // Une ligne par règlement : la première ligne de chaque groupe porte l'identifiant du groupe.
  const anchors: Prisma.SupplierPaymentWhereInput = { ...base, groupId: { equals: prisma.supplierPayment.fields.id } };
  const [rows, total, sum] = await Promise.all([
    prisma.supplierPayment.findMany({ where: anchors, include: { supplier: { select: { id: true, name: true } } }, orderBy: [{ paidAt: "desc" }, { id: "desc" }], ...toSkipTake(query) }),
    prisma.supplierPayment.count({ where: anchors }),
    prisma.supplierPayment.aggregate({ where: { ...base, cancelledAt: null }, _sum: { amount: true } }),
  ]);
  const groups = rows.map((r) => r.id);
  const [totals, refs, methods, names] = await Promise.all([
    prisma.supplierPayment.groupBy({ by: ["groupId"], where: { groupId: { in: groups } }, _sum: { amount: true } }),
    prisma.supplierPayment.findMany({ where: { groupId: { in: groups }, supplierInvoiceId: { not: null } }, select: { groupId: true, supplierInvoice: { select: { number: true } } } }),
    methodNames(rows.map((r) => r.paymentMethodId)),
    userNames(rows.map((r) => r.createdById)),
  ]);
  const totalBy = new Map(totals.map((t) => [t.groupId, Number(t._sum.amount ?? 0)]));
  return {
    ...toPage(
      rows.map((r) => ({
        id: r.id,
        paidAt: r.paidAt,
        supplier: r.supplier,
        method: methods.get(r.paymentMethodId) ?? "—",
        reference: r.reference,
        amount: totalBy.get(r.id) ?? Number(r.amount),
        invoices: refs.filter((x) => x.groupId === r.id).map((x) => x.supplierInvoice!.number),
        inCashSession: r.cashSessionId !== null,
        createdBy: names.get(r.createdById) ?? "—",
        cancelled: r.cancelledAt !== null,
      })),
      total,
      query,
    ),
    /** Total réglé (hors règlements annulés), mêmes filtres. */
    summary: { total: Number(sum._sum.amount ?? 0) },
  };
}
