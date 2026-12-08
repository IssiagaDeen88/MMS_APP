import * as Sentry from "@sentry/react";
import { ApiError } from "./api-client";

/**
 * Suivi des erreurs du site (Sentry). Désactivé tant que VITE_SENTRY_DSN n'est pas renseigné à la compilation.
 *
 * Seules les erreurs inattendues du site sont envoyées (page qui plante, bogue JavaScript) :
 * jamais les réponses de l'API (droits, données invalides, refus métier, réseau coupé),
 * l'API envoyant elle-même ses propres erreurs.
 * Aucune donnée personnelle : ni contenu des formulaires, ni paramètres d'adresse (recherches),
 * ni journal de la console ; seulement l'identifiant de l'utilisateur et de l'entreprise.
 */
const dsn: string | undefined = import.meta.env.VITE_SENTRY_DSN || undefined;
export const sentryEnabled = Boolean(dsn);

/** Adresse sans ses paramètres (?q=nom du client…). */
const withoutQuery = (url: unknown) => (typeof url === "string" ? url.split(/[?#]/)[0] : url);

/** Nouvelle version du site déployée : les anciens fichiers de la page n'existent plus. */
export const isStaleBundleError = (err: unknown) =>
  err instanceof Error && /dynamically imported module|Importing a module script failed|error loading dynamically/i.test(err.message);

export function initSentry() {
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment: import.meta.env.VITE_SENTRY_ENVIRONMENT || import.meta.env.MODE,
    release: `micka-web@${__APP_VERSION__}`,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    },
    // Erreurs seulement : pas de mesure des performances ni d'enregistrement des écrans.
    tracesSampleRate: 0,
    beforeSend(event, hint) {
      const err = hint.originalException;
      if (err instanceof ApiError || isStaleBundleError(err)) return null;
      if (event.request) event.request = { url: withoutQuery(event.request.url) as string | undefined };
      if (event.user) event.user = { id: event.user.id };
      return event;
    },
    beforeBreadcrumb(crumb) {
      if (crumb.category === "console") return null;
      if (crumb.data) {
        for (const key of ["url", "from", "to"]) if (key in crumb.data) crumb.data[key] = withoutQuery(crumb.data[key]);
      }
      return crumb;
    },
  });
}

/** Utilisateur connecté, pour retrouver le contexte d'une erreur (identifiants seulement). */
export function setErrorUser(ids: { userId: string; companyId: string } | null) {
  if (!sentryEnabled) return;
  Sentry.setUser(ids && { id: ids.userId });
  Sentry.setTag("companyId", ids?.companyId);
}

/** Envoie une erreur inattendue (sans effet si Sentry est désactivé). */
export function reportError(err: unknown, source: string) {
  if (!sentryEnabled || err instanceof ApiError || isStaleBundleError(err)) return;
  Sentry.captureException(err, { tags: { source } });
}
