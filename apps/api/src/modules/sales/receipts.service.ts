import { customerPaymentSchema } from "@micka/shared";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { notify } from "../../lib/notifications.js";
import { recordBalanceEntry } from "../../lib/balances.js";
import { HttpError } from "../../lib/http-error.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { prisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../types/express.js";
import { findOpenSession } from "../cash/cash-sessions.service.js";
import { formatAmount } from "../partners/partners.shared.js";
import { paymentStatusOf } from "./returns.service.js";

/**
 * Règlement d'une créance client (section 4.7) : « une vente à crédit n'est pas un encaissement ;
 * son règlement est rattaché à un mode de paiement ».
 * - Encaissé dans la session de caisse ouverte de l'utilisateur.
 * - Affecté automatiquement aux factures impayées et aux prestations livrées à crédit LES PLUS ANCIENNES
 *   (elles passent à « Payée ») ; le surplus éventuel couvre le solde de départ du client.
 * - Reçu numéroté REC-… ; toutes les lignes de paiement d'un règlement partagent ce numéro.
 */

const TX = { maxWait: 15_000, timeout: 60_000 } as const;

export async function recordCustomerPayment(auth: AuthContext, customerId: string, rawInput: unknown, meta: RequestMeta) {
  const input = customerPaymentSchema.parse(rawInput);
  const firstPaymentId = await prisma.$transaction(async (tx) => {
    const [customer] = await tx.$queryRaw<{ name: string; balance: bigint; archivedAt: Date | null }[]>`
      SELECT "name", "balance", "archivedAt" FROM "customers" WHERE "id" = ${customerId}::uuid AND "companyId" = ${auth.companyId}::uuid FOR UPDATE`;
    if (!customer) throw new HttpError(404, "CUSTOMER_NOT_FOUND", "Client introuvable.");
    const balance = Number(customer.balance);
    if (balance <= 0) throw new HttpError(409, "NOTHING_DUE", `« ${customer.name} » ne doit rien.`);
    if (input.amount > balance) {
      throw new HttpError(400, "OVERPAYMENT", `« ${customer.name} » doit ${formatAmount(balance)} : le règlement ne peut pas dépasser ce montant.`, { balance });
    }

    const session = await findOpenSession(tx, auth);
    if (!session) throw new HttpError(409, "NO_CASH_SESSION", "Ouvrez une session de caisse avant d'encaisser un règlement.");
    const method = await tx.paymentMethod.findFirst({ where: { id: input.paymentMethodId, companyId: auth.companyId, isActive: true } });
    if (!method) throw new HttpError(400, "INVALID_PAYMENT_METHOD", "Mode de paiement inconnu ou désactivé.");
    if (method.requiresReference && !input.reference) throw new HttpError(400, "REFERENCE_REQUIRED", `Indiquez la référence de la transaction ${method.name}.`);
    if (input.tendered !== undefined && input.tendered < input.amount) throw new HttpError(400, "INVALID_TENDERED", "Le montant remis est inférieur au montant réglé.");

    const receiptNumber = await nextDocumentNumber(tx, auth.companyId, "RECEIPT");
    const branchId = session.cashRegister ? (await tx.cashRegister.findUniqueOrThrow({ where: { id: session.cashRegister.id }, select: { branchId: true } })).branchId : null;

    // Factures impayées, de la plus ancienne à la plus récente (verrouillées).
    const unpaid = await tx.$queryRaw<{ id: string; number: string; total: bigint; returnedAmount: bigint; paidAmount: bigint }[]>`
      SELECT "id", "number", "total", "returnedAmount", "paidAmount" FROM "sales"
      WHERE "companyId" = ${auth.companyId}::uuid AND "customerId" = ${customerId}::uuid AND "status" <> 'CANCELLED'
        AND "total" - "returnedAmount" - "paidAmount" > 0
      ORDER BY "createdAt" ASC, "id" ASC
      FOR UPDATE`;

    // Prestations livrées avec un reste dû (passé en créance), verrouillées elles aussi.
    const services = await tx.$queryRaw<{ id: string; number: string; total: bigint; paidAmount: bigint; deliveredAt: Date }[]>`
      SELECT "id", "number", "total", "paidAmount", "deliveredAt" FROM "service_orders"
      WHERE "companyId" = ${auth.companyId}::uuid AND "customerId" = ${customerId}::uuid AND "status" = 'DELIVERED'
        AND "total" - "paidAmount" > 0
      ORDER BY "deliveredAt" ASC, "id" ASC
      FOR UPDATE`;
    const saleDates = new Map(
      unpaid.length ? (await tx.sale.findMany({ where: { id: { in: unpaid.map((u) => u.id) } }, select: { id: true, createdAt: true } })).map((x) => [x.id, x.createdAt.getTime()]) : [],
    );
    const debts = [
      ...unpaid.map((sale) => ({ kind: "sale" as const, sale, at: saleDates.get(sale.id) ?? 0 })),
      ...services.map((service) => ({ kind: "service" as const, service, at: service.deliveredAt.getTime() })),
    ].sort((a, b) => a.at - b.at);

    let remaining = input.amount;
    const allocations: { saleId: string | null; serviceOrderId: string | null; number: string | null; amount: number }[] = [];
    for (const debt of debts) {
      if (remaining <= 0) break;
      if (debt.kind === "sale") {
        const sale = debt.sale;
        const part = Math.min(Number(sale.total - sale.returnedAmount - sale.paidAmount), remaining);
        allocations.push({ saleId: sale.id, serviceOrderId: null, number: sale.number, amount: part });
        const paid = sale.paidAmount + BigInt(part);
        await tx.sale.update({ where: { id: sale.id }, data: { paidAmount: paid, paymentStatus: paymentStatusOf(sale.total, sale.returnedAmount, paid) } });
        remaining -= part;
      } else {
        const service = debt.service;
        const part = Math.min(Number(service.total - service.paidAmount), remaining);
        allocations.push({ saleId: null, serviceOrderId: service.id, number: service.number, amount: part });
        await tx.serviceOrder.update({ where: { id: service.id }, data: { paidAmount: { increment: BigInt(part) } } });
        remaining -= part;
      }
    }
    if (remaining > 0) allocations.push({ saleId: null, serviceOrderId: null, number: null, amount: remaining }); // solde de départ

    let firstId: string | null = null;
    for (const [index, a] of allocations.entries()) {
      const payment = await tx.payment.create({
        data: {
          companyId: auth.companyId,
          branchId: branchId ?? (await tx.branch.findFirstOrThrow({ where: { companyId: auth.companyId }, select: { id: true } })).id,
          paymentMethodId: method.id,
          amount: BigInt(a.amount),
          // Le montant remis (espèces) est porté par la première ligne du reçu.
          amountTendered: index === 0 && method.kind === "CASH" && input.tendered !== undefined ? BigInt(input.tendered - (input.amount - a.amount)) : null,
          reference: input.reference ?? null,
          receiptNumber,
          saleId: a.saleId,
          serviceOrderId: a.serviceOrderId,
          customerId,
          cashSessionId: session.id,
          receivedById: auth.userId,
        },
        select: { id: true },
      });
      firstId ??= payment.id;
    }

    await recordBalanceEntry(tx, {
      companyId: auth.companyId,
      party: { kind: "customer", id: customerId },
      type: "CUSTOMER_PAYMENT",
      amount: -input.amount,
      reason: `Règlement ${receiptNumber} (${method.name})`,
      sourceType: "receipt",
      sourceId: firstId,
      userId: auth.userId,
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "customer.payment",
        entityType: "Customer",
        entityId: customerId,
        after: {
          recu: receiptNumber,
          client: customer.name,
          montant: input.amount,
          mode: method.name,
          factures: allocations.map((a) => ({ facture: a.number ?? "Solde de départ", montant: a.amount })),
          soldeApres: balance - input.amount,
        },
        meta,
      },
      tx,
    );
    await notify(tx, {
      companyId: auth.companyId,
      type: "payment",
      title: `Règlement de ${customer.name} : ${formatAmount(input.amount)}`,
      body: `Reçu ${receiptNumber} (${method.name}). Reste dû : ${formatAmount(balance - input.amount)}.`,
      link: `/clients/${customerId}`,
      to: { permission: "finance.view" },
      excludeUserId: auth.userId,
    });
    return firstId!;
  }, TX);
  return getReceipt(auth, firstPaymentId);
}

