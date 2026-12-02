import { LayoutDashboard } from "lucide-react-native";
import { Text, View } from "react-native";
import { Card, Screen, Title, styles } from "@/components/ui";
import { useMe } from "@/features/auth/auth-context";
import { colors, space } from "@/lib/theme";

/** Accueil : le tableau de bord (chiffres du jour, alertes) arrive à l'étape 2. */
export default function HomeScreen() {
  const me = useMe();
  const firstName = me.user.fullName.split(" ")[0];
  return (
    <Screen>
      <Title subtitle={`${me.company.name}${me.branch ? ` · ${me.branch.name}` : ""}`}>Bonjour {firstName}</Title>
      <Card style={{ flexDirection: "row", gap: space(3), alignItems: "center" }}>
        <View style={{ backgroundColor: colors.secondary, borderRadius: 999, padding: space(3) }}>
          <LayoutDashboard size={22} color={colors.primary} />
        </View>
        <View style={{ flex: 1, gap: space(1) }}>
          <Text style={{ fontSize: 16, fontWeight: "600", color: colors.foreground }}>Tableau de bord</Text>
          <Text style={styles.muted}>Les chiffres du jour, les soldes et les alertes s'afficheront ici (prochaine étape).</Text>
        </View>
      </Card>
    </Screen>
  );
}
