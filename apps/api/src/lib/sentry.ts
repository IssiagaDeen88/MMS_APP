import * as Sentry from "@sentry/node";
import { env } from "../config/env.js";
import { API_VERSION } from "./version.js";

/**
 * Suivi des erreurs (Sentry). Désactivé tant que SENTRY_DSN n'est pas renseigné (développement, tests).
 *
 * Seules les erreurs inattendues sont envoyées (500, tâches de fond, promesses non gérées) :
 * les refus normaux (données invalides, droit manquant, refus métier) ne partent jamais.
 * Aucune donnée personnelle : ni en-têtes, ni cookies, ni corps des requêtes, ni adresse IP ;
 * seulement l'identifiant de l'utilisateur et de l'entreprise, pour retrouver le contexte.
 */
export const sentryEnabled = Boolean(env.SENTRY_DSN);

if (sentryEnabled) {
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
    release: `micka-api@${API_VERSION}`,
    // Rien de ce que contiennent les requêtes ni la base : seulement l'erreur et sa pile d'appels.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    // Les erreurs des requêtes sont envoyées par le gestionnaire d'erreurs de l'API (avec l'utilisateur et la route),
    // pas par la capture automatique d'Express : sinon la même erreur partirait sans ces repères.
    integrations: [Sentry.expressIntegration({ shouldHandleError: false })],
    // Erreurs seulement : pas de mesure des performances.
    tracesSampleRate: 0,
    beforeSend(event) {
      if (event.request) {
        event.request = { method: event.request.method, url: event.request.url?.split("?")[0] };
      }
      if (event.user) event.user = { id: event.user.id };
      return event;
    },
  });
}

export interface ErrorContext {
  /** D'où vient l'erreur, ex. « requête », « clôture automatique ». */
  source: string;
  userId?: string;
  companyId?: string;
  [key: string]: unknown;
}

/** Envoie une erreur inattendue à Sentry (sans effet si Sentry est désactivé). */
export function reportError(err: unknown, { source, userId, companyId, ...extra }: ErrorContext): void {
  if (!sentryEnabled) return;
  Sentry.withScope((scope) => {
    scope.setTag("source", source);
    if (companyId) scope.setTag("companyId", companyId);
    if (userId) scope.setUser({ id: userId });
    scope.setExtras(extra);
    Sentry.captureException(err);
  });
}

/** À l'arrêt de l'API : laisse partir les erreurs en attente (2 secondes au plus). */
export async function flushErrors(): Promise<void> {
  if (sentryEnabled) await Sentry.flush(2000);
}
