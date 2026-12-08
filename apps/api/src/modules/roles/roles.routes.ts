import { idSchema } from "@micka/shared";
import { Router, type Request, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import * as roles from "./roles.service.js";

export const rolesRouter: ExpressRouter = Router();
rolesRouter.use(authenticate());

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });
const roleId = (req: Request) => idSchema.parse(req.params.id);

/** GET /api/v1/roles */
rolesRouter.get("/", requirePermission("roles.view"), async (req, res) => {
  res.json(await roles.listRoles(getAuth(req)));
});

/** GET /api/v1/roles/templates : modèles du cahier des charges (section 3.1). */
rolesRouter.get("/templates", requirePermission("roles.view"), (_req, res) => {
  res.json(roles.listTemplates());
});

/** POST /api/v1/roles */
rolesRouter.post("/", requirePermission("roles.manage"), async (req, res) => {
  res.status(201).json(await roles.createRole(getAuth(req), req.body, meta(req)));
});

/** GET /api/v1/roles/:id */
rolesRouter.get("/:id", requirePermission("roles.view"), async (req, res) => {
  res.json(await roles.getRole(getAuth(req), roleId(req)));
});

/** PATCH /api/v1/roles/:id : nom, description, activation. */
rolesRouter.patch("/:id", requirePermission("roles.manage"), async (req, res) => {
  res.json(await roles.updateRole(getAuth(req), roleId(req), req.body, meta(req)));
});

/** PUT /api/v1/roles/:id/permissions */
rolesRouter.put("/:id/permissions", requirePermission("roles.manage"), async (req, res) => {
  res.json(await roles.setRolePermissions(getAuth(req), roleId(req), req.body, meta(req)));
});

/** DELETE /api/v1/roles/:id : seulement si aucun utilisateur n'a ce rôle. */
rolesRouter.delete("/:id", requirePermission("roles.manage"), async (req, res) => {
  await roles.deleteRole(getAuth(req), roleId(req), meta(req));
  res.status(204).end();
});
