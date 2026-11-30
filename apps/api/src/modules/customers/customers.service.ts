import {
  balanceEntriesQuerySchema,
  createCustomerSchema,
  listCustomersQuerySchema,
  updateCustomerSchema,
} from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { recordBalanceEntry } from "../../lib/balances.js";
import { toCsv } from "../../lib/csv.js";
import { HttpError } from "../../lib/http-error.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";
import { formatAmount, phoneSearch, withAuthors } from "../partners/partners.shared.js";

type Tx = Prisma.TransactionClient;

// ---------------------------------------------------------------------------
// Mise en forme
// ---------------------------------------------------------------------------

const customerSelect = {
  id: true,
  name: true,
  phone: true,
  email: true,
  address: true,
  notes: true,
  creditLimit: true,
  balance: true,
  isActive: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CustomerSelect;

type CustomerRow = Prisma.CustomerGetPayload<{ select: typeof customerSelect }>;

export function toCustomer(row: CustomerRow) {
  const creditLimit = Number(row.creditLimit);
  const balance = Number(row.balance);
  return {
    ...row,
    creditLimit,
    /** Montant que le client doit (créance). */
    balance,
    /** Crédit encore utilisable pour une vente à crédit. */
    availableCredit: Math.max(0, creditLimit - balance),
    /** Créance au-delà du plafond autorisé. */
    overLimit: balance > 0 && balance > creditLimit,
  };
}
export type CustomerDto = ReturnType<typeof toCustomer>;

const notFound = () => new HttpError(404, "CUSTOMER_NOT_FOUND", "Client introuvable.");

/**
 * Téléphone déjà utilisé par un autre client actif : avertissement (409) que l'on peut passer outre
 * (membres d'une même famille, standard d'une entreprise…).
 */
async function assertPhoneFree(tx: Tx, companyId: string, phone: string | null | undefined, allowDuplicate: boolean | undefined, excludeId?: string) {
  if (!phone || allowDuplicate) return;
  const taken = await tx.customer.findFirst({
    where: { companyId, phone, archivedAt: null, ...(excludeId && { id: { not: excludeId } }) },
    select: { id: true, name: true },
  });
  if (taken) {
    throw new HttpError(409, "PHONE_IN_USE", `Ce numéro est déjà celui du client « ${taken.name} ».`, [
      { champ: "phone", message: `Déjà utilisé par « ${taken.name} ».`, existing: taken },
    ]);
  }
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

function listWhere(auth: AuthContext, query: ReturnType<typeof listCustomersQuerySchema.parse>): Prisma.CustomerWhereInput {
  const where: Prisma.CustomerWhereInput = { companyId: auth.companyId };
  if (query.status === "active") where.archivedAt = null;
  if (query.status === "archived") where.archivedAt = { not: null };
  if (query.q) {
    const phone = phoneSearch(query.q);
    where.OR = [
      { name: { contains: query.q, mode: "insensitive" } },
      { email: { contains: query.q, mode: "insensitive" } },
      ...(phone ? [{ phone: { contains: phone } }] : []),
    ];
  }
  if (query.balance === "due") where.balance = { gt: 0 };
  if (query.balance === "over_limit") where.AND = [{ balance: { gt: 0 } }, { balance: { gt: prisma.customer.fields.creditLimit } }];
  return where;
}

export async function listCustomers(auth: AuthContext, rawQuery: unknown) {
  const query = listCustomersQuerySchema.parse(rawQuery);
  const where = listWhere(auth, query);
  const active = { companyId: auth.companyId, archivedAt: null };
  const [rows, total, due, overLimit] = await Promise.all([
    prisma.customer.findMany({ where, select: customerSelect, orderBy: [{ name: "asc" }, { id: "asc" }], ...toSkipTake(query) }),
    prisma.customer.count({ where }),
    prisma.customer.aggregate({ where: { ...active, balance: { gt: 0 } }, _sum: { balance: true }, _count: true }),
    prisma.customer.count({ where: { ...active, AND: [{ balance: { gt: 0 } }, { balance: { gt: prisma.customer.fields.creditLimit } }] } }),
  ]);
  return {
    ...toPage(rows.map(toCustomer), total, query),
    /** Clients actifs : total des créances et alertes. */
    summary: { totalDue: Number(due._sum.balance ?? 0), dueCount: due._count, overLimitCount: overLimit },
  };
}

export async function getCustomer(auth: AuthContext, id: string) {
  const row = await prisma.customer.findFirst({ where: { id, companyId: auth.companyId }, select: customerSelect });
  if (!row) throw notFound();
  return toCustomer(row);
}

/** Historique du solde (registre), du plus récent au plus ancien. */
export async function listCustomerBalanceEntries(auth: AuthContext, id: string, rawQuery: unknown) {
  const query = balanceEntriesQuerySchema.parse(rawQuery);
  await getCustomer(auth, id);
  const where = { companyId: auth.companyId, customerId: id };
  const [rows, total] = await Promise.all([
    prisma.balanceEntry.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], ...toSkipTake(query) }),
    prisma.balanceEntry.count({ where }),
  ]);
  return toPage(await withAuthors(rows), total, query);
}

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------