/** Reçu d'un règlement, retrouvé par l'une de ses lignes de paiement. */
export async function getReceipt(auth: AuthContext, paymentId: string) {
  const anchor = await prisma.payment.findFirst({ where: { id: paymentId, companyId: auth.companyId }, select: { receiptNumber: true } });
  if (!anchor?.receiptNumber) throw new HttpError(404, "RECEIPT_NOT_FOUND", "Reçu introuvable.");
  const lines = await prisma.payment.findMany({
    where: { companyId: auth.companyId, receiptNumber: anchor.receiptNumber },
    orderBy: { id: "asc" },
    include: {
      sale: { select: { id: true, number: true, createdAt: true, total: true } },
      serviceOrder: { select: { id: true, number: true, createdAt: true, service: { select: { name: true } } } },
      customer: { select: { id: true, name: true, phone: true, address: true, balance: true } },
    },
  });
  const first = lines[0]!;
  const [method, cashier, company, entry] = await Promise.all([
    prisma.paymentMethod.findUnique({ where: { id: first.paymentMethodId }, select: { name: true, kind: true } }),
    prisma.user.findUnique({ where: { id: first.receivedById }, select: { fullName: true } }),
    prisma.company.findUniqueOrThrow({
      where: { id: auth.companyId },
      select: { name: true, legalName: true, nif: true, rccm: true, address: true, phone: true, email: true, logoUrl: true, invoiceFooter: true, receiptFooter: true, vatEnabled: true },
    }),
    prisma.balanceEntry.findFirst({ where: { sourceType: "receipt", sourceId: first.id }, select: { balanceAfter: true } }),
  ]);
  const amount = lines.reduce((s, l) => s + Number(l.amount), 0);
  return {
    id: first.id,
    number: anchor.receiptNumber,
    createdAt: first.createdAt,
    cancelled: first.cancelledAt !== null,
    customer: first.customer && { id: first.customer.id, name: first.customer.name, phone: first.customer.phone, address: first.customer.address },
    method: method?.name ?? "—",
    kind: method?.kind ?? "OTHER",
    reference: first.reference,
    amount,
    tendered: first.amountTendered === null ? null : Number(first.amountTendered) + (amount - Number(first.amount)),
    change: first.amountTendered === null ? 0 : Number(first.amountTendered) - Number(first.amount),
    allocations: lines.map((l) => ({
      /** sale : facture ; service : prestation ; opening : solde de départ. */
      kind: l.sale ? ("sale" as const) : l.serviceOrder ? ("service" as const) : ("opening" as const),
      saleId: l.sale?.id ?? null,
      serviceOrderId: l.serviceOrder?.id ?? null,
      number: l.sale?.number ?? l.serviceOrder?.number ?? null,
      label: l.serviceOrder ? l.serviceOrder.service.name : null,
      date: l.sale?.createdAt ?? l.serviceOrder?.createdAt ?? null,
      amount: Number(l.amount),
    })),
    balanceAfter: entry ? Number(entry.balanceAfter) : null,
    cashier: cashier?.fullName ?? "—",
    company,
  };
}
export type ReceiptDto = Awaited<ReturnType<typeof getReceipt>>;
