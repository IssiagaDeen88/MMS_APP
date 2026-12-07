import { useQueryClient } from "@tanstack/react-query";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Notifications from "expo-notifications";
import { useRouter, type Href } from "expo-router";
import { EXPENSES_HREF } from "@/features/expenses/api";
import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import { api } from "@/lib/api-client";
import { useUnreadCount } from "./api";

/**
 * Notifications push : le serveur les envoie (service d'Expo, puis FCM) à chaque notification de la cloche.
 * - à la connexion : autorisation demandée une fois, jeton de l'appareil envoyé au serveur ;
 * - à la déconnexion : le serveur oublie l'appareil (rien à faire ici) ;
 * - toucher une notification ouvre l'écran correspondant et la marque comme lue.
 * Expo Go ne reçoit pas les push sur Android : il faut l'application de développement (ou l'application publiée).
 */

/** Application ouverte : la notification s'affiche aussi en bannière. */
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }),
});

const CHANNEL_ID = "default";
const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

/** Lien du Web (enregistré dans la notification) → écran du mobile ; à défaut, la liste des notifications. */
export function mobileRouteFor(link: string | null | undefined): Href {
  const path = (link ?? "").split("?")[0] ?? "";
  const match = (re: RegExp) => path.match(re)?.[1];
  const product = match(/^\/produits\/([0-9a-f-]{36})$/);
  if (product) return { pathname: "/produits/[id]", params: { id: product } };
  const customer = match(/^\/clients\/([0-9a-f-]{36})$/);
  if (customer) return { pathname: "/clients/[id]", params: { id: customer } };
  const order = match(/^\/services\/prestations\/([0-9a-f-]{36})$/);
  if (order) return { pathname: "/prestations/[id]", params: { id: order } };
  const sale = match(/^\/ventes\/([0-9a-f-]{36})$/);
  if (sale) return { pathname: "/ventes/[id]", params: { id: sale } };
  // Dépense à valider : « /finances/depenses?voir=<id> ».
  if (path === "/finances/depenses") {
    const expense = (link ?? "").match(/[?&]voir=([0-9a-f-]{36})/)?.[1];
    return expense ? { pathname: "/depenses/[id]", params: { id: expense } } : EXPENSES_HREF;
  }
  return "/notifications";
}

/** Demande l'autorisation et renvoie le jeton Expo de l'appareil (null : refusé, Expo Go ou projet non configuré). */
async function devicePushToken(): Promise<string | null> {
  if (isExpoGo) return null;
  // Android 13+ : la demande d'autorisation n'apparaît qu'une fois le canal créé.
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: "Notifications",
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#0b7a1f",
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== "granted") return null;

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) {
    console.warn("Notifications push : projet EAS non configuré (extra.eas.projectId).");
    return null;
  }
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

/** À utiliser une fois, dans la partie connectée de l'application. */
export function usePushNotifications() {
  const qc = useQueryClient();
  const router = useRouter();
  const unread = useUnreadCount().data?.unread;
  const lastResponse = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);

  // Enregistrement de l'appareil pour la session en cours (une erreur ne bloque jamais l'application).
  useEffect(() => {
    let cancelled = false;
    devicePushToken()
      .then((token) => {
        if (token && !cancelled) return api.request("/notifications/devices", { method: "POST", body: { token, platform: Platform.OS } });
      })
      .catch((err: unknown) => console.warn("Notifications push : enregistrement impossible", err));
    return () => {
      cancelled = true;
    };
  }, []);

  // Notification reçue application ouverte : cloche et pastille à jour tout de suite.
  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener(() => {
      void qc.invalidateQueries({ queryKey: ["notifications"] });
    });
    return () => sub.remove();
  }, [qc]);

  // Nombre sur l'icône de l'application = notifications non lues.
  useEffect(() => {
    if (unread !== undefined && !isExpoGo) void Notifications.setBadgeCountAsync(unread).catch(() => {});
  }, [unread]);

  // Notification touchée (application ouverte, en arrière-plan ou fermée) : écran correspondant, marquée lue.
  useEffect(() => {
    if (!lastResponse || lastResponse.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const request = lastResponse.notification.request;
    if (handled.current === request.identifier) return;
    handled.current = request.identifier;
    const data = (request.content.data ?? {}) as { notificationId?: string; link?: string | null };
    if (data.notificationId) {
      void api
        .request("/notifications/read", { method: "POST", body: { ids: [data.notificationId] } })
        .then(() => qc.invalidateQueries({ queryKey: ["notifications"] }))
        .catch(() => {});
    }
    router.push(mobileRouteFor(data.link));
    void Notifications.clearLastNotificationResponseAsync();
  }, [lastResponse, qc, router]);
}
