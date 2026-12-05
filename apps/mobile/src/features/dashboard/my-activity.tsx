import { formatGnf, type PermissionCode } from "@micka/shared";
import { Receipt, TrendingUp, type LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { Chips } from "@/components/lists";
import { Text } from "@/components/text";
import { Card, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { colors, radius, space } from "@/lib/theme";
import { useMyActivity, type MyPeriod } from "./api";

/**
 * « Mon activité » : chiffre d'affaires réalisé par l'employé connecté (ses ventes, retours déduits,
 * et les prestations qu'il a livrées) et dépenses qu'il a enregistrées, aujourd'hui, ce mois, cette année.
 */

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

function Figure({ icon: Icon, label, value, hint, hintDanger }: { icon: LucideIcon; label: string; value: string; hint: string; hintDanger?: boolean }) {
  return (
    <View style={{ flexDirection: "row", gap: space(3), alignItems: "center" }}>
      <View style={{ padding: space(2.5), borderRadius: radius.sm, backgroundColor: colors.secondary }}>
        <Icon size={20} color={colors.primary} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.muted, { fontSize: 13 }]}>{label}</Text>
        <Text style={{ fontSize: 22, fontWeight: "700", color: colors.foreground }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
          {value}
        </Text>
        <Text style={[styles.hint, hintDanger && { color: "#92400e" }]}>{hint}</Text>
      </View>
    </View>
  );
}

export function MyActivity() {
  const { hasPermission } = useAuth();
  const showRevenue = (["sales.create", "sales.view", "services.create", "services.view"] as PermissionCode[]).some(hasPermission);
  const showExpenses = hasPermission("finance.expense_create");
  const [period, setPeriod] = useState<MyPeriod>("jour");
  const mine = useMyActivity(showRevenue || showExpenses);
  if (!showRevenue && !showExpenses) return null;
  const f = mine.data?.[period];

  return (
    <Card style={{ gap: space(3) }}>
      <Text style={{ fontSize: 16, fontWeight: "600", color: colors.foreground }}>Mon activité</Text>
      <Chips
        value={period}
        onChange={setPeriod}
        options={[
          ["jour", "Aujourd'hui"],
          ["mois", "Ce mois"],
          ["annee", "Cette année"],
        ]}
      />
      {mine.isError ? (
        <Text style={[styles.hint, { color: colors.destructive }]}>Impossible de charger vos chiffres. Tirez vers le bas pour réessayer.</Text>
      ) : !f ? (
        <ActivityIndicator color={colors.primary} />
      ) : (
        <>
          {showRevenue && (
            <Figure
              icon={TrendingUp}
              label="Mon chiffre d'affaires"
              value={formatGnf(f.revenue.total)}
              hint={
                [f.revenue.salesCount ? plural(f.revenue.salesCount, "vente") : null, f.revenue.servicesCount ? `${plural(f.revenue.servicesCount, "prestation")} livrée${f.revenue.servicesCount > 1 ? "s" : ""}` : null]
                  .filter(Boolean)
                  .join(" · ") || "Aucune vente sur la période"
              }
            />
          )}
          {showExpenses && (
            <Figure
              icon={Receipt}
              label="Mes dépenses"
              value={formatGnf(f.expenses.total)}
              hint={
                [f.expenses.count ? plural(f.expenses.count, "dépense") : "Aucune dépense validée", f.expenses.pendingCount ? `dont ${formatGnf(f.expenses.pending)} en attente de validation` : null]
                  .filter(Boolean)
                  .join(" · ")
              }
              hintDanger={f.expenses.pendingCount > 0}
            />
          )}
        </>
      )}
    </Card>
  );
}
