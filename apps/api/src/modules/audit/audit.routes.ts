import { Router, type Request, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import * as audit from "./audit.service.js";

/** Journal d'audit : lecture et export seulement (aucune route d'écriture ni de suppression). */

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });

export const auditRouter: ExpressRouter = Router();
auditRouter.use(authenticate(), requirePermission("audit.view"));

auditRouter.get("/", async (req, res) => {
  res.json(await audit.listAudit(getAuth(req), req.query));
});
auditRouter.get("/filters", async (req, res) => {
  res.json(await audit.auditFilters(getAuth(req)));
});
auditRouter.get("/export", requirePermission("audit.export"), async (req, res) => {
  const body = await audit.exportAuditCsv(getAuth(req), req.query, meta(req));
  res
    .set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="journal-audit-${new Date().toISOString().slice(0, 10)}.csv"` })
    .send(body);
});
