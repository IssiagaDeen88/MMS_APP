import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { startCashAutoCloseJob } from "./modules/cash/cash-auto-close.js";

const server = createApp().listen(env.PORT, () => {
  logger.info(`API démarrée sur http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

/** Clôture automatique des caisses à 23 h 55 (rattrapage au démarrage, puis chaque minute). */
const stopCashAutoClose = startCashAutoCloseJob();

/** Arrêt propre : on termine les requêtes en cours puis on ferme la connexion à la base. */
let stopping = false;
function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  stopCashAutoClose();
  logger.info(`${signal} reçu : arrêt de l'API…`);

  const forceExit = setTimeout(() => {
    logger.error("Arrêt forcé (délai dépassé)");
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  server.close(async () => {
    await prisma.$disconnect();
    logger.info("API arrêtée.");
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

process.on("unhandledRejection", (reason) => {
  logger.fatal({ err: reason }, "Promesse rejetée non gérée");
  shutdown("unhandledRejection");
});
