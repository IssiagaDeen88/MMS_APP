import { balanceEntriesQuerySchema, createSupplierSchema, listSuppliersQuerySchema, updateSupplierSchema } from "@micka/shared";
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

const supplierSelect = {
  id: true,
  name: true,
  contactName: true,
  phone: true,
  email: true,
  address: true,
  paymentTerms: true,
  notes: true,
  balance: true,
  isActive: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.SupplierSelect;

type SupplierRow = Prisma.SupplierGetPayload<{ select: typeof supplierSelect }>;

/** balance : montant que NOUS devons au fournisseur (dette). */
export const toSupplier = (row: SupplierRow) => ({ ...row, balance: Number(row.balance) });
export type SupplierDto = ReturnType<typeof toSupplier>;

const notFound = () => new HttpError(404, "SUPPLIER_NOT_FOUND", "Fournisseur introuvable.");

async function assertPhoneFree(tx: Tx, companyId: string, phone: string | null | undefined, allowDuplicate: boolean | undefined, excludeId?: string) {
  if (!phone || allowDuplicate) return;
  const taken = await tx.supplier.findFirst({
    where: { companyId, phone, archivedAt: null, ...(excludeId && { id: { not: excludeId } }) },
    select: { id: true, name: true },
  });
  if (taken) {
    throw new HttpError(409, "PHONE_IN_USE", `Ce numéro est déjà celui du fournisseur « ${taken.name} ».`, [
      { champ: "phone", message: `Déjà utilisé par « ${taken.name} ».`, existing: taken },
    ]);
  }
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

function listWhere(auth: AuthContext, query: ReturnType<typeof listSuppliersQuerySchema.parse>): Prisma.SupplierWhereInput {
  const where: Prisma.SupplierWhereInput = { companyId: auth.companyId };
  if (query.status === "active") where.archivedAt = null;
  if (query.status === "archived") where.archivedAt = { not: null };
  if (query.q) {
    const phone = phoneSearch(query.q);
    where.OR = [
      { name: { contains: query.q, mode: "insensitive" } },
      { contactName: { contains: query.q, mode: "insensitive" } },
      { email: { contains: query.q, mode: "insensitive" } },
      ...(phone ? [{ phone: { contains: phone } }] : []),
    ];
  }
  if (query.balance === "due") where.balance = { gt: 0 };
  return where;
}

export async function listSuppliers(auth: AuthContext, rawQuery: unknown) {
  const query = listSuppliersQuerySchema.parse(rawQuery);
  const where = listWhere(auth, query);
  const [rows, total, due] = await Promise.all([
    prisma.supplier.findMany({ where, select: supplierSelect, orderBy: [{ name: "asc" }, { id: "asc" }], ...toSkipTake(query) }),
    prisma.supplier.count({ where }),
    prisma.supplier.aggregate({ where: { companyId: auth.companyId, archivedAt: null, balance: { gt: 0 } }, _sum: { balance: true }, _count: true }),
  ]);
  return {
    ...toPage(rows.map(toSupplier), total, query),
    /** Fournisseurs actifs : total de nos dettes. */
    summary: { totalDue: Number(due._sum.balance ?? 0), dueCount: due._count },
  };
}

export async function getSupplier(auth: AuthContext, id: string) {
  const row = await prisma.supplier.findFirst({ where: { id, companyId: auth.companyId }, select: supplierSelect });
  if (!row) throw notFound();
  return toSupplier(row);
}

export async function listSupplierBalanceEntries(auth: AuthContext, id: string, rawQuery: unknown) {
  const query = balanceEntriesQuerySchema.parse(rawQuery);
  await getSupplier(auth, id);
  const where = { companyId: auth.companyId, supplierId: id };
  const [rows, total] = await Promise.all([
    prisma.balanceEntry.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], ...toSkipTake(query) }),
    prisma.balanceEntry.count({ where }),
  ]);
  return toPage(await withAuthors(rows), total, query);
}

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------

