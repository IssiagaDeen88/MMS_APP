import type { PermissionCode } from "@micka/shared";
import { BottomTabBar, Tabs } from "expo-router/tabs";
import { Easing, useWindowDimensions } from "react-native";
import { House, Package, ShoppingCart, UserRound, Users, Wrench, type LucideIcon } from "@/components/icons";
import { useAuth } from "@/features/auth/auth-context";
import { useUnreadCount } from "@/features/notifications/api";
import { usePushNotifications } from "@/features/notifications/push";
import { OfflineBanner } from "@/features/offline/offline-banner";
import { useReduceMotion } from "@/lib/motion";
import { colors } from "@/lib/theme";

/**
 * Onglets de l'application, affichés selon les droits de l'utilisateur (comme le menu du Web).
 * Le serveur vérifie de toute façon chaque droit : masquer un onglet n'est qu'un confort.
 */
const TABS: { name: string; title: string; icon: LucideIcon; anyOf?: PermissionCode[] }[] = [
  { name: "index", title: "Accueil", icon: House },
  { name: "ventes", title: "Ventes", icon: ShoppingCart, anyOf: ["sales.view", "sales.create"] },
  { name: "produits", title: "Produits", icon: Package, anyOf: ["products.view"] },
  { name: "clients", title: "Clients", icon: Users, anyOf: ["customers.view"] },
  { name: "prestations", title: "Services", icon: Wrench, anyOf: ["services.view"] },
  { name: "compte", title: "Compte", icon: UserRound },
];

export default function AppTabs() {
  const { hasPermission } = useAuth();
  usePushNotifications();
  const unread = useUnreadCount().data?.unread ?? 0;
  const reduceMotion = useReduceMotion();
  const { width } = useWindowDimensions();
  return (
    <Tabs
      tabBar={(props) => (
        <>
          <OfflineBanner />
          <BottomTabBar {...props} />
        </>
      )}
      screenOptions={{
        headerShown: false,
        // Changement d'onglet : l'écran glisse vers la gauche ou la droite selon la place de l'onglet dans la
        // barre (aucune animation si le téléphone les réduit).
        ...(reduceMotion
          ? { animation: "none" as const }
          : {
              transitionSpec: { animation: "timing" as const, config: { duration: 260, easing: Easing.out(Easing.cubic) } },
              sceneStyleInterpolator: ({ current }) => ({
                sceneStyle: { transform: [{ translateX: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [-width, 0, width] }) }] },
              }),
            }),
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
        // 6 onglets sur un petit écran : libellés à taille fixe, sinon ils se chevauchent.
        tabBarAllowFontScaling: false,
      }}
    >
      {TABS.map(({ name, title, icon: Icon, anyOf }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            href: !anyOf || anyOf.some(hasPermission) ? undefined : null,
            tabBarIcon: ({ color, size }) => <Icon color={color} size={size} />,
            // Notifications non lues : pastille sur l'accueil (la cloche est en haut de l'accueil).
            ...(name === "index" && unread > 0 && { tabBarBadge: unread > 99 ? "99+" : unread }),
          }}
        />
      ))}
    </Tabs>
  );
}
