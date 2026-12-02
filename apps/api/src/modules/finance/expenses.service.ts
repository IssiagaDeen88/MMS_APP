import {
  createExpenseSchema,
  EXPENSE_ATTACHMENT_MAX_BYTES,
  EXPENSE_ATTACHMENT_TYPES,
  EXPENSE_STATUS_LABELS,
  expenseCategorySchema,
  financeReasonSchema,
  listExpensesQuerySchema,
  updateExpenseCategorySchema,
} from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { notify } from "../../lib/notifications.js";
import { formatAmount } from "../partners/partners.shared.js";
import { assertCashAvailable } from "../../lib/cash-out.js";
import { toCsv } from "../../lib/csv.js";
import { HttpError } from "../../lib/http-error.js";
import { nextDocumentNumber } from "../../lib/numbering.js";
import { toPage, toSkipTake } from "../../lib/pagination.js";
import { prisma } from "../../lib/prisma.js";
import { resolveBranchId } from "../../lib/stock.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";
import { findOpenSession } from "../cash/cash-sessions.service.js";
import { assertMethodBalance } from "./treasury.service.js";

/**
 * Dépenses (section 4.7), numérotées DEP-… : « enregistrement des dépenses par catégorie, avec pièce
 * justificative facultative ; validation des dépenses au-delà d'un seuil défini par l'administrateur ».
 *
 * - Jusqu'au seuil (ou seuil à 0, ou auteur ayant lui-même le droit de valider) : payée aussitôt.
 * - Au-delà : « À valider » ; elle ne touche aucun solde tant qu'un responsable ne l'a pas validée.
 *   La validation fait sortir l'argent ; le rejet est motivé.
 * - L'argent sort de la caisse ouverte de celui qui paie (auteur ou validateur), s'il en a une.
 * - Jamais supprimée : annulée avec motif (une dépense payée seulement tant que sa caisse est ouverte).
 * - Sans le droit « Consulter les finances », on ne voit que ses propres dépenses.
 */

type Tx = Prisma.TransactionClient;
const notFound = () => new HttpError(404, "EXPENSE_NOT_FOUND", "Dépense introuvable.");
const today = () => new Date().toISOString().slice(0, 10);
const scopeWhere = (auth: AuthContext): Prisma.ExpenseWhereInput => (auth.permissions.has("finance.view") ? {} : { createdById: auth.userId });

// ---------------------------------------------------------------------------
// Catégories
// ---------------------------------------------------------------------------

export async function listExpenseCategories(auth: AuthContext) {
  const rows = await prisma.expenseCategory.findMany({ where: { companyId: auth.companyId }, include: { _count: { select: { expenses: true } } }, orderBy: { name: "asc" } });
  return rows.map((c) => ({ id: c.id, name: c.name, isActive: c.isActive, expensesCount: c._count.expenses }));
}

async function assertCategoryNameFree(tx: Tx, companyId: string, name: string, excludeId?: string) {
  const taken = await tx.expenseCategory.findFirst({ where: { companyId, name: { equals: name, mode: "insensitive" }, ...(excludeId && { id: { not: excludeId } }) }, select: { id: true } });
  if (taken) throw new HttpError(409, "NAME_IN_USE", `La catégorie « ${name} » existe déjà.`, [{ champ: "name", message: "Nom déjà utilisé." }]);
}

export async function createExpenseCategory(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = expenseCategorySchema.parse(rawInput);
  const created = await prisma.$transaction(async (tx) => {
    await assertCategoryNameFree(tx, auth.companyId, input.name);
    const c = await tx.expenseCategory.create({ data: { companyId: auth.companyId, name: input.name } });
    await writeAudit({ companyId: auth.companyId, userId: auth.userId, action: "expense_category.create", entityType: "ExpenseCategory", entityId: c.id, after: { nom: input.name }, meta }, tx);
    return c;
  }, TX_OPTIONS);
  return { id: created.id, name: created.name, isActive: created.isActive, expensesCount: 0 };
}

