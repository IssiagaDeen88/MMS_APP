import { formatGnf } from "@micka/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { CircleCheck, ReceiptText, ShoppingCart, Wrench } from "lucide-react-native";
import { View } from "react-native";
import { Text } from "@/components/text";
import { InfoRow, ListRow, SectionTitle } from "@/components/lists";
import { Button, Card, Screen, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { colors, space } from "@/lib/theme";

/**
 * Vente validée : n° de facture, monnaie à rendre, reste dû. Les informations viennent de la réponse
 * de l'encaissement (un vendeur sans le droit « Consulter les ventes » voit aussi cette confirmation).
 */
export default function SaleDoneScreen() {
  const router = useRouter();
  const { hasPermission } = useAuth();
  const p = useLocalSearchParams<{ id: string; number: string; total: string; due: string; change: string; customer: string; services?: string }>();
  const total = Number(p.total) || 0;
  const due = Number(p.due) || 0;
  const change = Number(p.change) || 0;
  const services = (p.services ?? "")
    .split(",")
    .filter(Boolean)
    .map((s) => {
      const [id, number] = s.split(":");
      return { id: id!, number: number ?? "" };
    });

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: "Vente validée", headerBackVisible: false, gestureEnabled: false }} />
      <View style={{ alignItems: "center", gap: space(2), paddingVertical: space(4) }}>
        <View style={styles.iconBubble}>
          <CircleCheck size={36} color={colors.primary} />
        </View>
        <Text style={[styles.title, { textAlign: "center" }]}>Vente enregistrée</Text>
        <Text style={[styles.muted, { textAlign: "center" }]}>
          Facture {p.number}
          {p.customer ? ` · ${p.customer}` : " · Client comptoir"}
        </Text>
      </View>

      {change > 0 && (
        <View style={{ backgroundColor: colors.primary, borderRadius: 12, padding: space(4), gap: space(1) }}>
          <Text style={{ color: colors.primaryForeground, opacity: 0.85 }}>Monnaie à rendre</Text>
          <Text style={{ color: colors.primaryForeground, fontSize: 30, fontWeight: "700" }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
            {formatGnf(change)}
          </Text>
        </View>
      )}

      <Card>
        <InfoRow label="Total" value={formatGnf(total)} strong />
        <InfoRow label="Encaissé" value={formatGnf(total - due)} />
        {due > 0 && <InfoRow label="À crédit (reste dû)" value={formatGnf(due)} strong danger />}
      </Card>

      {services.length > 0 && (
        <Card style={{ gap: space(2) }}>
          <SectionTitle>Prestations à réaliser</SectionTitle>
          <Text style={styles.hint}>Déjà réglées par la facture : suivez-les jusqu'à la livraison.</Text>
          {services.map((s) => (
            <ListRow
              key={s.id}
              title={`Prestation ${s.number}`}
              leading={<Wrench size={18} color={colors.primary} />}
              onPress={hasPermission("services.view") ? () => router.push({ pathname: "/prestations/[id]", params: { id: s.id } }) : undefined}
            />
          ))}
        </Card>
      )}

      <Button label="Nouvelle vente" icon={ShoppingCart} onPress={() => (router.canGoBack() ? router.back() : router.replace("/ventes/caisse"))} />
      {hasPermission("sales.view") && (
        <Button label="Voir le détail de la vente" variant="outline" icon={ReceiptText} onPress={() => router.replace({ pathname: "/ventes/[id]", params: { id: p.id } })} />
      )}
    </Screen>
  );
}