export async function createSupplier(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = createSupplierSchema.parse(rawInput);
  const id = await prisma.$transaction(async (tx) => {
    await assertPhoneFree(tx, auth.companyId, input.phone, input.allowDuplicatePhone);
    const supplier = await tx.supplier.create({
      data: {
        companyId: auth.companyId,
        name: input.name,
        contactName: input.contactName ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        address: input.address ?? null,
        paymentTerms: input.paymentTerms ?? null,
        notes: input.notes ?? null,
        createdById: auth.userId,
      },
      select: { id: true },
    });
    if (input.openingBalance) {
      await recordBalanceEntry(tx, {
        companyId: auth.companyId,
        party: { kind: "supplier", id: supplier.id },
        type: "OPENING_BALANCE",
        amount: input.openingBalance,
        reason: "Solde de départ",
        sourceType: "supplier.create",
        sourceId: supplier.id,
        userId: auth.userId,
      });
    }
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "supplier.create",
        entityType: "Supplier",
        entityId: supplier.id,
        after: { nom: input.name, telephone: input.phone ?? null, ...(input.openingBalance && { soldeDepart: input.openingBalance }) },
        meta,
      },
      tx,
    );
    return supplier.id;
  }, TX_OPTIONS);
  return getSupplier(auth, id);
}

const EDITABLE = ["name", "contactName", "phone", "email", "address", "paymentTerms", "notes"] as const;

export async function updateSupplier(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = updateSupplierSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const before = await tx.supplier.findFirst({ where: { id, companyId: auth.companyId }, select: supplierSelect });
    if (!before) throw notFound();
    if (input.phone !== undefined && input.phone !== before.phone) await assertPhoneFree(tx, auth.companyId, input.phone, input.allowDuplicatePhone, id);

    const data: Record<string, unknown> = {};
    const changedBefore: Record<string, unknown> = {};
    for (const key of EDITABLE) {
      const value = input[key];
      if (value === undefined || value === before[key]) continue;
      changedBefore[key] = before[key];
      data[key] = value;
    }
    if (Object.keys(data).length === 0) return;
    await tx.supplier.update({ where: { id }, data });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "supplier.update",
        entityType: "Supplier",
        entityId: id,
        before: changedBefore as Prisma.InputJsonValue,
        after: { nom: input.name ?? before.name, ...data } as Prisma.InputJsonValue,
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);
  return getSupplier(auth, id);
}

export async function setSupplierArchived(auth: AuthContext, id: string, archived: boolean, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const supplier = await tx.supplier.findFirst({ where: { id, companyId: auth.companyId }, select: { name: true, balance: true, archivedAt: true } });
    if (!supplier) throw notFound();
    if (archived === (supplier.archivedAt !== null)) return;
    if (archived && supplier.balance !== 0n) {
      const balance = Number(supplier.balance);
      throw new HttpError(
        409,
        "BALANCE_NOT_ZERO",
        balance > 0
          ? `Nous devons encore ${formatAmount(balance)} à « ${supplier.name} » : la dette doit être réglée avant l'archivage.`
          : `« ${supplier.name} » nous doit ${formatAmount(-balance)} (avoir) : il doit être soldé avant l'archivage.`,
      );
    }
    await tx.supplier.update({ where: { id }, data: { archivedAt: archived ? new Date() : null, isActive: !archived } });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: archived ? "supplier.archive" : "supplier.restore", entityType: "Supplier", entityId: id, after: { nom: supplier.name }, meta },
      tx,
    );
  }, TX_OPTIONS);
  return getSupplier(auth, id);
}

export async function exportSuppliersCsv(auth: AuthContext, rawQuery: unknown): Promise<string> {
  const query = listSuppliersQuerySchema.parse({ ...(rawQuery as object), page: 1, pageSize: 100 });
  const rows = await prisma.supplier.findMany({ where: listWhere(auth, query), select: supplierSelect, orderBy: [{ name: "asc" }, { id: "asc" }], take: 50_000 });
  return toCsv([
    ["Nom", "Contact", "Téléphone", "E-mail", "Adresse", "Conditions de paiement", "Notes", "Solde dû (GNF)", "État"],
    ...rows.map((s) => [s.name, s.contactName ?? "", s.phone ?? "", s.email ?? "", s.address ?? "", s.paymentTerms ?? "", s.notes ?? "", Number(s.balance), s.archivedAt ? "Archivé" : "Actif"]),
  ]);
}