export async function updateExpenseCategory(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = updateExpenseCategorySchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const before = await tx.expenseCategory.findFirst({ where: { id, companyId: auth.companyId } });
    if (!before) throw new HttpError(404, "CATEGORY_NOT_FOUND", "Catégorie introuvable.");
    if (input.name && input.name !== before.name) await assertCategoryNameFree(tx, auth.companyId, input.name, id);
    await tx.expenseCategory.update({ where: { id }, data: { ...(input.name && { name: input.name }), ...(input.isActive !== undefined && { isActive: input.isActive }) } });
    await writeAudit({ companyId: auth.companyId, userId: auth.userId, action: "expense_category.update", entityType: "ExpenseCategory", entityId: id, before: { nom: before.name, actif: before.isActive }, after: input, meta }, tx);
  }, TX_OPTIONS);
  return (await listExpenseCategories(auth)).find((c) => c.id === id)!;
}

// ---------------------------------------------------------------------------
// Paiement d'une dépense (à la création ou à la validation)
// ---------------------------------------------------------------------------

/**
 * L'argent sort : jamais plus que le solde du mode ; depuis la caisse ouverte du payeur
 * si elle existe (contrôle du contenu en espèces).
 */
async function payOut(tx: Tx, auth: AuthContext, method: { id: string; name: string; kind: string }, amount: number) {
  await assertMethodBalance(tx, auth.companyId, method, amount);
  const session = await findOpenSession(tx, auth);
  if (session) await assertCashAvailable(tx, auth.companyId, session, method, amount);
  return session;
}

async function activeMethod(tx: Tx, auth: AuthContext, id: string) {
  const method = await tx.paymentMethod.findFirst({ where: { id, companyId: auth.companyId, isActive: true } });
  if (!method) throw new HttpError(400, "INVALID_PAYMENT_METHOD", "Mode de paiement inconnu ou désactivé.");
  return method;
}

// ---------------------------------------------------------------------------
// Saisie, validation, rejet, annulation
// ---------------------------------------------------------------------------

export async function createExpense(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = createExpenseSchema.parse(rawInput);
  if (input.expenseDate > today()) throw new HttpError(400, "INVALID_DATE", "La date de la dépense ne peut pas être dans le futur.");
  const id = await prisma.$transaction(async (tx) => {
    const category = await tx.expenseCategory.findFirst({ where: { id: input.categoryId, companyId: auth.companyId } });
    if (!category) throw new HttpError(404, "CATEGORY_NOT_FOUND", "Catégorie introuvable.");
    if (!category.isActive) throw new HttpError(409, "CATEGORY_INACTIVE", `La catégorie « ${category.name} » est désactivée.`);
    const method = await activeMethod(tx, auth, input.paymentMethodId);
    if (method.requiresReference && !input.reference) throw new HttpError(400, "REFERENCE_REQUIRED", `Indiquez la référence de la transaction ${method.name}.`);

    const company = await tx.company.findUniqueOrThrow({ where: { id: auth.companyId }, select: { expenseApprovalThreshold: true } });
    const threshold = Number(company.expenseApprovalThreshold);
    const needsApproval = threshold > 0 && input.amount > threshold && !auth.permissions.has("finance.expense_validate");
    const session = needsApproval ? null : await payOut(tx, auth, method, input.amount);

    const number = await nextDocumentNumber(tx, auth.companyId, "EXPENSE");
    const now = new Date();
    const expense = await tx.expense.create({
      data: {
        companyId: auth.companyId,
        branchId: await resolveBranchId(tx, auth.companyId, auth.branchId),
        number,
        categoryId: category.id,
        paymentMethodId: method.id,
        cashSessionId: session?.id ?? null,
        amount: BigInt(input.amount),
        description: input.description,
        expenseDate: new Date(`${input.expenseDate}T12:00:00.000Z`),
        reference: input.reference ?? null,
        status: needsApproval ? "PENDING_APPROVAL" : "APPROVED",
        paidAt: needsApproval ? null : now,
        createdById: auth.userId,
      },
      select: { id: true },
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "expense.create",
        entityType: "Expense",
        entityId: expense.id,
        after: { numero: number, categorie: category.name, montant: input.amount, mode: method.name, statut: needsApproval ? "à valider" : "payée", caisse: session?.cashRegister.name ?? null },
        meta,
      },
      tx,
    );
    if (needsApproval) {
      await notify(tx, {
        companyId: auth.companyId,
        type: "expense_pending",
        title: `Dépense à valider : ${formatAmount(input.amount)}`,
        body: `${number} · ${category.name} · ${input.description}`,
        link: `/finances/depenses?voir=${expense.id}`,
        to: { permission: "finance.expense_validate" },
        excludeUserId: auth.userId,
      });
    }
    return expense.id;
  }, TX_OPTIONS);
  return getExpense(auth, id);
}

