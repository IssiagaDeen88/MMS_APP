import { idSchema, PARTNER_IMPORT_MAX_BYTES } from "@micka/shared";
import express, { Router, type Request, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import * as partnerImport from "../partners/partners-import.service.js";
import * as receipts from "../sales/receipts.service.js";
import * as service from "./customers.service.js";

/** Clients : fiches, registre des soldes, export et import CSV. */
export const customersRouter: ExpressRouter = Router();
customersRouter.use(authenticate());

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });
const id = (req: Request) => idSchema.parse(req.params.id);
const csv = (filename: string, body: string) => ({
  headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"` },
  body,
});
const csvBody = express.raw({ type: () => true, limit: PARTNER_IMPORT_MAX_BYTES });

/** GET /api/v1/customers : liste (recherche nom / téléphone, état, solde) + totaux. */
customersRouter.get("/", requirePermission("customers.view"), async (req, res) => {
  res.json(await service.listCustomers(getAuth(req), req.query));
});

/** GET /api/v1/customers/export : fichier CSV pour Excel (mêmes filtres que la liste). */
customersRouter.get("/export", requirePermission("customers.export"), async (req, res) => {
  const file = csv(`clients-${new Date().toISOString().slice(0, 10)}.csv`, await service.exportCustomersCsv(getAuth(req), req.query));
  res.set(file.headers).send(file.body);
});

/** Import CSV : modèle, analyse (sans enregistrement), import en tout ou rien. */
customersRouter.get("/import/template", requirePermission("customers.create"), (_req, res) => {
  const file = csv("modele-import-clients.csv", partnerImport.templateCsv("customer"));
  res.set(file.headers).send(file.body);
});
customersRouter.post("/import/preview", requirePermission("customers.create"), csvBody, async (req, res) => {
  res.json(await partnerImport.previewImport(getAuth(req), "customer", req.body));
});
customersRouter.post("/import", requirePermission("customers.create"), csvBody, async (req, res) => {
  res.status(201).json(await partnerImport.importPartners(getAuth(req), "customer", req.body, meta(req)));
});

/** POST /api/v1/customers : création (solde de départ facultatif). */
customersRouter.post("/", requirePermission("customers.create"), async (req, res) => {
  res.status(201).json(await service.createCustomer(getAuth(req), req.body, meta(req)));
});

customersRouter.get("/:id", requirePermission("customers.view"), async (req, res) => {
  res.json(await service.getCustomer(getAuth(req), id(req)));
});

/** GET /api/v1/customers/:id/balance-entries : historique du solde. */
customersRouter.get("/:id/balance-entries", requirePermission("customers.view"), async (req, res) => {
  res.json(await service.listCustomerBalanceEntries(getAuth(req), id(req), req.query));
});

customersRouter.patch("/:id", requirePermission("customers.update"), async (req, res) => {
  res.json(await service.updateCustomer(getAuth(req), id(req), req.body, meta(req)));
});

/** POST /api/v1/customers/:id/payments : règlement d'une créance (reçu REC-…, factures les plus anciennes d'abord). */
customersRouter.post("/:id/payments", requirePermission("cash.collect"), async (req, res) => {
  res.status(201).json(await receipts.recordCustomerPayment(getAuth(req), id(req), req.body, meta(req)));
});

/** Archivage (refusé tant que le solde n'est pas nul) et restauration. */
customersRouter.post("/:id/archive", requirePermission("customers.delete"), async (req, res) => {
  res.json(await service.setCustomerArchived(getAuth(req), id(req), true, meta(req)));
});
customersRouter.post("/:id/restore", requirePermission("customers.delete"), async (req, res) => {
  res.json(await service.setCustomerArchived(getAuth(req), id(req), false, meta(req)));
});
