import { REPORT_GROUPS, REPORT_KEYS, REPORTS, type ReportGroup } from "@micka/shared";
import { useRouter } from "expo-router";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ListRow, SectionTitle } from "@/components/lists";
import { styles } from "@/components/ui";
import { space } from "@/lib/theme";

/** Rapports, rangés par famille (ventes, achats, stock, prestations, finances, tiers). */
export default function ReportsScreen() {
  const router = useRouter();
  const groups = Object.keys(REPORT_GROUPS) as ReportGroup[];
  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.content, { gap: space(4) }]}>
        {groups.map((g) => (
          <View key={g} style={{ gap: space(2) }}>
            <SectionTitle>{REPORT_GROUPS[g]}</SectionTitle>
            {REPORT_KEYS.filter((k) => REPORTS[k].group === g).map((k) => (
              <ListRow key={k} title={REPORTS[k].title} subtitle={REPORTS[k].description} onPress={() => router.push({ pathname: "/admin/rapports/[key]", params: { key: k } })} />
            ))}
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
