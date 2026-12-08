import { Router, type Request, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import { getOfflineCatalog, syncOfflineSale, syncOfflineServiceOrder } from "./offline.service.js";

/** Opérations enregistrées hors connexion par l'application mobile, envoyées au retour d'Internet. */
export const offlineRouter: ExpressRouter = Router();
offlineRouter.use(authenticate());

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });

/** POST /api/v1/offline/sales : 201 vente créée, 200 déjà reçue (même opération). */
offlineRouter.post("/sales", requirePermission("sales.create", "cash.collect"), async (req, res) => {
  const result = await syncOfflineSale(getAuth(req), req.body, meta(req));
  res.status(result.duplicate ? 200 : 201).json(result);
});

/** POST /api/v1/offline/service-orders : 201 prestation créée, 200 déjà reçue. */
offlineRouter.post("/service-orders", requirePermission("services.create"), async (req, res) => {
  const result = await syncOfflineServiceOrder(getAuth(req), req.body, meta(req));
  res.status(result.duplicate ? 200 : 201).json(result);
});

/** GET /api/v1/offline/catalog : copie locale du téléphone (selon les droits). */
offlineRouter.get("/catalog", async (req, res) => {
  res.json(await getOfflineCatalog(getAuth(req)));
});
