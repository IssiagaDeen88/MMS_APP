import Constants from "expo-constants";

/**
 * Adresse de l'API.
 * - EXPO_PUBLIC_API_URL si elle est définie (recette, production, ou réseau particulier) ;
 * - sinon, en développement avec Expo Go : l'ordinateur qui sert l'application (même Wi-Fi), port 4000.
 */
const API_PORT = 4000;

function devHost(): string | null {
  // hostUri ressemble à « 192.168.1.20:8081 » : on garde l'adresse de l'ordinateur.
  const hostUri = Constants.expoConfig?.hostUri ?? null;
  const host = hostUri?.split(":")[0];
  return host ? host : null;
}

export function apiBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  const host = devHost();
  return host ? `http://${host}:${API_PORT}/api/v1` : `http://localhost:${API_PORT}/api/v1`;
}
