import { idSchema, PRODUCT_IMPORT_MAX_BYTES } from "@micka/shared";
import express, { Router, type Request, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import * as productImport from "./products-import.service.js";
import * as products from "./products.service.js";

export const productsRouter: ExpressRouter = Router();

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });
const productId = (req: Request) => idSchema.parse(req.params.id);

/**
 * GET /api/v1/products/:id/image : image du produit (publique, comme le logo :
 * une balise <img> ne peut pas envoyer de jeton). Adresse versionnée → cache long.
 */
productsRouter.get("/:id/image", async (req, res) => {
  const image = await products.getImage(productId(req));
  if (!image) throw new HttpError(404, "NOT_FOUND", "Aucune image.");
  res
    .set({
      "Content-Type": image.mimeType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "Cross-Origin-Resource-Policy": "cross-origin",
    })
    .send(Buffer.from(image.data));
});

productsRouter.use(authenticate());

/** GET /api/v1/products : liste (recherche, catégorie, état, alertes de stock). */
productsRouter.get("/", requirePermission("products.view"), async (req, res) => {
  res.json(await products.listProducts(getAuth(req), req.query));
});

/** GET /api/v1/products/export : fichier CSV pour Excel (mêmes filtres que la liste). */
productsRouter.get("/export", requirePermission("products.export"), async (req, res) => {
  const csv = await products.exportProductsCsv(getAuth(req), req.query);
  const date = new Date().toISOString().slice(0, 10);
  res
    .set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="produits-${date}.csv"` })
    .send(csv);
});

/** GET /api/v1/products/import/template : modèle CSV à remplir dans Excel. */
productsRouter.get("/import/template", requirePermission("products.create"), (_req, res) => {
  res
    .set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="modele-import-produits.csv"' })
    .send(productImport.templateCsv());
});

/** Corps = fichier CSV brut (2 Mo maximum). */
const csvBody = express.raw({ type: () => true, limit: PRODUCT_IMPORT_MAX_BYTES });

/** POST /api/v1/products/import/preview : analyse du fichier, sans rien enregistrer. */
productsRouter.post("/import/preview", requirePermission("products.create"), csvBody, async (req, res) => {
  res.json(await productImport.previewImport(getAuth(req), req.body));
});

/** POST /api/v1/products/import : import en tout ou rien. */
productsRouter.post("/import", requirePermission("products.create"), csvBody, async (req, res) => {
  res.status(201).json(await productImport.importProducts(getAuth(req), req.body, meta(req)));
});

/** POST /api/v1/products : création (stock initial facultatif). */
productsRouter.post("/", requirePermission("products.create"), async (req, res) => {
  res.status(201).json(await products.createProduct(getAuth(req), req.body, meta(req)));
});

/** GET /api/v1/products/:id */
productsRouter.get("/:id", requirePermission("products.view"), async (req, res) => {
  res.json(await products.getProduct(getAuth(req), productId(req)));
});

/** PATCH /api/v1/products/:id */
productsRouter.patch("/:id", requirePermission("products.update"), async (req, res) => {
  res.json(await products.updateProduct(getAuth(req), productId(req), req.body, meta(req)));
});

/** POST /api/v1/products/:id/archive et /restore */
productsRouter.post("/:id/archive", requirePermission("products.delete"), async (req, res) => {
  res.json(await products.setArchived(getAuth(req), productId(req), true, meta(req)));
});
productsRouter.post("/:id/restore", requirePermission("products.delete"), async (req, res) => {
  res.json(await products.setArchived(getAuth(req), productId(req), false, meta(req)));
});

/** PUT /api/v1/products/:id/image : corps = image brute (PNG, JPEG ou WebP, 300 Ko maximum). */
productsRouter.put(
  "/:id/image",
  requirePermission("products.update"),
  express.raw({ type: () => true, limit: products.IMAGE_MAX_BYTES }),
  async (req, res) => {
    res.json(await products.setImage(getAuth(req), productId(req), req.body, meta(req)));
  },
);

/** DELETE /api/v1/products/:id/image */
productsRouter.delete("/:id/image", requirePermission("products.update"), async (req, res) => {
  res.json(await products.removeImage(getAuth(req), productId(req), meta(req)));
});
