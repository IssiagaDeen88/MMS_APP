import { DASHBOARD_PERIOD_LABELS, formatGnf, type DashboardPeriod } from "@micka/shared";
import { useRouter } from "expo-router";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Bell,
  Clock,
  FileWarning,
  Package,
  PackageX,
  Receipt,
  ShoppingCart,
  TrendingUp,
  UserX,
  Users,
  Wallet,
  Wrench,
  ClipboardCheck,
  type LucideIcon,
} from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, ErrorBanner, styles } from "@/components/ui";
import { useAuth, useMe } from "@/features/auth/auth-context";
import { useDashboard, useMyActivity, type AlertKey, type Dashboard } from "@/features/dashboard/api";
import { MyActivity } from "@/features/dashboard/my-activity";
import { useUnreadCount } from "@/features/notifications/api";
import { ApiError } from "@/lib/api-client";
import { compactGnf } from "@/lib/format";
import { colors, radius, space } from "@/lib/theme";

/** Accueil : mon activité, tableau de bord selon les droits (mêmes chiffres que le Web), alertes, cloche des notifications. */

const PERIODS: DashboardPeriod[] = ["jour", "7j", "30j", "mois"];

const ALERTS: Record<AlertKey, { icon: LucideIcon; text: (n: number) => string; critical: boolean }> = {
  stock_out: { icon: PackageX, text: (n) => `${n} produit${n > 1 ? "s" : ""} en rupture de stock`, critical: true },
  invoices_overdue: { icon: FileWarning, text: (n) => `${n} facture${n > 1 ? "s" : ""} fournisseur échue${n > 1 ? "s" : ""}`, critical: true },
  cash_to_validate: { icon: ClipboardCheck, text: (n) => `${n} clôture${n > 1 ? "s" : ""} de caisse à valider`, critical: false },
  expenses_pending: { icon: Receipt, text: (n) => `${n} dépense${n > 1 ? "s" : ""} à valider`, critical: false },
  services_late: { icon: Clock, text: (n) => `${n} prestation${n > 1 ? "s" : ""} en retard`, critical: false },
  credit_exceeded: { icon: UserX, text: (n) => `${n} client${n > 1 ? "s" : ""} au-delà du plafond de crédit`, critical: false },
  stock_low: { icon: Package, text: (n) => `${n} produit${n > 1 ? "s" : ""} en stock faible`, critical: false },
};

function Header() {
  const me = useMe();
  const router = useRouter();
  const unread = useUnreadCount().data?.unread ?? 0;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space(3) }}>
      <View style={{ flex: 1, gap: space(0.5) }}>
        <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          Bonjour {me.user.fullName.split(" ")[0]}
        </Text>
        <Text style={styles.muted} numberOfLines={1}>
          {me.company.name}
          {me.branch ? ` · ${me.branch.name}` : ""}
        </Text>
      </View>
      <Pressable
        onPress={() => router.push("/notifications")}
        accessibilityRole="button"
        accessibilityLabel={unread ? `Notifications, ${unread} non lue${unread > 1 ? "s" : ""}` : "Notifications"}
        style={({ pressed }) => ({ padding: space(2.5), borderRadius: 999, backgroundColor: pressed ? colors.muted : colors.card, borderWidth: 1, borderColor: colors.border })}
      >
        <Bell size={22} color={colors.foreground} />
        {unread > 0 && (
          <View style={{ position: "absolute", top: -4, right: -4, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: colors.destructive, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}>
            <Text style={{ color: "#fff", fontSize: 11, fontWeight: "700" }}>{unread > 99 ? "99+" : unread}</Text>
          </View>
        )}
      </Pressable>
    </View>
  );
}

function Kpi({ icon: Icon, label, value, hint, danger }: { icon: LucideIcon; label: string; value: string; hint?: string; danger?: boolean }) {
  return (
    <Card style={{ flexBasis: "47%", flexGrow: 1, gap: space(1.5), padding: space(3) }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space(1.5) }}>
        <Icon size={16} color={colors.primary} />
        <Text style={[styles.muted, { fontSize: 13, flex: 1 }]} numberOfLines={1}>
          {label}
        </Text>
      </View>
      <Text style={{ fontSize: 18, fontWeight: "700", color: danger ? colors.destructive : colors.foreground }} adjustsFontSizeToFit numberOfLines={1}>
        {value}
      </Text>
      {hint ? (
        <Text style={[styles.hint, { fontSize: 12 }]} numberOfLines={2}>
          {hint}
        </Text>
      ) : null}
    </Card>
  );
}

