import "dotenv/config";
import { z } from "zod";

/**
 * Configuration de l'API, lue depuis les variables d'environnement (.env).
 * Si une valeur obligatoire manque ou est invalide, le serveur refuse de démarrer.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /** Origines autorisées à appeler l'API (site Web), séparées par des virgules. */
  WEB_ORIGIN: z
    .string()
    .min(1)
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  /** Clé secrète de signature des jetons d'accès (au moins 32 caractères). */
  JWT_SECRET: z.string().min(32, { error: "doit contenir au moins 32 caractères" }),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  LOGIN_MAX_FAILURES: z.coerce.number().int().min(3).max(20).default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),

  /** Documentation Swagger (/api/v1/docs) : ouverte par défaut, sauf en production. */
  API_DOCS_ENABLED: z.stringbool().optional(),

  /** Suivi des erreurs (Sentry) : désactivé sans adresse. */
  SENTRY_DSN: z.url().optional(),
  /** Nom de l'environnement dans Sentry (ex. recette, production) ; NODE_ENV par défaut. */
  SENTRY_ENVIRONMENT: z.string().trim().min(1).optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // On n'affiche que le nom des variables en erreur, jamais leur valeur.
  const problems = parsed.error.issues
    .map((issue) => `  - ${issue.path.join(".")} : ${issue.message}`)
    .join("\n");
  console.error(`Configuration invalide (fichier .env) :\n${problems}`);
  process.exit(1);
}

export const env = parsed.data;
export const isProduction = env.NODE_ENV === "production";
export const apiDocsEnabled = env.API_DOCS_ENABLED ?? !isProduction;
