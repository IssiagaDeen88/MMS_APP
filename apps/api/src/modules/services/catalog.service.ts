import { createServiceSchema, listServicesQuerySchema, serviceCategorySchema, updateServiceCategorySchema, updateServiceSchema } from "@micka/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import type { AuthContext } from "../../types/express.js";

/**
 * Catalogue des services (section 4.5) : catégories, prestations proposées et tarifs.
 * Rien n'est supprimé : un service ou une catégorie se désactive (les prestations passées le gardent).
 */

type Tx = Prisma.TransactionClient;

// ---------------------------------------------------------------------------
// Catégories
// ---------------------------------------------------------------------------

export async function listServiceCategories(auth: AuthContext) {
  const rows = await prisma.serviceCategory.findMany({
    where: { companyId: auth.companyId },
    include: { _count: { select: { services: true } } },
    orderBy: { name: "asc" },
  });
  return rows.map((c) => ({ id: c.id, name: c.name, isActive: c.isActive, servicesCount: c._count.services }));
}

async function assertCategoryNameFree(tx: Tx, companyId: string, name: string, excludeId?: string) {
  const taken = await tx.serviceCategory.findFirst({
    where: { companyId, name: { equals: name, mode: "insensitive" }, ...(excludeId && { id: { not: excludeId } }) },
    select: { id: true },
  });
  if (taken) throw new HttpError(409, "NAME_IN_USE", `La catégorie « ${name} » existe déjà.`, [{ champ: "name", message: "Nom déjà utilisé." }]);
}

export async function createServiceCategory(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = serviceCategorySchema.parse(rawInput);
  const category = await prisma.$transaction(async (tx) => {
    await assertCategoryNameFree(tx, auth.companyId, input.name);
    const created = await tx.serviceCategory.create({ data: { companyId: auth.companyId, name: input.name } });
    await writeAudit({ companyId: auth.companyId, userId: auth.userId, action: "service_category.create", entityType: "ServiceCategory", entityId: created.id, after: { nom: input.name }, meta }, tx);
    return created;
  }, TX_OPTIONS);
  return { id: category.id, name: category.name, isActive: category.isActive, servicesCount: 0 };
}

export async function updateServiceCategory(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = updateServiceCategorySchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const before = await tx.serviceCategory.findFirst({ where: { id, companyId: auth.companyId } });
    if (!before) throw new HttpError(404, "CATEGORY_NOT_FOUND", "Catégorie introuvable.");
    if (input.name && input.name !== before.name) await assertCategoryNameFree(tx, auth.companyId, input.name, id);
    await tx.serviceCategory.update({ where: { id }, data: { ...(input.name && { name: input.name }), ...(input.isActive !== undefined && { isActive: input.isActive }) } });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "service_category.update", entityType: "ServiceCategory", entityId: id, before: { nom: before.name, actif: before.isActive }, after: input, meta },
      tx,
    );
  }, TX_OPTIONS);
  return (await listServiceCategories(auth)).find((c) => c.id === id)!;
}

// ---------------------------------------------------------------------------
// Services
// ---------------------------------------------------------------------------

const serviceInclude = { category: { select: { id: true, name: true } }, _count: { select: { orders: true } } } satisfies Prisma.ServiceInclude;
type ServiceRow = Prisma.ServiceGetPayload<{ include: typeof serviceInclude }>;

const toService = (s: ServiceRow) => ({
  id: s.id,
  name: s.name,
  description: s.description,
  price: Number(s.price),
  isActive: s.isActive,
  category: s.category,
  ordersCount: s._count.orders,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
});
export type ServiceDto = ReturnType<typeof toService>;

export async function listServices(auth: AuthContext, rawQuery: unknown) {
  const query = listServicesQuerySchema.parse(rawQuery);
  const rows = await prisma.service.findMany({
    where: {
      companyId: auth.companyId,
      ...(query.status === "active" && { isActive: true }),
      ...(query.categoryId && { categoryId: query.categoryId }),
      ...(query.q && { OR: [{ name: { contains: query.q, mode: "insensitive" } }, { description: { contains: query.q, mode: "insensitive" } }] }),
    },
    include: serviceInclude,
    orderBy: [{ name: "asc" }],
    take: 500,
  });
  return rows.map(toService);
}

export async function getService(auth: AuthContext, id: string) {
  const row = await prisma.service.findFirst({ where: { id, companyId: auth.companyId }, include: serviceInclude });
  if (!row) throw new HttpError(404, "SERVICE_NOT_FOUND", "Service introuvable.");
  return toService(row);
}

async function checkService(tx: Tx, companyId: string, input: { name?: string | undefined; categoryId?: string | null | undefined }, excludeId?: string) {
  if (input.name) {
    const taken = await tx.service.findFirst({
      where: { companyId, name: { equals: input.name, mode: "insensitive" }, ...(excludeId && { id: { not: excludeId } }) },
      select: { id: true },
    });
    if (taken) throw new HttpError(409, "NAME_IN_USE", `Le service « ${input.name} » existe déjà.`, [{ champ: "name", message: "Nom déjà utilisé." }]);
  }
  if (input.categoryId) {
    const category = await tx.serviceCategory.findFirst({ where: { id: input.categoryId, companyId }, select: { id: true } });
    if (!category) throw new HttpError(400, "CATEGORY_NOT_FOUND", "Catégorie introuvable.", [{ champ: "categoryId", message: "Catégorie introuvable." }]);
  }
}

export async function createService(auth: AuthContext, rawInput: unknown, meta: RequestMeta) {
  const input = createServiceSchema.parse(rawInput);
  const id = await prisma.$transaction(async (tx) => {
    await checkService(tx, auth.companyId, input);
    const service = await tx.service.create({
      data: { companyId: auth.companyId, name: input.name, categoryId: input.categoryId ?? null, description: input.description ?? null, price: BigInt(input.price) },
      select: { id: true },
    });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "service.create", entityType: "Service", entityId: service.id, after: { nom: input.name, tarif: input.price }, meta },
      tx,
    );
    return service.id;
  }, TX_OPTIONS);
  return getService(auth, id);
}

export async function updateService(auth: AuthContext, id: string, rawInput: unknown, meta: RequestMeta) {
  const input = updateServiceSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const before = await tx.service.findFirst({ where: { id, companyId: auth.companyId } });
    if (!before) throw new HttpError(404, "SERVICE_NOT_FOUND", "Service introuvable.");
    await checkService(tx, auth.companyId, { name: input.name !== before.name ? input.name : undefined, categoryId: input.categoryId }, id);
    await tx.service.update({
      where: { id },
      data: {
        ...(input.name !== undefined && { name: input.name }),
        ...(input.categoryId !== undefined && { categoryId: input.categoryId }),
        ...(input.description !== undefined && { description: input.description }),
        ...(input.price !== undefined && { price: BigInt(input.price) }),
        ...(input.isActive !== undefined && { isActive: input.isActive }),
      },
    });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "service.update",
        entityType: "Service",
        entityId: id,
        before: { nom: before.name, tarif: Number(before.price), actif: before.isActive },
        after: input as Prisma.InputJsonValue,
        meta,
      },
      tx,
    );
  }, TX_OPTIONS);
  return getService(auth, id);
}
