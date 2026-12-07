import { onlineManager } from "@tanstack/react-query";
import { useNetworkState } from "expo-network";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { useAuth } from "@/features/auth/auth-context";
import { api } from "@/lib/api-client";
import { localCopyInfo, refreshLocalCopy, type LocalCopyInfo } from "./local-copy";

/**
 * État de la connexion et copie locale (section 7.1).
 * - En ligne = le téléphone a un réseau ET le serveur répond (un Wi-Fi sans Internet compte comme hors ligne).
 * - Copie locale rafraîchie à la connexion, au retour du réseau, au retour dans l'application et toutes les 10 minutes.
 * - Retour du réseau après un démarrage hors ligne : le profil est relu (droits à jour, session vérifiée).
 */

interface OfflineValue {
  online: boolean;
  /** Copie locale de l'utilisateur (null : pas encore téléchargée). */
  copy: LocalCopyInfo | null;
  refreshingCopy: boolean;
  refreshCopy: () => Promise<void>;
}

const OfflineContext = createContext<OfflineValue | null>(null);

const COPY_EVERY_MS = 10 * 60_000;
const PING_EVERY_MS = 20_000;

export function OfflineProvider({ children }: { children: ReactNode }) {
  const { status, me, startedOffline, reloadMe } = useAuth();
  const userId = me?.user.id ?? null;
  const net = useNetworkState();
  const networkUp = net.isConnected !== false && net.isInternetReachable !== false;
  const [serverUp, setServerUp] = useState(true);
  const online = networkUp && serverUp;

  const [copy, setCopy] = useState<LocalCopyInfo | null>(null);
  const [refreshingCopy, setRefreshingCopy] = useState(false);
  const refreshing = useRef(false);

  // Chaque requête vers le serveur indique s'il répond.
  useEffect(() => {
    api.setOnReachability(setServerUp);
    return () => api.setOnReachability(undefined);
  }, []);

  // Réseau présent mais serveur muet : on vérifie régulièrement s'il répond de nouveau.
  useEffect(() => {
    if (!networkUp || serverUp) return;
    const timer = setInterval(() => void api.ping().then((ok) => ok && setServerUp(true)), PING_EVERY_MS);
    return () => clearInterval(timer);
  }, [networkUp, serverUp]);

  // Hors ligne, les écrans gardent leurs données et attendent au lieu d'afficher une erreur.
  useEffect(() => {
    onlineManager.setOnline(online);
  }, [online]);

  // Copie de l'utilisateur déjà présente sur le téléphone.
  useEffect(() => {
    setCopy(null);
    if (userId) void localCopyInfo(userId).then(setCopy);
  }, [userId]);

  const refreshCopy = useCallback(async () => {
    if (!userId || refreshing.current) return;
    refreshing.current = true;
    setRefreshingCopy(true);
    try {
      setCopy(await refreshLocalCopy(userId));
    } catch {
      // Réseau coupé pendant le téléchargement : l'ancienne copie reste en place.
    } finally {
      refreshing.current = false;
      setRefreshingCopy(false);
    }
  }, [userId]);

  // Connecté et en ligne : profil relu si l'application a démarré sans réseau, puis copie rafraîchie.
  useEffect(() => {
    if (status !== "signedIn" || !online || !userId) return;
    void (async () => {
      if (startedOffline) await reloadMe().catch(() => undefined);
      await refreshCopy();
    })();
    const timer = setInterval(() => void refreshCopy(), COPY_EVERY_MS);
    const sub = AppState.addEventListener("change", (state) => state === "active" && void refreshCopy());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [status, online, userId, startedOffline, reloadMe, refreshCopy]);

  const value = useMemo<OfflineValue>(() => ({ online, copy, refreshingCopy, refreshCopy }), [online, copy, refreshingCopy, refreshCopy]);
  return <OfflineContext.Provider value={value}>{children}</OfflineContext.Provider>;
}

export function useOffline(): OfflineValue {
  const value = useContext(OfflineContext);
  if (!value) throw new Error("useOffline doit être utilisé dans OfflineProvider.");
  return value;
}
