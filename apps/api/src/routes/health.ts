import { Router, type Router as ExpressRouter } from "express";
import { prisma } from "../lib/prisma.js";

export const healthRouter: ExpressRouter = Router();

/** GET /api/v1/health : indique si l'API et la base de données répondent. */
healthRouter.get("/", async (req, res) => {
  const startedAt = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok", database: "ok", latencyMs: Date.now() - startedAt, time: new Date().toISOString() });
  } catch (err) {
    req.log.error({ err }, "Base de données injoignable");
    res.status(503).json({ status: "degraded", database: "unreachable", time: new Date().toISOString() });
  }
});