/** Évolution des 7 derniers jours : barres simples (recettes en vert, dépenses en rouge). */
function Evolution({ chart }: { chart: Dashboard["chart"] }) {
  const max = Math.max(1, ...chart.points.map((p) => Math.max(chart.revenue ? p.revenue : 0, chart.expenses ? p.expenses : 0)));
  const day = (iso: string) => ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"][new Date(`${iso.slice(0, 10)}T12:00:00Z`).getUTCDay()];
  return (
    <Card style={{ gap: space(3) }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={{ fontSize: 16, fontWeight: "600", color: colors.foreground }}>7 derniers jours</Text>
        <Text style={styles.hint}>max {compactGnf(max)}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "flex-end", height: 120, gap: space(1.5) }}>
        {chart.points.map((p) => (
          <View key={p.date} style={{ flex: 1, alignItems: "center", gap: space(1) }}>
            <View style={{ flexDirection: "row", alignItems: "flex-end", height: 100, gap: 2 }}>
              {chart.revenue && <View style={{ width: 10, height: Math.max(2, (p.revenue / max) * 100), backgroundColor: colors.primary, borderRadius: 3 }} />}
              {chart.expenses && <View style={{ width: 10, height: Math.max(2, (p.expenses / max) * 100), backgroundColor: colors.destructive, borderRadius: 3, opacity: 0.8 }} />}
            </View>
            <Text style={{ fontSize: 11, color: colors.mutedForeground }}>{day(p.date)}</Text>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: space(4), rowGap: space(1) }}>
        {chart.revenue && <Legend color={colors.primary} label="Chiffre d'affaires" />}
        {chart.expenses && <Legend color={colors.destructive} label="Dépenses" />}
      </View>
    </Card>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space(1.5) }}>
      <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: color }} />
      <Text style={styles.hint}>{label}</Text>
    </View>
  );
}

function Line({ label, value, hint, danger }: { label: string; value: string; hint?: string; danger?: boolean }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space(3), paddingVertical: space(2) }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, color: colors.foreground }}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <Text style={{ fontSize: 15, fontWeight: "600", maxWidth: "55%", textAlign: "right", color: danger ? colors.destructive : colors.foreground }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </Text>
    </View>
  );
}

function DashboardBody({ d, onPeriod }: { d: Dashboard; onPeriod: string }) {
  const nothing = !d.revenue && !d.cash && !d.stock && !d.customers && !d.services && !d.balances && !d.receivables && !d.payables && d.alerts.length === 0;
  if (nothing) return <Card><Text style={styles.muted}>Aucun indicateur n'est disponible avec vos permissions actuelles.</Text></Card>;
  return (
    <>
      {d.alerts.length > 0 && (
        <Card style={{ gap: space(2), padding: space(3) }}>
          <Text style={{ fontSize: 16, fontWeight: "600", color: colors.foreground }}>À traiter</Text>
          {d.alerts.map((a) => {
            const def = ALERTS[a.key];
            if (!def) return null;
            const Icon = def.icon;
            return (
              <View key={a.key} style={{ flexDirection: "row", alignItems: "center", gap: space(2.5), padding: space(2.5), borderRadius: radius.sm, backgroundColor: def.critical ? colors.destructiveSoft : "#fff7e6" }}>
                <Icon size={18} color={def.critical ? colors.destructive : "#b45309"} />
                <Text style={{ flex: 1, fontSize: 14, color: colors.foreground }}>
                  {def.text(a.count)}
                  {a.amount ? ` (${formatGnf(a.amount)})` : ""}
                </Text>
              </View>
            );
          })}
        </Card>
      )}

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space(3) }}>
        {d.revenue && <Kpi icon={TrendingUp} label="Chiffre d'affaires" value={formatGnf(d.revenue.total)} hint={d.revenue.ownOnly ? "Vos opérations" : undefined} />}
        {d.revenue?.salesCount !== undefined && <Kpi icon={ShoppingCart} label="Ventes" value={String(d.revenue.salesCount)} hint={d.revenue.returns ? `Retours : ${formatGnf(d.revenue.returns)}` : undefined} />}
        {d.cash && <Kpi icon={ArrowDownCircle} label="Recettes" value={formatGnf(d.cash.received)} hint={`Encaissé ${onPeriod}`} />}
        {d.cash && <Kpi icon={ArrowUpCircle} label="Dépenses" value={formatGnf(d.cash.expenses)} hint={`Payé ${onPeriod}`} />}
        {d.profit && <Kpi icon={Wallet} label="Bénéfice estimé" value={formatGnf(d.profit.estimate)} danger={d.profit.estimate < 0} />}
        {d.stock && <Kpi icon={Package} label="Valeur du stock" value={formatGnf(d.stock.value)} hint={`${d.stock.products} produit${d.stock.products > 1 ? "s" : ""}`} />}
        {d.customers && <Kpi icon={Users} label="Clients" value={String(d.customers.total)} hint={d.customers.new ? `${d.customers.new} nouveau${d.customers.new > 1 ? "x" : ""}` : undefined} />}
        {d.services && (
          <Kpi
            icon={Wrench}
            label="Prestations en cours"
            value={String(d.services.pending + d.services.inProgress + d.services.done)}
            hint={d.services.late ? `${d.services.late} en retard` : `${d.services.done} à livrer`}
            danger={d.services.late > 0}
          />
        )}
      </View>

      {(d.chart.revenue || d.chart.expenses) && d.chart.points.length > 0 && <Evolution chart={d.chart} />}

      {d.balances && (
        <Card style={{ paddingVertical: space(2) }}>
          <Text style={{ fontSize: 16, fontWeight: "600", color: colors.foreground, paddingTop: space(2) }}>Soldes par mode de paiement</Text>
          {d.balances.methods.map((m) => (
            <Line key={m.id} label={m.name} value={formatGnf(m.balance)} hint={m.received ? `Reçu ${onPeriod} : ${formatGnf(m.received)}` : undefined} danger={m.balance < 0} />
          ))}
          <View style={{ borderTopWidth: 1, borderTopColor: colors.border }}>
            <Line label="Total" value={formatGnf(d.balances.total)} />
          </View>
        </Card>
      )}

      {(d.receivables || d.payables) && (
        <Card style={{ paddingVertical: space(2) }}>
          <Text style={{ fontSize: 16, fontWeight: "600", color: colors.foreground, paddingTop: space(2) }}>Créances et dettes</Text>
          {d.receivables && (
            <Line label="Dû par les clients" value={formatGnf(d.receivables.total)} hint={d.receivables.customers ? `${d.receivables.customers} client${d.receivables.customers > 1 ? "s" : ""}` : "Aucune créance"} />
          )}
          {d.payables && (
            <Line
              label="Dû aux fournisseurs"
              value={formatGnf(d.payables.total)}
              hint={d.payables.overdueCount ? `dont ${formatGnf(d.payables.overdueAmount ?? 0)} échus` : d.payables.suppliers ? `${d.payables.suppliers} fournisseur${d.payables.suppliers > 1 ? "s" : ""}` : "Aucune dette"}
              danger={!!d.payables.overdueCount}
            />
          )}
        </Card>
      )}
    </>
  );
}

