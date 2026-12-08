import { idSchema } from "@micka/shared";
import { Router, type Request, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import * as users from "./users.service.js";

export const usersRouter: ExpressRouter = Router();
usersRouter.use(authenticate());

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });
const userId = (req: Request) => idSchema.parse(req.params.id);

/** GET /api/v1/users : liste paginée avec recherche et filtres. */
usersRouter.get("/", requirePermission("users.view"), async (req, res) => {
  res.json(await users.listUsers(getAuth(req), req.query));
});

/** POST /api/v1/users : création ; le mot de passe provisoire n'est renvoyé qu'ici. */
usersRouter.post("/", requirePermission("users.create"), async (req, res) => {
  res.status(201).json(await users.createUser(getAuth(req), req.body, meta(req)));
});

/** GET /api/v1/users/:id : fiche complète. */
usersRouter.get("/:id", requirePermission("users.view"), async (req, res) => {
  res.json(await users.getUser(getAuth(req), userId(req)));
});

/** PATCH /api/v1/users/:id : informations (nom, identifiant, e-mail, téléphone, agence). */
usersRouter.patch("/:id", requirePermission("users.update"), async (req, res) => {
  res.json(await users.updateUser(getAuth(req), userId(req), req.body, meta(req)));
});

/** PUT /api/v1/users/:id/roles : rôles attribués. */
usersRouter.put("/:id/roles", requirePermission("users.update"), async (req, res) => {
  res.json(await users.setUserRoles(getAuth(req), userId(req), req.body, meta(req)));
});

/** PUT /api/v1/users/:id/permissions : autorisations individuelles (ajouts / retraits). */
usersRouter.put("/:id/permissions", requirePermission("roles.manage"), async (req, res) => {
  res.json(await users.setUserOverrides(getAuth(req), userId(req), req.body, meta(req)));
});

/** POST /api/v1/users/:id/reset-password : nouveau mot de passe provisoire (renvoyé une seule fois). */
usersRouter.post("/:id/reset-password", requirePermission("users.update"), async (req, res) => {
  res.json(await users.resetUserPassword(getAuth(req), userId(req), meta(req)));
});

for (const action of ["disable", "enable", "archive"] as const) {
  usersRouter.post(`/:id/${action}`, requirePermission("users.disable"), async (req, res) => {
    res.json(await users.changeUserStatus(getAuth(req), userId(req), action, meta(req)));
  });
}

/** GET /api/v1/users/:id/activity : historique de ses actions (journal d'audit). */
usersRouter.get("/:id/activity", requirePermission("audit.view"), async (req, res) => {
  res.json(await users.getUserActivity(getAuth(req), userId(req), req.query));
});
