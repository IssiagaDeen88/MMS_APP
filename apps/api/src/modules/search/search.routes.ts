import { Router, type Router as ExpressRouter } from "express";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { globalSearch } from "./search.service.js";

/** GET /api/v1/search?q=… : recherche globale (les catégories dépendent des droits de l'utilisateur). */
export const searchRouter: ExpressRouter = Router();
searchRouter.use(authenticate());

searchRouter.get("/", async (req, res) => {
  res.json(await globalSearch(getAuth(req), req.query));
});
