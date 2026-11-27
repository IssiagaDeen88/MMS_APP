import { cashRegisterSchema, idSchema, updateCashRegisterSchema } from "@micka/shared";
import { Router, type Request, type Router as ExpressRouter } from "express";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";

/**
 * Caisses (Caisse 1, Caisse 2…) : configurées dans les Paramètres.
 * Leur ouverture / clôture appartient au module Caisses. Pas de suppression : une caisse
 * a un historique de sessions ; on la désactive.
 */
export const cashRegistersRouter: ExpressRouter = Router();
cashRegistersRouter.use(authenticate());

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });
const select = {
  id: true,
  name: true,
  isActive: true,
  createdAt: true,
  branch: { select: { id: true, name: true } },
  _count: { select: { sessions: true } },
} satisfies Prisma.CashRegisterSelect;

type Row = Prisma.CashRegisterGetPayload<{ select: typeof select }>;
const toDto = ({ _count, ...row }: Row) => ({ ...row, sessionsCount: _count.sessions });

const duplicate = () =>
  new HttpError(409, "DUPLICATE", "Une caisse porte déjà ce nom dans cette agence.", [
    { champ: "name", message: "Une caisse porte déjà ce nom dans cette agence." },
  ]);

/** GET /api/cash-registers */
cashRegistersRouter.get("/", requirePermission("settings.view"), async (req, res) => {
  const rows = await prisma.cashRegister.findMany({
    where: { branch: { companyId: getAuth(req).companyId } },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select,
  });
  res.json(rows.map(toDto));
});

/** POST /api/cash-registers : { name, branchId? } (par défaut l'agence principale). */
cashRegistersRouter.post("/", requirePermission("settings.update"), async (req, res) => {
  const auth = getAuth(req);
  const input = cashRegisterSchema.parse(req.body);

  const row = await prisma.$transaction(async (tx) => {
    const branch = await tx.branch.findFirst({
      where: { companyId: auth.companyId, isActive: true, ...(input.branchId && { id: input.branchId }) },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (!branch) throw new HttpError(400, "INVALID_BRANCH", "Agence introuvable ou désactivée.");
    const taken = await tx.cashRegister.findFirst({
      where: { branchId: branch.id, name: { equals: input.name, mode: "insensitive" } },
      select: { id: true },
    });
    if (taken) throw duplicate();

    const created = await tx.cashRegister.create({ data: { branchId: branch.id, name: input.name }, select });
    await writeAudit(
      { companyId: auth.companyId, userId: auth.userId, action: "cash_register.create", entityType: "CashRegister", entityId: created.id, after: { name: input.name, agence: created.branch.name }, meta: meta(req) },
      tx,
    );
    return created;
  }, TX_OPTIONS);
  res.status(201).json(toDto(row));
});

/** PATCH /api/cash-registers/:id : nom, activation. */
cashRegistersRouter.patch("/:id", requirePermission("settings.update"), async (req, res) => {
  const auth = getAuth(req);
  const id = idSchema.parse(req.params.id);
  const input = updateCashRegisterSchema.parse(req.body);

  const row = await prisma.$transaction(async (tx) => {
    const before = await tx.cashRegister.findFirst({ where: { id, branch: { companyId: auth.companyId } }, select });
    if (!before) throw new HttpError(404, "NOT_FOUND", "Caisse introuvable.");
    if (input.name !== undefined) {
      const taken = await tx.cashRegister.findFirst({
        where: { branchId: before.branch.id, name: { equals: input.name, mode: "insensitive" }, id: { not: id } },
        select: { id: true },
      });
      if (taken) throw duplicate();
    }
    // Une caisse ouverte ne peut pas être désactivée : il faut d'abord la clôturer.
    if (input.isActive === false && before.isActive) {
      const open = await tx.cashSession.count({ where: { cashRegisterId: id, status: "OPEN" } });
      if (open > 0) throw new HttpError(409, "REGISTER_OPEN", "Cette caisse est ouverte : clôturez-la avant de la désactiver.");
    }
    const changed = (Object.keys(input) as (keyof typeof input)[]).filter((k) => input[k] !== undefined && before[k] !== input[k]);
    if (changed.length === 0) return before;

    const updated = await tx.cashRegister.update({ where: { id }, data: input, select });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "cash_register.update",
        entityType: "CashRegister",
        entityId: id,
        before: Object.fromEntries(changed.map((k) => [k, before[k]])),
        after: Object.fromEntries(changed.map((k) => [k, input[k] ?? null])),
        meta: meta(req),
      },
      tx,
    );
    return updated;
  }, TX_OPTIONS);
  res.json(toDto(row));
});
