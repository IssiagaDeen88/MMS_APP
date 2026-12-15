import type { ModuleKey } from "@micka/shared";
import { useRouter, type Href } from "expo-router";
import { Pressable, View } from "react-native";
import { Banknote, Boxes, ChartColumn, ChevronRight, Landmark, ShieldCheck, Truck, type LucideIcon } from "@/components/icons";
import { Text } from "@/components/text";
import { Card } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { colors, radius, space } from "@/lib/theme";

/**
 * Section « Administration » du compte : chaque bouton ouvre l'écran de sa section dans l'application
 * (route /admin/…). Une ligne n'apparaît que si l'utilisateur a accès au module (comme le menu du Web) ;
 * le serveur vérifie de toute façon chaque droit. Les sections s'ajoutent ici au fur et à mesure.
 */
const SECTIONS: { label: string; hint: string; href: Href; icon: LucideIcon; modules: ModuleKey[] }[] = [
  { label: "Utilisateurs", hint: "Comptes, rôles, mots de passe, désactivation", href: "/admin/utilisateurs" as Href, icon: ShieldCheck, modules: ["users"] },
  { label: "Caisse", hint: "Sessions ouvertes, clôtures, comptage et écarts", href: "/admin/caisse" as Href, icon: Banknote, modules: ["cash"] },
  { label: "Finances", hint: "Trésorerie, journal, transferts entre modes", href: "/admin/finances" as Href, icon: Landmark, modules: ["finance"] },
  { label: "Stock", hint: "Valeur, alertes, entrées, sorties, corrections, mouvements", href: "/admin/stock" as Href, icon: Boxes, modules: ["stock"] },
  { label: "Fournisseurs", hint: "Fiches, dettes, règlements, historique du solde", href: "/admin/fournisseurs" as Href, icon: Truck, modules: ["suppliers"] },
  { label: "Rapports", hint: "Ventes, stock, achats, finances : chiffres et PDF / Excel", href: "/admin/rapports" as Href, icon: ChartColumn, modules: ["reports"] },
];

export function AdminLinks() {
  const router = useRouter();
  const { hasModule } = useAuth();
  const sections = SECTIONS.filter((s) => s.modules.some(hasModule));
  if (sections.length === 0) return null;
  return (
    <Card style={{ gap: space(1) }}>
      <Text style={{ fontSize: 16, fontWeight: "600", color: colors.foreground }}>Administration</Text>
      <View style={{ marginTop: space(1) }}>
        {sections.map(({ label, hint, href, icon: Icon }) => (
          <Pressable
            key={label}
            onPress={() => router.push(href)}
            accessibilityRole="button"
            accessibilityLabel={label}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: space(3),
              minHeight: 56,
              paddingHorizontal: space(2),
              borderRadius: radius.sm,
              backgroundColor: pressed ? colors.muted : "transparent",
            })}
          >
            <Icon size={20} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, fontWeight: "600", color: colors.foreground }}>{label}</Text>
              <Text style={{ fontSize: 13, color: colors.mutedForeground }} numberOfLines={1}>
                {hint}
              </Text>
            </View>
            <ChevronRight size={18} color={colors.mutedForeground} />
          </Pressable>
        ))}
      </View>
    </Card>
  );
}
