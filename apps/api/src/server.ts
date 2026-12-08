// En premier : Sentry doit être prêt avant le reste de l'API.
import { flushErrors, reportError } from "./lib/sentry.js";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { purgeOldNotifications } from "./lib/notifications.js";
import { startPushJob } from "./lib/push.js";
import { startCashAutoCloseJob } from "./modules/cash/cash-auto-close.js";

const server = createApp().listen(env.PORT, () => {
  logger.info(`API démarrée sur http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

/** Clôture automatique des caisses à 23 h 55 (rattrapage au démarrage, puis chaque minute). */
const stopCashAutoClose = startCashAutoCloseJob();

/** Notifications push vers l'application mobile (après chaque notification, et toutes les 30 secondes). */
const stopPush = startPushJob();

/** Nettoyage des notifications lues depuis plus de 90 jours : au démarrage, puis une fois par jour. */
const purge = () =>
  purgeOldNotifications()
    .then((n) => n > 0 && logger.info(`Notifications : ${n} ancienne(s) notification(s) lue(s) supprimée(s).`))
    .catch((err) => {
      logger.error({ err }, "Nettoyage des notifications impossible");
      reportError(err, { source: "nettoyage des notifications" });
    });
void purge();
const purgeTimer = setInterval(() => void purge(), 24 * 3600_000);
purgeTimer.unref();

/** Arrêt propre : on termine les requêtes en cours puis on ferme la connexion à la base. */
let stopping = false;
function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  stopCashAutoClose();
  stopPush();
  clearInterval(purgeTimer);
  logger.info(`${signal} reçu : arrêt de l'API…`);

  const forceExit = setTimeout(() => {
    logger.error("Arrêt forcé (délai dépassé)");
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  server.close(async () => {
    await prisma.$disconnect();
    await flushErrors();
    logger.info("API arrêtée.");
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

process.on("unhandledRejection", (reason) => {
  logger.fatal({ err: reason }, "Promesse rejetée non gérée");
  reportError(reason, { source: "promesse non gérée" });
  shutdown("unhandledRejection");
});
