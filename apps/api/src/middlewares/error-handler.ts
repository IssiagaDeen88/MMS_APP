import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { HttpError } from "../lib/http-error.js";
import { reportError } from "../lib/sentry.js";

/**
 * Format unique des erreurs renvoyées par l'API :
 *   { "error": { "code": "...", "message": "...", "details"?: ... } }
 * Les détails techniques ne sont jamais envoyés au client : ils vont dans le journal (et à Sentry s'il est activé).
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, ...(err.details !== undefined && { details: err.details }) },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Certaines données envoyées sont invalides.",
        details: err.issues.map((issue) => ({ champ: issue.path.join("."), message: issue.message })),
      },
    });
    return;
  }

  // Corps JSON mal formé (envoyé par express.json()).
  if (typeof err === "object" && err !== null && "type" in err && err.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "INVALID_JSON", message: "Le corps de la requête n'est pas un JSON valide." } });
    return;
  }

  // Corps trop volumineux (limite d'express.json() ou d'un envoi de fichier).
  if (typeof err === "object" && err !== null && "type" in err && err.type === "entity.too.large") {
    res.status(413).json({ error: { code: "FILE_TOO_LARGE", message: "Le contenu envoyé est trop volumineux." } });
    return;
  }

  req.log.error({ err }, "Erreur non gérée");
  reportError(err, {
    source: "requête",
    route: `${req.method} ${req.baseUrl}${req.route?.path ?? req.path}`,
    userId: req.auth?.userId,
    companyId: req.auth?.companyId,
  });
  res.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "Une erreur interne est survenue. Veuillez réessayer." },
  });
};
