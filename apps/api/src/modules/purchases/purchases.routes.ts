import { idSchema } from "@micka/shared";
import { Router, type Request, type Response, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requireAnyPermission, requirePermission } from "../../middlewares/require-permission.js";
import * as receipts from "./goods-receipts.service.js";
import * as lookup from "./purchases-lookup.service.js";
import * as orders from "./purchase-orders.service.js";
import * as invoices from "./supplier-invoices.service.js";

/** Achats (section 4.4) : commandes, réceptions, retours, factures et règlements fournisseurs. */

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });
const id = (req: Request) => idSchema.parse(req.params.id);
const sendCsv = (res: Response, name: string, body: string) =>
  res
    .set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"` })
    .send(body);

// ---------------------------------------------------------------------------
// /api/v1/purchase-orders
// ---------------------------------------------------------------------------

export const purchaseOrdersRouter: ExpressRouter = Router();
purchaseOrdersRouter.use(authenticate());

purchaseOrdersRouter.get("/", requirePermission("purchases.view"), async (req, res) => {
  res.json(await orders.listPurchaseOrders(getAuth(req), req.query));
});
purchaseOrdersRouter.get("/export", requirePermission("purchases.view", "purchases.export"), async (req, res) => {
  sendCsv(res, "commandes-fournisseurs", await orders.exportPurchaseOrdersCsv(getAuth(req), req.query));
});
purchaseOrdersRouter.get("/:id", requirePermission("purchases.view"), async (req, res) => {
  res.json(await orders.getPurchaseOrder(getAuth(req), id(req)));
});
purchaseOrdersRouter.post("/", requirePermission("purchases.create"), async (req, res) => {
  res.status(201).json(await orders.createPurchaseOrder(getAuth(req), req.body, meta(req)));
});
/** PATCH : brouillon seulement (fournisseur, date prévue, note, lignes). */
purchaseOrdersRouter.patch("/:id", requirePermission("purchases.create"), async (req, res) => {
  res.json(await orders.updatePurchaseOrder(getAuth(req), id(req), req.body, meta(req)));
});
/** Brouillon → Commandée. */
purchaseOrdersRouter.post("/:id/order", requirePermission("purchases.validate"), async (req, res) => {
  res.json(await orders.placePurchaseOrder(getAuth(req), id(req), meta(req)));
});
/** Annulation : le droit exigé dépend de l'état (contrôlé par le service). */
purchaseOrdersRouter.post("/:id/cancel", requireAnyPermission("purchases.create", "purchases.validate"), async (req, res) => {
  res.json(await orders.cancelPurchaseOrder(getAuth(req), id(req), req.body, meta(req)));
});
/** Reçue en partie → Reçue (reliquat abandonné). */
purchaseOrdersRouter.post("/:id/close", requirePermission("purchases.validate"), async (req, res) => {
  res.json(await orders.closePurchaseOrder(getAuth(req), id(req), req.body, meta(req)));
});

// ---------------------------------------------------------------------------
// /api/v1/goods-receipts (et retours au fournisseur)
// ---------------------------------------------------------------------------

export const goodsReceiptsRouter: ExpressRouter = Router();
goodsReceiptsRouter.use(authenticate());

goodsReceiptsRouter.get("/", requirePermission("purchases.view"), async (req, res) => {
  res.json(await receipts.listGoodsReceipts(getAuth(req), req.query));
});
goodsReceiptsRouter.get("/export", requirePermission("purchases.view", "purchases.export"), async (req, res) => {
  sendCsv(res, "receptions", await receipts.exportGoodsReceiptsCsv(getAuth(req), req.query));
});
goodsReceiptsRouter.get("/:id", requirePermission("purchases.view"), async (req, res) => {
  res.json(await receipts.getGoodsReceipt(getAuth(req), id(req)));
});
/** Réception d'une commande (purchaseOrderId) ou achat direct (supplierId). */
goodsReceiptsRouter.post("/", requirePermission("purchases.receive"), async (req, res) => {
  res.status(201).json(await receipts.createGoodsReceipt(getAuth(req), req.body, meta(req)));
});
goodsReceiptsRouter.post("/:id/returns", requirePermission("purchases.validate"), async (req, res) => {
  res.status(201).json(await receipts.createSupplierReturn(getAuth(req), id(req), req.body, meta(req)));
});

