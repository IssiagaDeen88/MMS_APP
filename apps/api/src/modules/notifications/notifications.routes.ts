import { Router, type Router as ExpressRouter } from "express";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import * as notifications from "./notifications.service.js";

/** Notifications de l'utilisateur connecté (aucune permission requise : chacun ne voit que les siennes). */

export const notificationsRouter: ExpressRouter = Router();
notificationsRouter.use(authenticate());

notificationsRouter.get("/", async (req, res) => {
  res.json(await notifications.listNotifications(getAuth(req), req.query));
});
notificationsRouter.get("/unread-count", async (req, res) => {
  res.json(await notifications.unreadCount(getAuth(req)));
});
notificationsRouter.post("/read", async (req, res) => {
  res.json(await notifications.markRead(getAuth(req), req.body));
});
