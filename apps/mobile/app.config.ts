import { existsSync } from "node:fs";
import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * Complète app.json au moment de la compilation.
 *
 * Fichier Firebase (notifications push Android, FCM) : jamais versionné. Sur EAS, il est fourni par la variable
 * d'environnement de type fichier GOOGLE_SERVICES_JSON ; en local, ./google-services.json s'il est présent.
 * Sans lui l'application se compile quand même, mais ne reçoit pas de notifications push.
 *
 * Adresse de l'API : EXPO_PUBLIC_API_URL, variable de l'environnement EAS du profil (preview = recette ;
 * production et production-apk = site en ligne). Elle est inscrite dans l'application : toute compilation
 * destinée à un téléphone sans adresse valable est refusée (voir checkApiUrl).
 */

/** Profils destinés à l'entreprise : ils ne doivent jamais viser la recette. */
const PRODUCTION_PROFILES = ["production", "production-apk"];

/**
 * Profil de compilation. Sur les serveurs d'EAS : EAS_BUILD_PROFILE. Sur le poste qui lance « eas build », cette
 * variable n'existe pas : MICKA_PROFIL (eas.json) permet de refuser tout de suite, avant l'envoi à EAS.
 */
const buildProfile = () => process.env.EAS_BUILD_PROFILE || process.env.MICKA_PROFIL;

/** Adresse HTTPS complète et publique. Un nouveau profil est contrôlé d'office ; seul « development » ne l'est pas. */
function checkApiUrl(profile: string) {
  const environment = PRODUCTION_PROFILES.includes(profile) ? "production" : "preview";
  const refuse = (reason: string): never => {
    throw new Error(
      `Profil « ${profile} » : EXPO_PUBLIC_API_URL ${reason}. Indiquez l'adresse HTTPS de l'API (ex. https://app.exemple.com/api/v1) ` +
        `dans l'environnement EAS « ${environment} » : voir docs/publication/android-apk.md.`,
    );
  };

  const value = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (!value) return refuse("est absente");
  if (!URL.canParse(value)) return refuse("n'est pas une adresse valable");
  const { protocol, hostname, pathname } = new URL(value);
  if (protocol !== "https:") refuse("doit commencer par https://");
  if (hostname === "localhost" || hostname.startsWith("[") || /^[\d.]+$/.test(hostname)) refuse("doit contenir un nom de domaine public");
  if (pathname.replace(/\/$/, "") !== "/api/v1") refuse("doit se terminer par /api/v1");
  if (PRODUCTION_PROFILES.includes(profile) && /^(recette|preview|staging|test|dev)[.-]/.test(hostname)) refuse("désigne un serveur de recette");
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const profile = buildProfile();
  if (profile && profile !== "development") checkApiUrl(profile);

  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON ?? (existsSync("./google-services.json") ? "./google-services.json" : undefined);
  return {
    ...(config as ExpoConfig),
    android: { ...config.android, ...(googleServicesFile && { googleServicesFile }) },
  };
};