export const supplierReturnsRouter: ExpressRouter = Router();
supplierReturnsRouter.use(authenticate(), requirePermission("purchases.view"));
supplierReturnsRouter.get("/", async (req, res) => {
  res.json(await receipts.listSupplierReturns(getAuth(req), req.query));
});

// ---------------------------------------------------------------------------
// /api/v1/supplier-invoices
// ---------------------------------------------------------------------------

export const supplierInvoicesRouter: ExpressRouter = Router();
supplierInvoicesRouter.use(authenticate());

supplierInvoicesRouter.get("/", requirePermission("purchases.view"), async (req, res) => {
  res.json(await invoices.listSupplierInvoices(getAuth(req), req.query));
});
supplierInvoicesRouter.get("/export", requirePermission("purchases.view", "purchases.export"), async (req, res) => {
  sendCsv(res, "factures-fournisseurs", await invoices.exportSupplierInvoicesCsv(getAuth(req), req.query));
});
supplierInvoicesRouter.get("/:id", requirePermission("purchases.view"), async (req, res) => {
  res.json(await invoices.getSupplierInvoice(getAuth(req), id(req)));
});
supplierInvoicesRouter.post("/", requirePermission("purchases.validate"), async (req, res) => {
  res.status(201).json(await invoices.createSupplierInvoice(getAuth(req), req.body, meta(req)));
});
supplierInvoicesRouter.post("/:id/cancel", requirePermission("purchases.validate"), async (req, res) => {
  res.json(await invoices.cancelSupplierInvoice(getAuth(req), id(req), req.body, meta(req)));
});

// ---------------------------------------------------------------------------
// /api/v1/supplier-payments
// ---------------------------------------------------------------------------

export const supplierPaymentsRouter: ExpressRouter = Router();
supplierPaymentsRouter.use(authenticate());

supplierPaymentsRouter.get("/", requirePermission("purchases.view"), async (req, res) => {
  res.json(await invoices.listSupplierPayments(getAuth(req), req.query));
});
supplierPaymentsRouter.get("/:id", requirePermission("purchases.view"), async (req, res) => {
  res.json(await invoices.getSupplierPayment(getAuth(req), id(req)));
});
supplierPaymentsRouter.post("/", requirePermission("purchases.pay"), async (req, res) => {
  res.status(201).json(await invoices.recordSupplierPayment(getAuth(req), req.body, meta(req)));
});
supplierPaymentsRouter.post("/:id/cancel", requirePermission("purchases.pay"), async (req, res) => {
  res.json(await invoices.cancelSupplierPayment(getAuth(req), id(req), req.body, meta(req)));
});

// ---------------------------------------------------------------------------
// /api/v1/purchases/lookup : recherches des écrans d'achat
// ---------------------------------------------------------------------------

export const purchasesLookupRouter: ExpressRouter = Router();
purchasesLookupRouter.use(authenticate(), requirePermission("purchases.view"));
purchasesLookupRouter.get("/products", async (req, res) => {
  res.json(await lookup.searchPurchaseProducts(getAuth(req), req.query));
});
/** Produits en rupture ou sous le seuil d'alerte, pour préremplir une commande. */
purchasesLookupRouter.get("/restock", requirePermission("purchases.create"), async (req, res) => {
  res.json(await lookup.restockSuggestions(getAuth(req), req.query));
});
purchasesLookupRouter.get("/suppliers", async (req, res) => {
  res.json(await lookup.searchPurchaseSuppliers(getAuth(req), req.query));
});
purchasesLookupRouter.get("/payment-methods", requirePermission("purchases.pay"), async (req, res) => {
  res.json(await lookup.listPurchasePaymentMethods(getAuth(req)));
});
