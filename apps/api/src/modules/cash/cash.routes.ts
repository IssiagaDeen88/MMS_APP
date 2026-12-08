import { idSchema } from "@micka/shared";
import { Router, type Request, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requireAnyPermission, requirePermission, requireSystemAdmin } from "../../middlewares/require-permission.js";
import * as cash from "./cash-sessions.service.js";

/** Sessions de caisse : ouverture, état en direct, clôture par mode, validation des écarts. */
export const cashRouter: ExpressRouter = Router();
cashRouter.use(authenticate());

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });
const id = (req: Request) => idSchema.parse(req.params.id);

/** GET /api/v1/cash/registers : caisses actives et leur session ouverte (choix à l'ouverture). */
cashRouter.get("/registers", requireAnyPermission("cash.open_close", "cash.view"), async (req, res) => {
  res.json(await cash.listRegistersForOpening(getAuth(req)));
});

/** GET /api/v1/cash/sessions/current : session ouverte de l'utilisateur (null s'il n'en a pas). */
cashRouter.get("/sessions/current", requireAnyPermission("cash.open_close", "cash.collect", "sales.create"), async (req, res) => {
  const auth = getAuth(req);
  const session = await cash.getCurrentSession(auth);
  res.json({
    session,
    // Sans session ouverte : message « clôturée automatiquement », et ouverture impossible entre 23 h 55 et minuit.
    lastAutoClosed: session ? null : await cash.getLastAutoClosed(auth),
    cashDayOver: session ? false : await cash.cashDayOver(auth),
  });
});

cashRouter.get("/sessions", requirePermission("cash.view"), async (req, res) => {
  res.json(await cash.listSessions(getAuth(req), req.query));
});

cashRouter.post("/sessions", requirePermission("cash.open_close"), async (req, res) => {
  res.status(201).json(await cash.openSession(getAuth(req), req.body, meta(req)));
});

cashRouter.get("/sessions/:id", requireAnyPermission("cash.view", "cash.open_close"), async (req, res) => {
  res.json(await cash.getSession(getAuth(req), id(req)));
});

/** POST /api/v1/cash/sessions/:id/close : montants constatés par mode. */
cashRouter.post("/sessions/:id/close", requirePermission("cash.open_close"), async (req, res) => {
  res.json(await cash.closeSession(getAuth(req), id(req), req.body, meta(req)));
});

/** POST /api/v1/cash/sessions/:id/count : comptage d'une session clôturée automatiquement (administrateur). */
cashRouter.post("/sessions/:id/count", requireSystemAdmin("Seul l'administrateur compte les caisses des employés."), async (req, res) => {
  res.json(await cash.countSession(getAuth(req), id(req), req.body, meta(req)));
});

/** POST /api/v1/cash/sessions/:id/validate : validation d'une clôture avec écart (administrateur). */
cashRouter.post("/sessions/:id/validate", requireSystemAdmin("Seul l'administrateur valide les écarts de caisse."), async (req, res) => {
  res.json(await cash.validateSession(getAuth(req), id(req), req.body, meta(req)));
});