export default function HomeScreen() {
  const { hasPermission } = useAuth();
  const canSee = hasPermission("dashboard.view");
  const [periode, setPeriode] = useState<DashboardPeriod>("jour");
  const dashboard = useDashboard(periode, canSee);
  const unread = useUnreadCount();
  const mine = useMyActivity(false);
  const onPeriod = periode === "jour" ? "aujourd'hui" : `sur ${DASHBOARD_PERIOD_LABELS[periode].toLowerCase()}`;
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    setRefreshing(true);
    await Promise.all([canSee ? dashboard.refetch() : null, unread.refetch(), mine.isFetched ? mine.refetch() : null]);
    setRefreshing(false);
  }

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} colors={[colors.primary]} />}>
        <Header />
        <MyActivity />
        {!canSee ? (
          <Card>
            <Text style={styles.muted}>Bienvenue. Utilisez les onglets ci-dessous pour travailler. Le tableau de bord demande la permission « Consulter le tableau de bord ».</Text>
          </Card>
        ) : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
              {PERIODS.map((p) => {
                const active = p === periode;
                return (
                  <Pressable
                    key={p}
                    onPress={() => setPeriode(p)}
                    style={{ paddingHorizontal: space(3.5), paddingVertical: space(2), borderRadius: 999, backgroundColor: active ? colors.primary : colors.card, borderWidth: 1, borderColor: active ? colors.primary : colors.border }}
                  >
                    <Text style={{ fontSize: 14, fontWeight: "600", color: active ? colors.primaryForeground : colors.foreground }}>{DASHBOARD_PERIOD_LABELS[p]}</Text>
                  </Pressable>
                );
              })}
              {dashboard.isFetching && !refreshing && <ActivityIndicator color={colors.primary} style={{ marginLeft: space(1) }} />}
            </ScrollView>
            {dashboard.isError ? (
              <ErrorBanner message={dashboard.error instanceof ApiError ? dashboard.error.message : "Impossible de charger le tableau de bord."} />
            ) : !dashboard.data ? (
              <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />
            ) : (
              <DashboardBody d={dashboard.data} onPeriod={onPeriod} />
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
