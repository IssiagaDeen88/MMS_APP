/// <reference types="vite/client" />

/** Version du site (package.json), fixée à la compilation. */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** Suivi des erreurs (Sentry) : adresse « DSN » du projet du site ; vide = désactivé. */
  readonly VITE_SENTRY_DSN?: string;
  /** Nom de l'environnement dans Sentry (recette, production…). */
  readonly VITE_SENTRY_ENVIRONMENT?: string;
}
