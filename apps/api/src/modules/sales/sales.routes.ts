import { idSchema } from "@micka/shared";
import { Router, type Request, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import * as carts from "./cart.service.js";
import * as sales from "./sales.service.js";

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });
const id = (req: Request) => idSchema.parse(req.params.id);
const itemId = (req: Request) => idSchema.parse(req.params.itemId);
/** Le détail du calcul reste interne à l'API. */
const send = ({ priced: _p, ...cart }: carts.CartDto) => cart;

// ---------------------------------------------------------------------------
// Paniers (/api/carts) : propres à chaque utilisateur
// ---------------------------------------------------------------------------

export const cartsRouter: ExpressRouter = Router();
cartsRouter.use(authenticate(), requirePermission("sales.create"));

cartsRouter.get("/", async (req, res) => {
  res.json(await carts.listCarts(getAuth(req)));
});
/** GET /api/carts/current : panier en cours (créé s'il n'existe pas). */
cartsRouter.get("/current", async (req, res) => {
  res.json(send(await carts.getCurrentCart(getAuth(req))));
});
/** POST /api/carts : nouveau panier, le panier en cours passe en attente. */
cartsRouter.post("/", async (req, res) => {
  res.status(201).json(send(await carts.createCart(getAuth(req))));
});
cartsRouter.get("/:id", async (req, res) => {
  res.json(send(await carts.getCart(getAuth(req), id(req))));
});
/** PATCH /api/carts/:id : client, nom, remise globale, mise en attente / reprise. */
cartsRouter.patch("/:id", async (req, res) => {
  res.json(send(await carts.updateCart(getAuth(req), id(req), req.body)));
});
cartsRouter.post("/:id/abandon", async (req, res) => {
  res.json(send(await carts.abandonCart(getAuth(req), id(req), meta(req))));
});
cartsRouter.post("/:id/items", async (req, res) => {
  res.json(send(await carts.addItem(getAuth(req), id(req), req.body)));
});
cartsRouter.delete("/:id/items", async (req, res) => {
  res.json(send(await carts.clearCart(getAuth(req), id(req))));
});
cartsRouter.patch("/:id/items/:itemId", async (req, res) => {
  res.json(send(await carts.updateItem(getAuth(req), id(req), itemId(req), req.body)));
});
cartsRouter.delete("/:id/items/:itemId", async (req, res) => {
  res.json(send(await carts.removeItem(getAuth(req), id(req), itemId(req))));
});
/** POST /api/carts/:id/discount-approval : un responsable autorise la remise sur place. */
cartsRouter.post("/:id/discount-approval", async (req, res) => {
  res.json(send(await carts.approveDiscount(getAuth(req), id(req), req.body, meta(req))));
});
/** POST /api/carts/:id/checkout : validation de la vente (paiements, crédit, stock, facture). */
cartsRouter.post("/:id/checkout", requirePermission("cash.collect"), async (req, res) => {
  res.status(201).json(await sales.checkout(getAuth(req), id(req), req.body, meta(req)));
});

// ---------------------------------------------------------------------------
// Recherche d'articles (/api/pos) et ventes (/api/sales)
// ---------------------------------------------------------------------------

export const posRouter: ExpressRouter = Router();
posRouter.use(authenticate(), requirePermission("sales.create"));
posRouter.get("/products", async (req, res) => {
  res.json(await carts.searchProducts(getAuth(req), req.query));
});

export const salesRouter: ExpressRouter = Router();
salesRouter.use(authenticate(), requirePermission("sales.view"));
salesRouter.get("/", async (req, res) => {
  res.json(await sales.listSales(getAuth(req), req.query));
});
salesRouter.get("/:id", async (req, res) => {
  res.json(await sales.getSale(getAuth(req), id(req)));
});