async function lockExpense(tx: Tx, auth: AuthContext, id: string) {
  const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "expenses" WHERE "id" = ${id}::uuid AND "companyId" = ${auth.companyId}::uuid FOR UPDATE`;
  if (!row) throw notFound();
  return tx.expense.findUniqueOrThrow({ where: { id }, include: { category: { select: { name: true } } } });
}

export async function approveExpense(auth: AuthContext, id: string, meta: RequestMeta) {
  await prisma.$transaction(async (tx) => {
    const expense = await lockExpense(tx, auth, id);
    if (expense.status !== "PENDING_APPROVAL") throw new HttpError(409, "EXPENSE_NOT_PENDING", "Cette dépense n'est pas en attente de validation.");
    const method = await activeMethod(tx, auth, expense.paymentMethodId);
    const session = await payOut(tx, auth, method, Number(expense.amount));
    const now = new Date();
    await tx.expense.update({ where: { id }, data: { status: "APPROVED", approvedById: auth.userId, approvedAt: now, paidAt: now, cashSessionId: session?.id ?? null } });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "expense.approve", entityType: "Expense", entityId: id, after: { numero: expense.number, montant: Number(expense.amount), mode: method.name, caisse: session?.cashRegister.name ?? null }, meta },
      tx,
    );
  }, TX_OPTIONS);
  return getExpense(auth, id);
}

export async function rejectExpense(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = financeReasonSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const expense = await lockExpense(tx, auth, id);
    if (expense.status !== "PENDING_APPROVAL") throw new HttpError(409, "EXPENSE_NOT_PENDING", "Cette dépense n'est pas en attente de validation.");
    await tx.expense.update({ where: { id }, data: { status: "REJECTED", approvedById: auth.userId, approvedAt: new Date(), rejectReason: input.reason } });
    await writeAudit({ companyId: auth.companyId, userId: auth.userId, action: "expense.reject", entityType: "Expense", entityId: id, after: { numero: expense.number, motif: input.reason }, meta }, tx);
  }, TX_OPTIONS);
  return getExpense(auth, id);
}

/**
 * Annulation : une dépense à valider par son auteur ou un validateur ; une dépense payée par un
 * validateur seulement, et tant que la caisse d'où l'argent est sorti est ouverte.
 */
export async function cancelExpense(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = financeReasonSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const expense = await lockExpense(tx, auth, id);
    const validator = auth.permissions.has("finance.expense_validate");
    if (expense.status === "CANCELLED") throw new HttpError(409, "EXPENSE_CANCELLED", "Cette dépense est déjà annulée.");
    if (expense.status === "REJECTED") throw new HttpError(409, "EXPENSE_REJECTED", "Cette dépense a été rejetée.");
    if (expense.status === "PENDING_APPROVAL" && !validator && expense.createdById !== auth.userId) throw notFound();
    if (expense.status === "APPROVED") {
      if (!validator) throw new HttpError(403, "FORBIDDEN", "Seule une personne autorisée à valider les dépenses peut annuler une dépense payée.");
      if (expense.cashSessionId) {
        const session = await tx.cashSession.findUniqueOrThrow({ where: { id: expense.cashSessionId }, select: { status: true } });
        if (session.status !== "OPEN") throw new HttpError(409, "SESSION_CLOSED", "La caisse d'où l'argent est sorti est clôturée : la dépense ne peut plus être annulée.");
      }
    }
    await tx.expense.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: auth.userId, cancelReason: input.reason } });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "expense.cancel", entityType: "Expense", entityId: id, before: { statut: expense.status }, after: { numero: expense.number, motif: input.reason }, meta },
      tx,
    );
  }, TX_OPTIONS);
  return getExpense(auth, id);
}

// ---------------------------------------------------------------------------
// Justificatif
// ---------------------------------------------------------------------------

/** Type réel du fichier, d'après ses premiers octets (on ne se fie pas à l'en-tête envoyé). */
function sniffType(data: Buffer): (typeof EXPENSE_ATTACHMENT_TYPES)[number] | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (data.length >= 12 && data.subarray(0, 4).toString() === "RIFF" && data.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (data.length >= 5 && data.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  return null;
}

export async function setExpenseAttachment(auth: AuthContext, id: string, body: unknown, fileName: string | undefined, meta: RequestMeta) {
  if (!Buffer.isBuffer(body) || body.length === 0) throw new HttpError(400, "EMPTY_FILE", "Aucun fichier reçu.");
  if (body.length > EXPENSE_ATTACHMENT_MAX_BYTES) throw new HttpError(413, "FILE_TOO_LARGE", "Le justificatif ne doit pas dépasser 2 Mo.");
  const mimeType = sniffType(body);
  if (!mimeType) throw new HttpError(400, "INVALID_FILE", "Format non accepté : photo (JPEG, PNG, WebP) ou PDF.");
  await prisma.$transaction(async (tx) => {
    const expense = await tx.expense.findFirst({ where: { id, companyId: auth.companyId, ...scopeWhere(auth) }, select: { number: true, status: true, createdById: true } });
    if (!expense) throw notFound();
    if (expense.status === "CANCELLED" || expense.status === "REJECTED") throw new HttpError(409, "EXPENSE_CLOSED", "Dépense annulée ou rejetée : le justificatif ne peut plus être modifié.");
    if (expense.createdById !== auth.userId && !auth.permissions.has("finance.expense_validate")) throw new HttpError(403, "FORBIDDEN", "Seul l'auteur ou un validateur peut joindre un justificatif.");
    const name = (fileName ?? "justificatif").replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120) || "justificatif";
    const data = { data: new Uint8Array(body), mimeType, fileName: name, size: body.length };
    await tx.expenseAttachment.upsert({ where: { expenseId: id }, create: { expenseId: id, ...data }, update: { ...data, createdAt: new Date() } });
    await writeAudit({ companyId: auth.companyId, userId: auth.userId, action: "expense.attachment", entityType: "Expense", entityId: id, after: { numero: expense.number, fichier: name, taille: body.length }, meta }, tx);
  }, TX_OPTIONS);
  return getExpense(auth, id);
}

export async function getExpenseAttachment(auth: AuthContext, id: string) {
  const expense = await prisma.expense.findFirst({ where: { id, companyId: auth.companyId, ...scopeWhere(auth) }, select: { attachment: true } });
  if (!expense?.attachment) throw new HttpError(404, "NOT_FOUND", "Aucun justificatif.");
  return expense.attachment;
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

const include = {
  category: { select: { id: true, name: true } },
  attachment: { select: { fileName: true, mimeType: true, size: true } },
} satisfies Prisma.ExpenseInclude;
type Row = Prisma.ExpenseGetPayload<{ include: typeof include }>;

async function toDtos(auth: AuthContext, rows: Row[]) {
  const ids = [...new Set(rows.flatMap((r) => [r.createdById, r.approvedById, r.cancelledById]).filter((v): v is string => !!v))];
  const [users, methods, sessions] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } }),
    prisma.paymentMethod.findMany({ where: { companyId: auth.companyId }, select: { id: true, name: true } }),
    prisma.cashSession.findMany({ where: { id: { in: rows.map((r) => r.cashSessionId).filter((v): v is string => !!v) } }, select: { id: true, status: true, cashRegister: { select: { name: true } } } }),
  ]);
  const user = new Map(users.map((u) => [u.id, u.fullName]));
  const method = new Map(methods.map((m) => [m.id, m.name]));
  const session = new Map(sessions.map((s) => [s.id, s]));
  const validator = auth.permissions.has("finance.expense_validate");
  return rows.map((e) => {
    const s = e.cashSessionId ? session.get(e.cashSessionId) : undefined;
    return {
      id: e.id,
      number: e.number,
      status: e.status,
      statusLabel: EXPENSE_STATUS_LABELS[e.status],
      category: e.category,
      paymentMethodId: e.paymentMethodId,
      method: method.get(e.paymentMethodId) ?? "—",
      amount: Number(e.amount),
      description: e.description,
      expenseDate: e.expenseDate,
      reference: e.reference,
      paidAt: e.paidAt,
      cashRegister: s?.cashRegister.name ?? null,
      createdAt: e.createdAt,
      createdBy: user.get(e.createdById) ?? "—",
      decision: e.approvedById ? { by: user.get(e.approvedById) ?? "—", at: e.approvedAt, reason: e.rejectReason } : null,
      cancellation: e.cancelledAt ? { at: e.cancelledAt, by: user.get(e.cancelledById ?? "") ?? "—", reason: e.cancelReason } : null,
      attachment: e.attachment,
      canApprove: e.status === "PENDING_APPROVAL" && validator,
      canCancel:
        (e.status === "PENDING_APPROVAL" && (validator || e.createdById === auth.userId)) || (e.status === "APPROVED" && validator && (!s || s.status === "OPEN")),
      canAttach: (e.status === "PENDING_APPROVAL" || e.status === "APPROVED") && (validator || e.createdById === auth.userId),
    };
  });
}

export async function getExpense(auth: AuthContext, id: string) {
  const row = await prisma.expense.findFirst({ where: { id, companyId: auth.companyId, ...scopeWhere(auth) }, include });
  if (!row) throw notFound();
  return (await toDtos(auth, [row]))[0]!;
}
export type ExpenseDto = Awaited<ReturnType<typeof getExpense>>;

function listWhere(auth: AuthContext, query: ReturnType<typeof listExpensesQuerySchema.parse>): Prisma.ExpenseWhereInput {
  return {
    companyId: auth.companyId,
    ...scopeWhere(auth),
    ...(query.status && { status: query.status }),
    ...(query.categoryId && { categoryId: query.categoryId }),
    ...(query.paymentMethodId && { paymentMethodId: query.paymentMethodId }),
    ...((query.from || query.to) && {
      expenseDate: {
        ...(query.from && { gte: new Date(`${query.from}T00:00:00.000Z`) }),
        ...(query.to && { lt: new Date(new Date(`${query.to}T00:00:00.000Z`).getTime() + 86_400_000) }),
      },
    }),
    ...(query.q && {
      OR: [
        { number: { contains: query.q, mode: "insensitive" } },
        { description: { contains: query.q, mode: "insensitive" } },
        { reference: { contains: query.q, mode: "insensitive" } },
        { category: { name: { contains: query.q, mode: "insensitive" } } },
      ],
    }),
  };
}

export async function listExpenses(auth: AuthContext, rawQuery: unknown) {
  const query = listExpensesQuerySchema.parse(rawQuery);
  const where = listWhere(auth, query);
  const [rows, total, paid, pending] = await Promise.all([
    prisma.expense.findMany({ where, include, orderBy: [{ expenseDate: "desc" }, { id: "desc" }], ...toSkipTake(query) }),
    prisma.expense.count({ where }),
    prisma.expense.aggregate({ where: { ...where, status: "APPROVED" }, _sum: { amount: true } }),
    prisma.expense.aggregate({ where: { companyId: auth.companyId, ...scopeWhere(auth), status: "PENDING_APPROVAL" }, _sum: { amount: true }, _count: true }),
  ]);
  return {
    ...toPage(await toDtos(auth, rows), total, query),
    summary: { paid: Number(paid._sum.amount ?? 0), pendingCount: pending._count, pendingTotal: Number(pending._sum.amount ?? 0) },
  };
}

export async function exportExpensesCsv(auth: AuthContext, rawQuery: unknown): Promise<string> {
  const query = listExpensesQuerySchema.parse({ ...(rawQuery as object), page: 1, pageSize: 100 });
  const rows = await prisma.expense.findMany({ where: listWhere(auth, query), include, orderBy: [{ expenseDate: "asc" }, { id: "asc" }], take: 100_000 });
  return toCsv([
    ["Dépense", "Date", "Catégorie", "Description", "Mode", "Référence", "Montant (GNF)", "État", "Saisie par", "Justificatif"],
    ...(await toDtos(auth, rows)).map((e) => [
      e.number,
      e.expenseDate.toISOString().slice(0, 10),
      e.category.name,
      e.description,
      e.method,
      e.reference ?? "",
      e.amount,
      e.statusLabel,
      e.createdBy,
      e.attachment ? "Oui" : "Non",
    ]),
  ]);
}
