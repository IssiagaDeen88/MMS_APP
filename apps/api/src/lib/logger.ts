import { pino } from "pino";
import { env, isProduction } from "../config/env.js";

/**
 * Journal de l'API. Les informations sensibles (mots de passe, jetons, cookies)
 * sont masquées avant écriture.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      'res.headers["set-cookie"]',
      "*.password",
      "*.passwordHash",
      "*.token",
      "*.refreshToken",
    ],
    censor: "[masqué]",
  },
  ...(isProduction
    ? {}
    : { transport: { target: "pino-pretty", options: { translateTime: "HH:MM:ss", ignore: "pid,hostname" } } }),
});
