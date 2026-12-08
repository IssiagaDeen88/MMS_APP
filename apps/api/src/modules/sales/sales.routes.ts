import { idSchema } from "@micka/shared";
import { Router, type Request, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requireAnyPermission, requirePermission } from "../../middlewares/require-permission.js";
import * as carts from "./cart.service.js";
import * as quotes from "./quotes.service.js";
import * as receipts from "./receipts.service.js";
import * as returns from "./returns.service.js";
import * as sales from "./sales.service.js";

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });
const id = (req: Request) => idSchema.parse(req.params.id);
const itemId = (req: Request) => idSchema.parse(req.params.itemId);
/** Le détail du calcul reste interne à l'API. */
const send = ({ priced: _p, ...cart }: carts.CartDto) => cart;

// ---------------------------------------------------------------------------
// Paniers (/api/v1/carts) : propres à chaque utilisateur
// ---------------------------------------------------------------------------

export const cartsRouter: ExpressRouter = Router();
cartsRouter.use(authenticate(), requirePermission("sales.create"));

cartsRouter.get("/", async (req, res) => {
  res.json(await carts.listCarts(getAuth(req)));
});
/** GET /api/v1/carts/current : panier en cours (créé s'il n'existe pas). */
cartsRouter.get("/current", async (req, res) => {
  res.json(send(await carts.getCurrentCart(getAuth(req))));
});
/** POST /api/v1/carts : nouveau panier, le panier en cours passe en attente. */
cartsRouter.post("/", async (req, res) => {
  res.status(201).json(send(await carts.createCart(getAuth(req))));
});
cartsRouter.get("/:id", async (req, res) => {
  res.json(send(await carts.getCart(getAuth(req), id(req))));
});
/** PATCH /api/v1/carts/:id : client, nom, remise globale, mise en attente / reprise. */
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
/** POST /api/v1/carts/:id/discount-approval : un responsable autorise la remise sur place. */
cartsRouter.post("/:id/discount-approval", async (req, res) => {
  res.json(send(await carts.approveDiscount(getAuth(req), id(req), req.body, meta(req))));
});
/** POST /api/v1/carts/:id/quote : le panier devient un devis (puis il est vidé). */
cartsRouter.post("/:id/quote", async (req, res) => {
  res.status(201).json(await quotes.createQuoteFromCart(getAuth(req), id(req), req.body, meta(req)));
});
/** POST /api/v1/carts/:id/checkout : validation de la vente (paiements, crédit, stock, facture). */
cartsRouter.post("/:id/checkout", requirePermission("cash.collect"), async (req, res) => {
  res.status(201).json(await sales.checkout(getAuth(req), id(req), req.body, meta(req)));
});

// ---------------------------------------------------------------------------
// Recherche d'articles (/api/v1/pos) et ventes (/api/v1/sales)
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
/** GET /api/v1/sales/export : fichier CSV pour Excel (mêmes filtres que la liste). */
salesRouter.get("/export", requirePermission("sales.export"), async (req, res) => {
  const csv = await sales.exportSalesCsv(getAuth(req), req.query);
  res
    .set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="ventes-${new Date().toISOString().slice(0, 10)}.csv"` })
    .send(csv);
});
/** GET /api/v1/sales/abandoned-carts : paniers abandonnés (contrôle). */
salesRouter.get("/abandoned-carts", async (req, res) => {
  res.json(await sales.listAbandonedCarts(getAuth(req), req.query));
});
/** GET /api/v1/sales/returns/:id : avoir (affichage, impression). */
salesRouter.get("/returns/:id", async (req, res) => {
  res.json(await returns.getReturn(getAuth(req), id(req)));
});
salesRouter.get("/:id", async (req, res) => {
  res.json(await sales.getSale(getAuth(req), id(req)));
});
/** POST /api/v1/sales/:id/cancel : annulation complète (caisse de la vente encore ouverte). */
salesRouter.post("/:id/cancel", requirePermission("sales.cancel"), async (req, res) => {
  await returns.cancelSale(getAuth(req), id(req), req.body, meta(req));
  res.json(await sales.getSale(getAuth(req), id(req)));
});
/** POST /api/v1/sales/:id/returns : retour d'articles (avoir), remboursement éventuel. */
salesRouter.post("/:id/returns", requirePermission("sales.cancel"), async (req, res) => {
  res.status(201).json(await returns.createReturn(getAuth(req), id(req), req.body, meta(req)));
});

// ---------------------------------------------------------------------------
// Devis (/api/v1/quotes) et reçus de règlement (/api/v1/receipts)
// ---------------------------------------------------------------------------

export const quotesRouter: ExpressRouter = Router();
quotesRouter.use(authenticate(), requireAnyPermission("sales.view", "sales.create"));
quotesRouter.get("/", async (req, res) => {
  res.json(await quotes.listQuotes(getAuth(req), req.query));
});
quotesRouter.get("/:id", async (req, res) => {
  res.json(await quotes.getQuote(getAuth(req), id(req)));
});
/** POST /api/v1/quotes/:id/convert : rechargé dans un nouveau panier en cours, aux prix du devis. */
quotesRouter.post("/:id/convert", requirePermission("sales.create"), async (req, res) => {
  res.json(send(await quotes.convertQuote(getAuth(req), id(req), meta(req))));
});
quotesRouter.post("/:id/refuse", requirePermission("sales.create"), async (req, res) => {
  res.json(await quotes.refuseQuote(getAuth(req), id(req), meta(req)));
});

export const receiptsRouter: ExpressRouter = Router();
receiptsRouter.use(authenticate(), requireAnyPermission("customers.view", "sales.view"));
/** GET /api/v1/receipts/:paymentId : reçu d'un règlement (retrouvé par l'une de ses lignes). */
receiptsRouter.get("/:id", async (req, res) => {
  res.json(await receipts.getReceipt(getAuth(req), id(req)));
});
