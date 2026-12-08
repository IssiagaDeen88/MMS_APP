import { existsSync } from "node:fs";
import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * Complète app.json au moment de la compilation.
 *
 * Fichier Firebase (notifications push Android, FCM) : jamais versionné. Sur EAS, il est fourni par la variable
 * d'environnement de type fichier GOOGLE_SERVICES_JSON ; en local, ./google-services.json s'il est présent.
 * Sans lui l'application se compile quand même, mais ne reçoit pas de notifications push.
 *
 * Adresse de l'API : EXPO_PUBLIC_API_URL, variable de l'environnement EAS du profil (preview = recette,
 * production = site en ligne). Une compilation de recette ou de production sans adresse HTTPS est refusée :
 * l'application installée ne pourrait joindre aucun serveur.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const profile = process.env.EAS_BUILD_PROFILE;
  if (profile === "preview" || profile === "production") {
    const url = process.env.EXPO_PUBLIC_API_URL ?? "";
    if (!url.startsWith("https://")) {
      throw new Error(`Profil « ${profile} » : définissez EXPO_PUBLIC_API_URL (adresse HTTPS de l'API, ex. https://api.exemple.gn/api/v1) dans l'environnement EAS « ${profile} ».`);
    }
  }
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON ?? (existsSync("./google-services.json") ? "./google-services.json" : undefined);
  return {
    ...(config as ExpoConfig),
    android: { ...config.android, ...(googleServicesFile && { googleServicesFile }) },
  };
};
