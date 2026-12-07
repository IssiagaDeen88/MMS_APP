import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { useNetworkState } from "expo-network";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { useAuth } from "@/features/auth/auth-context";
import { api } from "@/lib/api-client";
import { localCopyInfo, refreshLocalCopy, type LocalCopyInfo } from "./local-copy";
import { listOperations, onQueueChange, syncOperations } from "./queue";

/**
 * État de la connexion et copie locale (section 7.1).
 * - En ligne = le téléphone a un réseau ET le serveur répond (un Wi-Fi sans Internet compte comme hors ligne).
 * - Copie locale rafraîchie à la connexion, au retour du réseau, au retour dans l'application et toutes les 10 minutes.
 * - Retour du réseau après un démarrage hors ligne : le profil est relu (droits à jour, session vérifiée).
 * - Opérations faites hors ligne : envoyées au retour du réseau (avant de rafraîchir la copie), après chaque
 *   nouvelle opération si le réseau est là, au retour dans l'application et toutes les 10 minutes.
 */

interface OfflineValue {
  online: boolean;
  /** Copie locale de l'utilisateur (null : pas encore téléchargée). */
  copy: LocalCopyInfo | null;
  refreshingCopy: boolean;
  refreshCopy: () => Promise<void>;
  /** Opérations à envoyer et opérations refusées (à reprendre). */
  queue: { pending: number; refused: number };
  syncing: boolean;
  /** Envoie tout de suite les opérations en attente (si le réseau est là). */
  syncNow: () => Promise<void>;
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
  const qc = useQueryClient();
  const [queue, setQueue] = useState({ pending: 0, refused: 0 });
  const [syncing, setSyncing] = useState(false);
  const onlineRef = useRef(online);
  onlineRef.current = online;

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

  // Compteurs de la file, tenus à jour à chaque changement.
  useEffect(() => {
    if (!userId) return setQueue({ pending: 0, refused: 0 });
    const count = () =>
      void listOperations(userId)
        .then((ops) => setQueue({ pending: ops.filter((o) => o.status === "pending").length, refused: ops.filter((o) => o.status === "refused").length }))
        .catch(() => undefined);
    count();
    return onQueueChange(count);
  }, [userId]);

  const syncNow = useCallback(async () => {
    if (!userId || !onlineRef.current) return;
    setSyncing(true);
    try {
      const report = await syncOperations(userId);
      // Ventes et prestations reçues : les écrans en ligne se rechargent.
      if (report.sent > 0) for (const queryKey of [["sales"], ["cash"], ["services"], ["products"], ["partners"], ["dashboard"]]) void qc.invalidateQueries({ queryKey });
    } catch {
      // Base du téléphone indisponible : nouvel essai au prochain déclenchement.
    } finally {
      setSyncing(false);
    }
  }, [userId, qc]);

  // Nouvelle opération enregistrée alors que le réseau est là (serveur tombé pendant la vente) : envoi aussitôt.
  useEffect(() => {
    if (online && queue.pending > 0 && status === "signedIn") void syncNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue.pending]);

  // Connecté et en ligne : profil relu si l'application a démarré sans réseau, opérations envoyées, puis copie rafraîchie.
  useEffect(() => {
    if (status !== "signedIn" || !online || !userId) return;
    const refreshAll = async () => {
      await syncNow();
      await refreshCopy();
    };
    void (async () => {
      if (startedOffline) await reloadMe().catch(() => undefined);
      await refreshAll();
    })();
    const timer = setInterval(() => void refreshAll(), COPY_EVERY_MS);
    const sub = AppState.addEventListener("change", (state) => state === "active" && void refreshAll());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [status, online, userId, startedOffline, reloadMe, refreshCopy, syncNow]);

  const value = useMemo<OfflineValue>(
    () => ({ online, copy, refreshingCopy, refreshCopy, queue, syncing, syncNow }),
    [online, copy, refreshingCopy, refreshCopy, queue, syncing, syncNow],
  );
  return <OfflineContext.Provider value={value}>{children}</OfflineContext.Provider>;
}

export function useOffline(): OfflineValue {
  const value = useContext(OfflineContext);
  if (!value) throw new Error("useOffline doit être utilisé dans OfflineProvider.");
  return value;
}
