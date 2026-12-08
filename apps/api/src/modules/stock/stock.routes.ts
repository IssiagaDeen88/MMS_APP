import { idSchema } from "@micka/shared";
import { Router, type Request, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import * as inventories from "./inventories.service.js";
import * as stock from "./stock.service.js";

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });

/** /api/v1/stock : opérations, historique, synthèse. */
export const stockRouter: ExpressRouter = Router();
stockRouter.use(authenticate());

stockRouter.post("/entries", requirePermission("stock.create"), async (req, res) => {
  res.status(201).json(await stock.addEntry(getAuth(req), req.body, meta(req)));
});
stockRouter.post("/exits", requirePermission("stock.create"), async (req, res) => {
  res.status(201).json(await stock.addExit(getAuth(req), req.body, meta(req)));
});
stockRouter.post("/adjustments", requirePermission("stock.adjust"), async (req, res) => {
  res.status(201).json(await stock.adjust(getAuth(req), req.body, meta(req)));
});

stockRouter.get("/movements", requirePermission("stock.view"), async (req, res) => {
  res.json(await stock.listMovements(getAuth(req), req.query));
});
stockRouter.get("/movements/export", requirePermission("stock.export"), async (req, res) => {
  const csv = await stock.exportMovementsCsv(getAuth(req), req.query);
  res
    .set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="mouvements-stock-${new Date().toISOString().slice(0, 10)}.csv"` })
    .send(csv);
});
stockRouter.get("/summary", requirePermission("stock.view"), async (req, res) => {
  res.json(await stock.getSummary(getAuth(req)));
});

/** /api/v1/inventories */
export const inventoriesRouter: ExpressRouter = Router();
inventoriesRouter.use(authenticate());
const inventoryId = (req: Request) => idSchema.parse(req.params.id);

inventoriesRouter.get("/", requirePermission("stock.view"), async (req, res) => {
  res.json(await inventories.listInventories(getAuth(req), req.query));
});
inventoriesRouter.post("/", requirePermission("stock.inventory"), async (req, res) => {
  res.status(201).json(await inventories.createInventory(getAuth(req), req.body, meta(req)));
});
inventoriesRouter.get("/:id", requirePermission("stock.view"), async (req, res) => {
  res.json(await inventories.getInventory(getAuth(req), inventoryId(req)));
});
inventoriesRouter.put("/:id/lines", requirePermission("stock.inventory"), async (req, res) => {
  res.json(await inventories.countInventory(getAuth(req), inventoryId(req), req.body));
});
inventoriesRouter.post("/:id/validate", requirePermission("stock.validate"), async (req, res) => {
  res.json(await inventories.validateInventory(getAuth(req), inventoryId(req), meta(req)));
});
inventoriesRouter.post("/:id/cancel", requirePermission("stock.inventory"), async (req, res) => {
  res.json(await inventories.cancelInventory(getAuth(req), inventoryId(req), meta(req)));
});
