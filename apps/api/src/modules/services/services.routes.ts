import { idSchema } from "@micka/shared";
import { Router, type Request, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import * as catalog from "./catalog.service.js";
import * as orders from "./service-orders.service.js";

/** Services multiservices (section 4.5) : catalogue et prestations. */

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });
const id = (req: Request) => idSchema.parse(req.params.id);

// ---------------------------------------------------------------------------
// /api/v1/service-categories et /api/v1/services : catalogue
// ---------------------------------------------------------------------------

export const serviceCategoriesRouter: ExpressRouter = Router();
serviceCategoriesRouter.use(authenticate());
serviceCategoriesRouter.get("/", requirePermission("services.view"), async (req, res) => {
  res.json(await catalog.listServiceCategories(getAuth(req)));
});
serviceCategoriesRouter.post("/", requirePermission("services.manage_catalog"), async (req, res) => {
  res.status(201).json(await catalog.createServiceCategory(getAuth(req), req.body, meta(req)));
});
serviceCategoriesRouter.patch("/:id", requirePermission("services.manage_catalog"), async (req, res) => {
  res.json(await catalog.updateServiceCategory(getAuth(req), id(req), req.body, meta(req)));
});

export const servicesRouter: ExpressRouter = Router();
servicesRouter.use(authenticate());
servicesRouter.get("/", requirePermission("services.view"), async (req, res) => {
  res.json(await catalog.listServices(getAuth(req), req.query));
});
servicesRouter.get("/:id", requirePermission("services.view"), async (req, res) => {
  res.json(await catalog.getService(getAuth(req), id(req)));
});
servicesRouter.post("/", requirePermission("services.manage_catalog"), async (req, res) => {
  res.status(201).json(await catalog.createService(getAuth(req), req.body, meta(req)));
});
servicesRouter.patch("/:id", requirePermission("services.manage_catalog"), async (req, res) => {
  res.json(await catalog.updateService(getAuth(req), id(req), req.body, meta(req)));
});

// ---------------------------------------------------------------------------
// /api/v1/service-orders : prestations
// ---------------------------------------------------------------------------

export const serviceOrdersRouter: ExpressRouter = Router();
serviceOrdersRouter.use(authenticate());

serviceOrdersRouter.get("/", requirePermission("services.view"), async (req, res) => {
  res.json(await orders.listServiceOrders(getAuth(req), req.query));
});
/** Employés à qui attribuer une prestation (et filtrer la liste). */
serviceOrdersRouter.get("/assignees", requirePermission("services.view"), async (req, res) => {
  res.json(await orders.listAssignees(getAuth(req)));
});
serviceOrdersRouter.get("/:id", requirePermission("services.view"), async (req, res) => {
  res.json(await orders.getServiceOrder(getAuth(req), id(req)));
});
serviceOrdersRouter.post("/", requirePermission("services.create"), async (req, res) => {
  res.status(201).json(await orders.createServiceOrder(getAuth(req), req.body, meta(req)));
});
serviceOrdersRouter.patch("/:id", requirePermission("services.update"), async (req, res) => {
  res.json(await orders.updateServiceOrder(getAuth(req), id(req), req.body, meta(req)));
});
serviceOrdersRouter.post("/:id/assign", requirePermission("services.assign"), async (req, res) => {
  res.json(await orders.assignServiceOrder(getAuth(req), id(req), req.body, meta(req)));
});
serviceOrdersRouter.post("/:id/status", requirePermission("services.update"), async (req, res) => {
  res.json(await orders.changeServiceStatus(getAuth(req), id(req), req.body, meta(req)));
});
/** Acompte ou solde : encaissé dans la caisse ouverte, renvoie le reçu. */
serviceOrdersRouter.post("/:id/payments", requirePermission("cash.collect"), async (req, res) => {
  res.status(201).json(await orders.recordServicePayment(getAuth(req), id(req), req.body, meta(req)));
});
serviceOrdersRouter.post("/:id/cancel", requirePermission("services.cancel"), async (req, res) => {
  res.json(await orders.cancelServiceOrder(getAuth(req), id(req), req.body, meta(req)));
});
