import * as Sentry from "@sentry/react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { ApiError } from "./api-client";

/**
 * Suivi des erreurs de l'application (Sentry). Désactivé tant que EXPO_PUBLIC_SENTRY_DSN n'est pas renseigné
 * (développement) ; en recette et en production, la valeur est donnée par l'environnement EAS.
 *
 * Seules les erreurs inattendues sont envoyées (écran qui plante, bogue, plantage de l'application) :
 * jamais les réponses de l'API (droits, saisie, refus métier) ni les coupures de réseau.
 * Aucune donnée personnelle : ni capture d'écran, ni contenu des écrans, ni paramètres d'adresse,
 * ni journal de la console ; seulement l'identifiant de l'utilisateur et de l'entreprise.
 */
const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN || undefined;
export const sentryEnabled = Boolean(dsn);

/** Expo Go ne contient pas la partie native de Sentry : seules les erreurs JavaScript y sont suivies. */
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

const withoutQuery = (url: unknown) => (typeof url === "string" ? url.split(/[?#]/)[0] : url);

export function initSentry() {
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment: process.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT || (__DEV__ ? "development" : "production"),
    enableNative: !inExpoGo,
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    reportAccessibilityIdentifier: false,
    enableCaptureFailedRequests: false,
    // Erreurs seulement : pas de mesure des performances ni d'enregistrement des écrans.
    tracesSampleRate: 0,
    beforeSend(event, hint) {
      if (hint.originalException instanceof ApiError) return null;
      if (event.request) event.request = { url: withoutQuery(event.request.url) as string | undefined };
      if (event.user) event.user = { id: event.user.id };
      return event;
    },
    beforeBreadcrumb(crumb) {
      if (crumb.category === "console") return null;
      if (crumb.data && "url" in crumb.data) crumb.data.url = withoutQuery(crumb.data.url);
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

/** Enveloppe l'écran racine : erreurs de rendu et plantages suivis (sans effet si Sentry est désactivé). */
export const wrapRoot = <P extends Record<string, unknown>>(Root: React.ComponentType<P>) =>
  sentryEnabled ? Sentry.wrap(Root) : Root;
