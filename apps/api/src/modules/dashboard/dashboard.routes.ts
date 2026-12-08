import { Router, type Router as ExpressRouter } from "express";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import { getDashboard, getMyActivity } from "./dashboard.service.js";

/** Tableau de bord (section 4.1) : indicateurs selon les permissions de l'utilisateur connecté. */
export const dashboardRouter: ExpressRouter = Router();
dashboardRouter.use(authenticate());

/** GET /api/v1/dashboard?periode=jour|7j|30j|mois|12m&graphique=7j|30j|12m */
dashboardRouter.get("/", requirePermission("dashboard.view"), async (req, res) => {
  res.json(await getDashboard(getAuth(req), req.query));
});

/** GET /api/v1/dashboard/mine : mes chiffres (aujourd'hui, ce mois, cette année). Chacun ne voit que les siens. */
dashboardRouter.get("/mine", async (req, res) => {
  res.json(await getMyActivity(getAuth(req)));
});
