import { categorySchema, idSchema, updateCategorySchema } from "@micka/shared";
import { Router, type Request, type Router as ExpressRouter } from "express";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";

/** Catégories de produits, sur 2 niveaux (catégorie > sous-catégorie). */
export const categoriesRouter: ExpressRouter = Router();
categoriesRouter.use(authenticate());

type Tx = Prisma.TransactionClient;
const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });
const notFound = () => new HttpError(404, "NOT_FOUND", "Catégorie introuvable.");
const duplicate = () =>
  new HttpError(409, "DUPLICATE", "Une catégorie porte déjà ce nom.", [{ champ: "name", message: "Une catégorie porte déjà ce nom." }]);

async function assertNameFree(tx: Tx, companyId: string, name: string, excludeId?: string) {
  const taken = await tx.category.findFirst({
    where: { companyId, name: { equals: name, mode: "insensitive" }, ...(excludeId && { id: { not: excludeId } }) },
    select: { id: true },
  });
  if (taken) throw duplicate();
}

/** Le parent doit exister et être une catégorie de premier niveau. */
async function assertParent(tx: Tx, companyId: string, parentId: string | null | undefined, selfId?: string) {
  if (!parentId) return;
  if (parentId === selfId) throw new HttpError(400, "INVALID_PARENT", "Une catégorie ne peut pas être sa propre parente.");
  const parent = await tx.category.findFirst({ where: { id: parentId, companyId }, select: { parentId: true } });
  if (!parent) throw new HttpError(400, "INVALID_PARENT", "Catégorie parente introuvable.");
  if (parent.parentId) throw new HttpError(400, "INVALID_PARENT", "2 niveaux au maximum : la catégorie parente est déjà une sous-catégorie.");
  if (selfId && (await tx.category.count({ where: { parentId: selfId } })) > 0) {
    throw new HttpError(400, "INVALID_PARENT", "Cette catégorie a des sous-catégories : elle ne peut pas devenir elle-même une sous-catégorie.");
  }
}

/** GET /api/v1/categories : liste à plat, avec le nombre de produits (actifs). */
categoriesRouter.get("/", requirePermission("products.view"), async (req, res) => {
  const rows = await prisma.category.findMany({
    where: { companyId: getAuth(req).companyId },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      parentId: true,
      isActive: true,
      _count: { select: { products: { where: { archivedAt: null } }, children: true } },
    },
  });
  res.json(rows.map(({ _count, ...c }) => ({ ...c, productsCount: _count.products, childrenCount: _count.children })));
});

/** POST /api/v1/categories */
categoriesRouter.post("/", requirePermission("products.update"), async (req, res) => {
  const auth = getAuth(req);
  const input = categorySchema.parse(req.body);
  const category = await prisma.$transaction(async (tx) => {
    await assertNameFree(tx, auth.companyId, input.name);
    await assertParent(tx, auth.companyId, input.parentId);
    const created = await tx.category.create({ data: { companyId: auth.companyId, name: input.name, parentId: input.parentId ?? null } });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "category.create", entityType: "Category", entityId: created.id, after: { name: input.name, parentId: input.parentId ?? null }, meta: meta(req) },
      tx,
    );
    return created;
  }, TX_OPTIONS);
  res.status(201).json(category);
});

/** PATCH /api/v1/categories/:id : nom, parent, activation. */
categoriesRouter.patch("/:id", requirePermission("products.update"), async (req, res) => {
  const auth = getAuth(req);
  const id = idSchema.parse(req.params.id);
  const input = updateCategorySchema.parse(req.body);
  const category = await prisma.$transaction(async (tx) => {
    const before = await tx.category.findFirst({ where: { id, companyId: auth.companyId } });
    if (!before) throw notFound();
    if (input.name !== undefined) await assertNameFree(tx, auth.companyId, input.name, id);
    if (input.parentId !== undefined) await assertParent(tx, auth.companyId, input.parentId, id);
    const changed = (Object.keys(input) as (keyof typeof input)[]).filter((k) => input[k] !== undefined && before[k] !== (input[k] ?? null));
    if (changed.length === 0) return before;
    const updated = await tx.category.update({ where: { id }, data: input });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "category.update",
        entityType: "Category",
        entityId: id,
        before: Object.fromEntries(changed.map((k) => [k, before[k]])),
        after: Object.fromEntries(changed.map((k) => [k, input[k] ?? null])),
        meta: meta(req),
      },
      tx,
    );
    return updated;
  }, TX_OPTIONS);
  res.json(category);
});

/** DELETE /api/v1/categories/:id : seulement si elle n'a ni produit (même archivé) ni sous-catégorie. */
categoriesRouter.delete("/:id", requirePermission("products.update"), async (req, res) => {
  const auth = getAuth(req);
  const id = idSchema.parse(req.params.id);
  await prisma.$transaction(async (tx) => {
    const category = await tx.category.findFirst({ where: { id, companyId: auth.companyId } });
    if (!category) throw notFound();
    const [products, children] = await Promise.all([tx.product.count({ where: { categoryId: id } }), tx.category.count({ where: { parentId: id } })]);
    if (products > 0 || children > 0) {
      throw new HttpError(
        409,
        "IN_USE",
        products > 0
          ? `Cette catégorie contient ${products} produit${products > 1 ? "s" : ""} : déplacez-les ou désactivez la catégorie.`
          : "Cette catégorie a des sous-catégories : supprimez-les ou déplacez-les d'abord.",
      );
    }
    await tx.category.delete({ where: { id } });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "category.delete", entityType: "Category", entityId: id, before: { name: category.name }, meta: meta(req) },
      tx,
    );
  }, TX_OPTIONS);
  res.status(204).end();
});
