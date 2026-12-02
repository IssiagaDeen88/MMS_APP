import type { ModuleKey } from "@micka/shared";
import { Tabs } from "expo-router/tabs";
import { House, Package, ShoppingCart, UserRound, Users, type LucideIcon } from "lucide-react-native";
import { useAuth } from "@/features/auth/auth-context";
import { colors } from "@/lib/theme";

/**
 * Onglets de l'application, affichés selon les droits de l'utilisateur (comme le menu du Web).
 * Le serveur vérifie de toute façon chaque droit : masquer un onglet n'est qu'un confort.
 */
const TABS: { name: string; title: string; icon: LucideIcon; modules?: ModuleKey[] }[] = [
  { name: "index", title: "Accueil", icon: House },
  { name: "vendre", title: "Vendre", icon: ShoppingCart, modules: ["sales", "services"] },
  { name: "produits", title: "Produits", icon: Package, modules: ["products", "stock"] },
  { name: "clients", title: "Clients", icon: Users, modules: ["customers"] },
  { name: "compte", title: "Compte", icon: UserRound },
];

export default function AppTabs() {
  const { hasModule } = useAuth();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: 12, fontWeight: "600" },
      }}
    >
      {TABS.map(({ name, title, icon: Icon, modules }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            href: !modules || modules.some(hasModule) ? undefined : null,
            tabBarIcon: ({ color, size }) => <Icon color={color} size={size} />,
          }}
        />
      ))}
    </Tabs>
  );
}
