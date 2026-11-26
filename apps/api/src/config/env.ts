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
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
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
