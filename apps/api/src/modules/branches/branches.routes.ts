import { Router, type Router as ExpressRouter } from "express";
import { prisma } from "../../lib/prisma.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requireAnyPermission } from "../../middlewares/require-permission.js";

export const branchesRouter: ExpressRouter = Router();
branchesRouter.use(authenticate());

/**
 * GET /api/branches : agences de l'entreprise (lecture seule).
 * Utilisée par les formulaires (ex. agence d'un utilisateur) ; la gestion complète viendra avec le module Paramètres.
 */
branchesRouter.get("/", requireAnyPermission("users.view", "settings.view"), async (req, res) => {
  const branches = await prisma.branch.findMany({
    where: { companyId: getAuth(req).companyId },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: { id: true, name: true, address: true, phone: true, isActive: true },
  });
  res.json(branches);
});
