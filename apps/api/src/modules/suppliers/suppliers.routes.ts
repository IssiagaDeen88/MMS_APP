import { idSchema, PARTNER_IMPORT_MAX_BYTES } from "@micka/shared";
import express, { Router, type Request, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import * as partnerImport from "../partners/partners-import.service.js";
import * as service from "./suppliers.service.js";

/** Fournisseurs : fiches, registre des soldes, export et import CSV. */
export const suppliersRouter: ExpressRouter = Router();
suppliersRouter.use(authenticate());

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });
const id = (req: Request) => idSchema.parse(req.params.id);
const csv = (filename: string, body: string) => ({
  headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"` },
  body,
});
const csvBody = express.raw({ type: () => true, limit: PARTNER_IMPORT_MAX_BYTES });

/** GET /api/v1/suppliers : liste (recherche nom / téléphone, état, solde) + totaux. */
suppliersRouter.get("/", requirePermission("suppliers.view"), async (req, res) => {
  res.json(await service.listSuppliers(getAuth(req), req.query));
});

/** GET /api/v1/suppliers/export : fichier CSV pour Excel (mêmes filtres que la liste). */
suppliersRouter.get("/export", requirePermission("suppliers.view"), async (req, res) => {
  const file = csv(`fournisseurs-${new Date().toISOString().slice(0, 10)}.csv`, await service.exportSuppliersCsv(getAuth(req), req.query));
  res.set(file.headers).send(file.body);
});

/** Import CSV : modèle, analyse (sans enregistrement), import en tout ou rien. */
suppliersRouter.get("/import/template", requirePermission("suppliers.create"), (_req, res) => {
  const file = csv("modele-import-fournisseurs.csv", partnerImport.templateCsv("supplier"));
  res.set(file.headers).send(file.body);
});
suppliersRouter.post("/import/preview", requirePermission("suppliers.create"), csvBody, async (req, res) => {
  res.json(await partnerImport.previewImport(getAuth(req), "supplier", req.body));
});
suppliersRouter.post("/import", requirePermission("suppliers.create"), csvBody, async (req, res) => {
  res.status(201).json(await partnerImport.importPartners(getAuth(req), "supplier", req.body, meta(req)));
});

/** POST /api/v1/suppliers : création (solde de départ facultatif). */
suppliersRouter.post("/", requirePermission("suppliers.create"), async (req, res) => {
  res.status(201).json(await service.createSupplier(getAuth(req), req.body, meta(req)));
});

suppliersRouter.get("/:id", requirePermission("suppliers.view"), async (req, res) => {
  res.json(await service.getSupplier(getAuth(req), id(req)));
});

/** GET /api/v1/suppliers/:id/balance-entries : historique du solde. */
suppliersRouter.get("/:id/balance-entries", requirePermission("suppliers.view"), async (req, res) => {
  res.json(await service.listSupplierBalanceEntries(getAuth(req), id(req), req.query));
});

suppliersRouter.patch("/:id", requirePermission("suppliers.update"), async (req, res) => {
  res.json(await service.updateSupplier(getAuth(req), id(req), req.body, meta(req)));
});

/** Archivage (refusé tant que le solde n'est pas nul) et restauration. */
suppliersRouter.post("/:id/archive", requirePermission("suppliers.delete"), async (req, res) => {
  res.json(await service.setSupplierArchived(getAuth(req), id(req), true, meta(req)));
});
suppliersRouter.post("/:id/restore", requirePermission("suppliers.delete"), async (req, res) => {
  res.json(await service.setSupplierArchived(getAuth(req), id(req), false, meta(req)));
});
