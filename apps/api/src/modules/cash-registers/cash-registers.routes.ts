import { cashRegisterSchema, cashRegisterUsersSchema, idSchema, updateCashRegisterSchema } from "@micka/shared";
import { Router, type Request, type Router as ExpressRouter } from "express";
import type { Prisma } from "../../generated/prisma/client.js";
import { writeAudit, type RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission, requireSystemAdmin } from "../../middlewares/require-permission.js";

/**
 * Caisses (Caisse 1, Caisse 2…) : configurées dans les Paramètres.
 * Leur ouverture / clôture appartient au module Caisses. Chaque caisse a ses employés attribués par
 * l'administrateur : eux seuls peuvent l'ouvrir (l'administrateur ouvre toutes les caisses). Pas de suppression : une caisse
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
  users: { select: { user: { select: { id: true, fullName: true } } }, orderBy: { user: { fullName: "asc" } } },
} satisfies Prisma.CashRegisterSelect;

type Row = Prisma.CashRegisterGetPayload<{ select: typeof select }>;
const toDto = ({ _count, users, ...row }: Row) => ({ ...row, sessionsCount: _count.sessions, users: users.map((u) => u.user) });

const duplicate = () =>
  new HttpError(409, "DUPLICATE", "Une caisse porte déjà ce nom dans cette agence.", [
    { champ: "name", message: "Une caisse porte déjà ce nom dans cette agence." },
  ]);

/** GET /api/v1/cash-registers */
cashRegistersRouter.get("/", requirePermission("settings.view"), async (req, res) => {
  const rows = await prisma.cashRegister.findMany({
    where: { branch: { companyId: getAuth(req).companyId } },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select,
  });
  res.json(rows.map(toDto));
});

/** GET /api/v1/cash-registers/assignable-users : employés actifs à qui attribuer une caisse (administrateur). */
cashRegistersRouter.get("/assignable-users", requireSystemAdmin(), async (req, res) => {
  const rows = await prisma.user.findMany({
    where: { companyId: getAuth(req).companyId, status: "ACTIVE", roles: { none: { role: { isSystem: true } } } },
    orderBy: { fullName: "asc" },
    select: { id: true, fullName: true, username: true },
  });
  res.json(rows);
});

/** PUT /api/v1/cash-registers/:id/users : { userIds } — employés autorisés à ouvrir cette caisse (administrateur). */
cashRegistersRouter.put("/:id/users", requireSystemAdmin("Seul l'administrateur attribue les caisses."), async (req, res) => {
  const auth = getAuth(req);
  const id = idSchema.parse(req.params.id);
  const { userIds } = cashRegisterUsersSchema.parse(req.body);
  const wanted = [...new Set(userIds)];

  const row = await prisma.$transaction(async (tx) => {
    const before = await tx.cashRegister.findFirst({ where: { id, branch: { companyId: auth.companyId } }, select });
    if (!before) throw new HttpError(404, "NOT_FOUND", "Caisse introuvable.");
    const users = await tx.user.findMany({ where: { id: { in: wanted }, companyId: auth.companyId }, select: { id: true, fullName: true } });
    if (users.length !== wanted.length) {
      throw new HttpError(400, "INVALID_USER", "Un des employés choisis est introuvable.", [{ champ: "userIds", message: "Employé introuvable." }]);
    }
    const beforeIds = new Set(before.users.map((u) => u.user.id));
    if (beforeIds.size === wanted.length && wanted.every((u) => beforeIds.has(u))) return before;

    await tx.cashRegisterUser.deleteMany({ where: { cashRegisterId: id, userId: { notIn: wanted } } });
    await tx.cashRegisterUser.createMany({ data: wanted.map((userId) => ({ cashRegisterId: id, userId })), skipDuplicates: true });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "cash_register.users",
        entityType: "CashRegister",
        entityId: id,
        before: { caisse: before.name, employes: before.users.map((u) => u.user.fullName) },
        after: { caisse: before.name, employes: users.map((u) => u.fullName).sort((a, b) => a.localeCompare(b, "fr")) },
        meta: meta(req),
      },
      tx,
    );
    return tx.cashRegister.findUniqueOrThrow({ where: { id }, select });
  }, TX_OPTIONS);
  res.json(toDto(row));
});

/** POST /api/v1/cash-registers : { name, branchId? } (par défaut l'agence principale). */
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

/** PATCH /api/v1/cash-registers/:id : nom, activation. */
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