/** Le plafond de crédit (vente à crédit) se fixe avec un droit à part : « Modifier un client » ne suffit pas. */
function assertCanSetCreditLimit(auth: AuthContext) {
  if (auth.permissions.has("customers.credit_limit")) return;
  throw new HttpError(403, "FORBIDDEN", "Vous n'avez pas le droit de modifier le plafond de crédit d'un client.", [
    { champ: "creditLimit", message: "Droit « Modifier le plafond de crédit d'un client » requis." },
  ]);
}

export async function createCustomer(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = createCustomerSchema.parse(rawInput);
  if (input.creditLimit > 0) assertCanSetCreditLimit(auth);
  const id = await prisma.$transaction(async (tx) => {
    await assertPhoneFree(tx, auth.companyId, input.phone, input.allowDuplicatePhone);
    const customer = await tx.customer.create({
      data: {
        companyId: auth.companyId,
        name: input.name,
        phone: input.phone ?? null,
        email: input.email ?? null,
        address: input.address ?? null,
        notes: input.notes ?? null,
        creditLimit: BigInt(input.creditLimit),
        createdById: auth.userId,
      },
      select: { id: true },
    });
    if (input.openingBalance) {
      await recordBalanceEntry(tx, {
        companyId: auth.companyId,
        party: { kind: "customer", id: customer.id },
        type: "OPENING_BALANCE",
        amount: input.openingBalance,
        reason: "Solde de départ",
        sourceType: "customer.create",
        sourceId: customer.id,
        userId: auth.userId,
      });
    }
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "customer.create",
        entityType: "Customer",
        entityId: customer.id,
        after: { nom: input.name, telephone: input.phone ?? null, plafond: input.creditLimit, ...(input.openingBalance && { soldeDepart: input.openingBalance }) },
        meta,
      },
      tx,
    );
    return customer.id;
  }, TX_OPTIONS);
  return getCustomer(auth, id);
}

const EDITABLE = ["name", "phone", "email", "address", "notes", "creditLimit"] as const;

export async function updateCustomer(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = updateCustomerSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const before = await tx.customer.findFirst({ where: { id, companyId: auth.companyId }, select: customerSelect });
    if (!before) throw notFound();
    if (input.phone !== undefined && input.phone !== before.phone) await assertPhoneFree(tx, auth.companyId, input.phone, input.allowDuplicatePhone, id);

    const data: Prisma.CustomerUpdateInput = {};
    const changedBefore: Record<string, unknown> = {};
    const changedAfter: Record<string, unknown> = {};
    for (const key of EDITABLE) {
      const value = input[key];
      if (value === undefined) continue;
      const old = key === "creditLimit" ? Number(before.creditLimit) : before[key];
      if (value === old) continue;
      if (key === "creditLimit") assertCanSetCreditLimit(auth);
      changedBefore[key] = old;
      changedAfter[key] = value;
      if (key === "creditLimit") data.creditLimit = BigInt(value as number);
      else (data as Record<string, unknown>)[key] = value;
    }
    if (Object.keys(data).length === 0) return;
    await tx.customer.update({ where: { id }, data });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "creditLimit" in changedAfter ? "customer.credit_limit" : "customer.update",
        entityType: "Customer",
        entityId: id,
        before: changedBefore as Prisma.InputJsonValue,
        after: { nom: input.name ?? before.name, ...changedAfter } as Prisma.InputJsonValue,
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);
  return getCustomer(auth, id);
}

export async function setCustomerArchived(auth: AuthContext, id: string, archived: boolean, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const customer = await tx.customer.findFirst({ where: { id, companyId: auth.companyId }, select: { name: true, balance: true, archivedAt: true } });
    if (!customer) throw notFound();
    if (archived === (customer.archivedAt !== null)) return;
    if (archived && customer.balance !== 0n) {
      const balance = Number(customer.balance);
      throw new HttpError(
        409,
        "BALANCE_NOT_ZERO",
        balance > 0
          ? `« ${customer.name} » doit encore ${formatAmount(balance)} : son solde doit être réglé avant l'archivage.`
          : `« ${customer.name} » a un avoir de ${formatAmount(-balance)} : il doit être soldé avant l'archivage.`,
      );
    }
    await tx.customer.update({ where: { id }, data: { archivedAt: archived ? new Date() : null, isActive: !archived } });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: archived ? "customer.archive" : "customer.restore", entityType: "Customer", entityId: id, after: { nom: customer.name }, meta },
      tx,
    );
  }, TX_OPTIONS);
  return getCustomer(auth, id);
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export async function exportCustomersCsv(auth: AuthContext, rawQuery: unknown): Promise<string> {
  const query = listCustomersQuerySchema.parse({ ...(rawQuery as object), page: 1, pageSize: 100 });
  const rows = await prisma.customer.findMany({ where: listWhere(auth, query), select: customerSelect, orderBy: [{ name: "asc" }, { id: "asc" }], take: 50_000 });
  return toCsv([
    ["Nom", "Téléphone", "E-mail", "Adresse", "Plafond de crédit (GNF)", "Solde dû (GNF)", "Crédit disponible (GNF)", "Notes", "État"],
    ...rows.map(toCustomer).map((c) => [c.name, c.phone ?? "", c.email ?? "", c.address ?? "", c.creditLimit, c.balance, c.availableCredit, c.notes ?? "", c.archivedAt ? "Archivé" : "Actif"]),
  ]);
}
