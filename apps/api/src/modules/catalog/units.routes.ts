import { COMMON_UNITS, idSchema, unitSchema, updateUnitSchema } from "@micka/shared";
import { Router, type Request, type Router as ExpressRouter } from "express";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";

/** Unités de mesure (pièce, kg, litre…). */
export const unitsRouter: ExpressRouter = Router();
unitsRouter.use(authenticate());

type Tx = Prisma.TransactionClient;
const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });
const notFound = () => new HttpError(404, "NOT_FOUND", "Unité introuvable.");

async function assertNameFree(tx: Tx, companyId: string, name: string, excludeId?: string) {
  const taken = await tx.unit.findFirst({
    where: { companyId, name: { equals: name, mode: "insensitive" }, ...(excludeId && { id: { not: excludeId } }) },
    select: { id: true },
  });
  if (taken) throw new HttpError(409, "DUPLICATE", "Une unité porte déjà ce nom.", [{ champ: "name", message: "Une unité porte déjà ce nom." }]);
}

const withCount = { _count: { select: { products: true } } } as const;
const toDto = ({ _count, ...u }: Prisma.UnitGetPayload<{ include: typeof withCount }>) => ({ ...u, productsCount: _count.products });

/** GET /api/v1/units */
unitsRouter.get("/", requirePermission("products.view"), async (req, res) => {
  const rows = await prisma.unit.findMany({ where: { companyId: getAuth(req).companyId }, orderBy: { name: "asc" }, include: withCount });
  res.json(rows.map(toDto));
});

/** POST /api/v1/units */
unitsRouter.post("/", requirePermission("products.update"), async (req, res) => {
  const auth = getAuth(req);
  const input = unitSchema.parse(req.body);
  const unit = await prisma.$transaction(async (tx) => {
    await assertNameFree(tx, auth.companyId, input.name);
    const created = await tx.unit.create({ data: { companyId: auth.companyId, ...input }, include: withCount });
    await writeAudit({ companyId: auth.companyId, userId: auth.userId, action: "unit.create", entityType: "Unit", entityId: created.id, after: input, meta: meta(req) }, tx);
    return created;
  }, TX_OPTIONS);
  res.status(201).json(toDto(unit));
});

/** POST /api/v1/units/common : ajoute les unités courantes qui n'existent pas encore. */
unitsRouter.post("/common", requirePermission("products.update"), async (req, res) => {
  const auth = getAuth(req);
  const added = await prisma.$transaction(async (tx) => {
    const existing = await tx.unit.findMany({ where: { companyId: auth.companyId }, select: { name: true } });
    const names = new Set(existing.map((u) => u.name.toLowerCase()));
    const missing = COMMON_UNITS.filter((u) => !names.has(u.name.toLowerCase()));
    if (missing.length > 0) {
      await tx.unit.createMany({ data: missing.map((u) => ({ companyId: auth.companyId, ...u })) });
      await writeAudit(
        { companyId: auth.companyId, userId: auth.userId, action: "unit.create_common", entityType: "Unit", after: { unites: missing.map((u) => u.name) }, meta: meta(req) },
        tx,
      );
    }
    return missing.length;
  }, TX_OPTIONS);
  const rows = await prisma.unit.findMany({ where: { companyId: auth.companyId }, orderBy: { name: "asc" }, include: withCount });
  res.json({ added, units: rows.map(toDto) });
});

/**
 * PATCH /api/v1/units/:id
 * « Décimales autorisées » ne peut changer que si aucun produit n'utilise l'unité
 * (sinon des stocks déjà fractionnés deviendraient incohérents).
 */
unitsRouter.patch("/:id", requirePermission("products.update"), async (req, res) => {
  const auth = getAuth(req);
  const id = idSchema.parse(req.params.id);
  const input = updateUnitSchema.parse(req.body);
  const unit = await prisma.$transaction(async (tx) => {
    const before = await tx.unit.findFirst({ where: { id, companyId: auth.companyId }, include: withCount });
    if (!before) throw notFound();
    if (input.name !== undefined) await assertNameFree(tx, auth.companyId, input.name, id);
    if (input.allowsDecimal !== undefined && input.allowsDecimal !== before.allowsDecimal && before._count.products > 0) {
      throw new HttpError(409, "IN_USE", "Cette unité est déjà utilisée par des produits : le choix des décimales ne peut plus changer.");
    }
    const changed = (Object.keys(input) as (keyof typeof input)[]).filter((k) => input[k] !== undefined && before[k] !== input[k]);
    if (changed.length === 0) return before;
    const updated = await tx.unit.update({ where: { id }, data: input, include: withCount });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "unit.update",
        entityType: "Unit",
        entityId: id,
        before: Object.fromEntries(changed.map((k) => [k, before[k]])),
        after: Object.fromEntries(changed.map((k) => [k, input[k] ?? null])),
        meta: meta(req),
      },
      tx,
    );
    return updated;
  }, TX_OPTIONS);
  res.json(toDto(unit));
});

/** DELETE /api/v1/units/:id : seulement si aucun produit ne l'utilise. */
unitsRouter.delete("/:id", requirePermission("products.update"), async (req, res) => {
  const auth = getAuth(req);
  const id = idSchema.parse(req.params.id);
  await prisma.$transaction(async (tx) => {
    const unit = await tx.unit.findFirst({ where: { id, companyId: auth.companyId }, include: withCount });
    if (!unit) throw notFound();
    if (unit._count.products > 0) {
      throw new HttpError(409, "IN_USE", `Cette unité est utilisée par ${unit._count.products} produit${unit._count.products > 1 ? "s" : ""}.`);
    }
    await tx.unit.delete({ where: { id } });
    await writeAudit({ companyId: auth.companyId, userId: auth.userId, action: "unit.delete", entityType: "Unit", entityId: id, before: { name: unit.name }, meta: meta(req) }, tx);
  }, TX_OPTIONS);
  res.status(204).end();
});
