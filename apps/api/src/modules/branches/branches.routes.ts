import { idSchema, updateBranchSchema } from "@micka/shared";
import { Router, type Router as ExpressRouter } from "express";
import { writeAudit } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { TX_OPTIONS } from "../../lib/transaction.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requireAnyPermission, requirePermission } from "../../middlewares/require-permission.js";

export const branchesRouter: ExpressRouter = Router();
branchesRouter.use(authenticate());

const branchSelect = { id: true, name: true, address: true, phone: true, isActive: true } as const;

/**
 * GET /api/v1/branches : agences de l'entreprise (lecture seule).
 * Utilisée par les formulaires (ex. agence d'un utilisateur).
 */
branchesRouter.get("/", requireAnyPermission("users.view", "settings.view"), async (req, res) => {
  const branches = await prisma.branch.findMany({
    where: { companyId: getAuth(req).companyId },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: branchSelect,
  });
  res.json(branches);
});

/**
 * PATCH /api/v1/branches/:id : nom, adresse, téléphone.
 * V1 : une seule agence (le Siège) ; la création d'agences viendra avec la gestion multi-agences.
 */
branchesRouter.patch("/:id", requirePermission("settings.update"), async (req, res) => {
  const auth = getAuth(req);
  const id = idSchema.parse(req.params.id);
  const input = updateBranchSchema.parse(req.body);

  const branch = await prisma.$transaction(async (tx) => {
    const before = await tx.branch.findFirst({ where: { id, companyId: auth.companyId }, select: branchSelect });
    if (!before) throw new HttpError(404, "NOT_FOUND", "Agence introuvable.");
    if (input.name !== undefined) {
      const taken = await tx.branch.findFirst({
        where: { companyId: auth.companyId, name: { equals: input.name, mode: "insensitive" }, id: { not: id } },
        select: { id: true },
      });
      if (taken) throw new HttpError(409, "DUPLICATE", "Une agence porte déjà ce nom.", [{ champ: "name", message: "Une agence porte déjà ce nom." }]);
    }
    const changed = (Object.keys(input) as (keyof typeof input)[]).filter((k) => input[k] !== undefined && before[k] !== (input[k] ?? null));
    if (changed.length === 0) return before;

    const updated = await tx.branch.update({ where: { id }, data: input, select: branchSelect });
    await writeAudit(
      {
        companyId: auth.companyId,
        userId: auth.userId,
        action: "branch.update",
        entityType: "Branch",
        entityId: id,
        before: Object.fromEntries(changed.map((k) => [k, before[k] ?? null])),
        after: Object.fromEntries(changed.map((k) => [k, input[k] ?? null])),
        meta: { ipAddress: req.ip, userAgent: req.get("user-agent") },
      },
      tx,
    );
    return updated;
  }, TX_OPTIONS);
  res.json(branch);
});
