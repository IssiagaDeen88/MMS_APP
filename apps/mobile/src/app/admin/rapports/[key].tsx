import { REPORTS, isReportKey, type ReportData, type ReportKey } from "@micka/shared";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { FileSpreadsheet, FileText } from "@/components/icons";
import { Chips, InfoRow, SectionTitle } from "@/components/lists";
import { Text } from "@/components/text";
import { Button, Card, ErrorBanner, Screen, styles } from "@/components/ui";
import { periodPresets } from "@/features/admin/finance-api";
import { REPORT_FILTERS, formatReportValue, reportQuery, useReport } from "@/features/admin/reports-api";
import { shareReportFile } from "@/features/admin/share-file";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { colors, space } from "@/lib/theme";

/**
 * Un rapport : période et choix (comme le Web), chiffres clés, total, aperçu des lignes, et partage du
 * même rapport en PDF ou en Excel (droit « Exporter les rapports ») par WhatsApp, e-mail…
 */

/** Lignes affichées sur le téléphone ; le PDF et l'Excel contiennent tout. */
const PREVIEW_STEP = 30;

function Rows({ report }: { report: ReportData }) {
  const [shown, setShown] = useState(PREVIEW_STEP);
  const [first, ...rest] = report.columns;
  if (!first) return null;
  if (report.rows.length === 0) return <Text style={styles.muted}>{report.emptyMessage}</Text>;
  return (
    <View style={{ gap: space(2) }}>
      {report.rows.slice(0, shown).map((row, i) => (
        <Card key={i} style={{ gap: 2, padding: space(3) }}>
          <Text style={{ fontSize: 15, fontWeight: "600", color: colors.foreground }}>{formatReportValue(first.type, row[first.key] ?? null) || "—"}</Text>
          {rest.map((c) => {
            const v = formatReportValue(c.type, row[c.key] ?? null);
            return v ? <InfoRow key={c.key} label={c.header} value={v} /> : null;
          })}
        </Card>
      ))}
      {report.rows.length > shown && (
        <Button label={`Afficher plus (${report.rows.length - shown} restantes)`} variant="outline" onPress={() => setShown((n) => n + PREVIEW_STEP)} />
      )}
    </View>
  );
}

export default function ReportScreen() {
  const params = useLocalSearchParams<{ key: string }>();
  if (!isReportKey(params.key)) return <Screen edges={["bottom"]}><ErrorBanner message="Rapport inconnu." /></Screen>;
  return <Report reportKey={params.key} />;
}

function Report({ reportKey }: { reportKey: ReportKey }) {
  const { hasPermission } = useAuth();
  const filters = REPORT_FILTERS[reportKey];
  // « Tout » = sans dates : le serveur prend alors les 30 derniers jours.
  const presets = periodPresets().map((p) => (p.key === "tout" ? { ...p, label: "30 derniers jours" } : p));
  const [periodKey, setPeriodKey] = useState("tout");
  const [selects, setSelects] = useState<Record<string, string>>({});
  const period = presets.find((p) => p.key === periodKey)!.period;
  const query = reportQuery(reportKey, { ...period, ...selects });
  const report = useReport(reportKey, query);
  const [sharing, setSharing] = useState<"pdf" | "xlsx" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const r = report.data;

  async function share(format: "pdf" | "xlsx") {
    setError(null);
    setSharing(format);
    try {
      await shareReportFile(`/reports/${reportKey}?${[query, `format=${format}`].filter(Boolean).join("&")}`, `${REPORTS[reportKey].file}.${format}`, format);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Le fichier n'a pas pu être préparé.");
    } finally {
      setSharing(null);
    }
  }

  return (
    <Screen edges={["bottom"]}>
      <Stack.Screen options={{ title: REPORTS[reportKey].title }} />
      <Text style={styles.muted}>{REPORTS[reportKey].description}</Text>

      {filters.period && <Chips value={periodKey} onChange={setPeriodKey} options={presets.map((p) => [p.key, p.label] as [string, string])} />}
      {(filters.selects ?? []).map((sel) => (
        <View key={sel.key} style={{ gap: space(1.5) }}>
          <Text style={styles.label}>{sel.label}</Text>
          <Chips value={selects[sel.key] ?? sel.fallback} onChange={(v) => setSelects((s) => ({ ...s, [sel.key]: v }))} options={Object.entries(sel.options) as [string, string][]} />
        </View>
      ))}

      {hasPermission("reports.export") && (
        <View style={{ flexDirection: "row", gap: space(2) }}>
          <View style={{ flex: 1 }}>
            <Button label="PDF" variant="outline" icon={FileText} loading={sharing === "pdf"} disabled={sharing !== null || !r} onPress={() => void share("pdf")} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="Excel" variant="outline" icon={FileSpreadsheet} loading={sharing === "xlsx"} disabled={sharing !== null || !r} onPress={() => void share("xlsx")} />
          </View>
        </View>
      )}
      <ErrorBanner message={error} />

      {report.isError ? (
        <ErrorBanner message={report.error instanceof ApiError ? report.error.message : "Impossible de charger le rapport."} />
      ) : !r ? (
        <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(8) }} />
      ) : (
        <View style={{ gap: space(3), opacity: report.isFetching ? 0.6 : 1 }}>
          {r.filters.length > 0 && <Text style={styles.hint}>{r.filters.map((f) => `${f.label} : ${f.value}`).join(" · ")}</Text>}
          {r.summary.length > 0 && (
            <Card style={{ gap: space(1) }}>
              {r.summary.map((s) => (
                <InfoRow key={s.label} label={s.label} value={formatReportValue(s.type, s.value)} strong />
              ))}
            </Card>
          )}
          {r.totals && (
            <Card style={{ gap: space(1), borderColor: colors.primary }}>
              <SectionTitle>Total</SectionTitle>
              {r.columns.slice(1).map((c) => {
                const v = formatReportValue(c.type, r.totals?.[c.key] ?? null);
                return v ? <InfoRow key={c.key} label={c.header} value={v} /> : null;
              })}
            </Card>
          )}
          <SectionTitle>{`Détail (${r.rows.length} ligne${r.rows.length > 1 ? "s" : ""})`}</SectionTitle>
          {r.truncated && <Text style={styles.hint}>Rapport limité : réduisez la période pour tout voir.</Text>}
          <Rows report={r} />
        </View>
      )}
    </Screen>
  );
}
