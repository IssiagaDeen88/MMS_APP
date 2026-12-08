import { idSchema } from "@micka/shared";
import { Router, type Request, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import * as methods from "./payment-methods.service.js";

export const paymentMethodsRouter: ExpressRouter = Router();
paymentMethodsRouter.use(authenticate());

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });

/** GET /api/v1/payment-methods */
paymentMethodsRouter.get("/", requirePermission("settings.view"), async (req, res) => {
  res.json(await methods.listPaymentMethods(getAuth(req)));
});

/** POST /api/v1/payment-methods */
paymentMethodsRouter.post("/", requirePermission("settings.update"), async (req, res) => {
  res.status(201).json(await methods.createPaymentMethod(getAuth(req), req.body, meta(req)));
});

/** PUT /api/v1/payment-methods/order : { ids: [...] } dans l'ordre d'affichage voulu. */
paymentMethodsRouter.put("/order", requirePermission("settings.update"), async (req, res) => {
  res.json(await methods.reorderPaymentMethods(getAuth(req), req.body, meta(req)));
});

/** PATCH /api/v1/payment-methods/:id : nom, type, référence obligatoire, activation. */
paymentMethodsRouter.patch("/:id", requirePermission("settings.update"), async (req, res) => {
  res.json(await methods.updatePaymentMethod(getAuth(req), idSchema.parse(req.params.id), req.body, meta(req)));
});

/** DELETE /api/v1/payment-methods/:id : seulement s'il n'a jamais été utilisé. */
paymentMethodsRouter.delete("/:id", requirePermission("settings.update"), async (req, res) => {
  await methods.deletePaymentMethod(getAuth(req), idSchema.parse(req.params.id), meta(req));
  res.status(204).end();
});
