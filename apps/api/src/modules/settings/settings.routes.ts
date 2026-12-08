import { idSchema } from "@micka/shared";
import express, { Router, type Request, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { HttpError } from "../../lib/http-error.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requirePermission } from "../../middlewares/require-permission.js";
import * as settings from "./settings.service.js";

export const settingsRouter: ExpressRouter = Router();

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });

/**
 * GET /api/v1/settings/logo/:companyId : logo de l'entreprise (PUBLIC : écran de connexion, factures, mobile).
 * L'adresse contient un numéro de version : le navigateur peut le garder longtemps en cache.
 */
settingsRouter.get("/logo/:companyId", async (req, res) => {
  const logo = await settings.getLogo(idSchema.parse(req.params.companyId));
  if (!logo) throw new HttpError(404, "NOT_FOUND", "Aucun logo.");
  res
    .set({
      "Content-Type": logo.mimeType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Last-Modified": logo.updatedAt.toUTCString(),
    })
    .send(Buffer.from(logo.data));
});

// Tout le reste demande une connexion.
settingsRouter.use(authenticate());

/** GET /api/v1/settings : entreprise, factures, seuils. */
settingsRouter.get("/", requirePermission("settings.view"), async (req, res) => {
  res.json(await settings.getSettings(getAuth(req)));
});

/** PATCH /api/v1/settings */
settingsRouter.patch("/", requirePermission("settings.update"), async (req, res) => {
  res.json(await settings.updateSettings(getAuth(req), req.body, meta(req)));
});

/** PUT /api/v1/settings/logo : corps = l'image brute (PNG, JPEG ou WebP, 500 Ko maximum). */
settingsRouter.put(
  "/logo",
  requirePermission("settings.update"),
  express.raw({ type: () => true, limit: settings.LOGO_MAX_BYTES }),
  async (req, res) => {
    res.json(await settings.setLogo(getAuth(req), req.body, meta(req)));
  },
);

/** DELETE /api/v1/settings/logo */
settingsRouter.delete("/logo", requirePermission("settings.update"), async (req, res) => {
  res.json(await settings.removeLogo(getAuth(req), meta(req)));
});

/** GET /api/v1/settings/numbering : formats et prochain numéro de chaque document. */
settingsRouter.get("/numbering", requirePermission("settings.view"), async (req, res) => {
  res.json(await settings.getNumbering(getAuth(req)));
});

/** PUT /api/v1/settings/numbering */
settingsRouter.put("/numbering", requirePermission("settings.update"), async (req, res) => {
  res.json(await settings.updateNumbering(getAuth(req), req.body, meta(req)));
});
