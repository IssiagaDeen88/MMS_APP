import { Router, type Router as ExpressRouter } from "express";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import { getReport } from "./reports.service.js";

/** Rapports (section 4.9). */
export const reportsRouter: ExpressRouter = Router();
reportsRouter.use(authenticate());

/**
 * GET /api/v1/reports/:key?format=json|pdf|xlsx&…filtres
 * json : aperçu (Consulter les rapports) ; pdf / xlsx : fichier (Exporter les rapports en plus).
 */
reportsRouter.get("/:key", requirePermission("reports.view"), async (req, res) => {
  const result = await getReport(getAuth(req), String(req.params.key), req.query as Record<string, unknown>, {
    ipAddress: req.ip,
    userAgent: req.get("user-agent"),
  });
  if (!result.file) return void res.json(result.report);
  res
    .set({
      "Content-Type": result.file.contentType,
      "Content-Disposition": `attachment; filename="${result.file.filename}"`,
      "Cache-Control": "no-store",
    })
    .send(result.file.data);
});
