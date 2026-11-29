import { DASHBOARD_CHART_LABELS, DASHBOARD_PERIOD_LABELS, formatGnf, type DashboardChart, type DashboardPeriod } from "@micka/shared";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  ChevronRight,
  ClipboardCheck,
  Clock,
  FileWarning,
  Landmark,
  Loader2,
  Package,
  PackageX,
  Receipt,
  ShoppingCart,
  Smartphone,
  TrendingUp,
  UserX,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LoadError } from "@/features/purchases/purchase-bits";
import { useMe } from "@/features/auth/auth-context";
import { cn } from "@/lib/utils";
import { useDashboard, type AlertKey, type Dashboard } from "./api";
import { EvolutionChart } from "./evolution-chart";

/** Tableau de bord (section 4.1) : indicateurs affichés selon les permissions de l'utilisateur. */

const ALERTS: Record<AlertKey, { icon: LucideIcon; text: (n: number) => string; to: string; tone: "critical" | "warning" }> = {
  stock_out: { icon: PackageX, text: (n) => `${n} produit${n > 1 ? "s" : ""} en rupture de stock`, to: "/produits?alerte=out", tone: "critical" },
  cash_to_validate: { icon: ClipboardCheck, text: (n) => `${n} clôture${n > 1 ? "s" : ""} de caisse avec écart à valider`, to: "/ventes/sessions?etat=CLOSED", tone: "warning" },
  expenses_pending: { icon: Receipt, text: (n) => `${n} dépense${n > 1 ? "s" : ""} à valider`, to: "/finances/depenses?etat=PENDING_APPROVAL", tone: "warning" },
  invoices_overdue: { icon: FileWarning, text: (n) => `${n} facture${n > 1 ? "s" : ""} fournisseur échue${n > 1 ? "s" : ""}`, to: "/achats/factures?etat=echues", tone: "critical" },
  services_late: { icon: Clock, text: (n) => `${n} prestation${n > 1 ? "s" : ""} en retard`, to: "/services?vue=late", tone: "warning" },
  credit_exceeded: { icon: UserX, text: (n) => `${n} client${n > 1 ? "s" : ""} au-delà de leur plafond de crédit`, to: "/clients?solde=over_limit", tone: "warning" },
  stock_low: { icon: Package, text: (n) => `${n} produit${n > 1 ? "s" : ""} en stock faible`, to: "/produits?alerte=low", tone: "warning" },
};

const PERIODS = Object.keys(DASHBOARD_PERIOD_LABELS) as DashboardPeriod[];
const CHARTS = Object.keys(DASHBOARD_CHART_LABELS) as DashboardChart[];

export function DashboardPage() {
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const periode = (PERIODS.includes(params.get("periode") as DashboardPeriod) ? params.get("periode") : "jour") as DashboardPeriod;
  const graphique = (CHARTS.includes(params.get("graphique") as DashboardChart) ? params.get("graphique") : "7j") as DashboardChart;
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: true });
  };
  const dashboard = useDashboard(periode, graphique);
  const d = dashboard.data;
  const onPeriod = periode === "jour" ? "aujourd'hui" : `sur ${DASHBOARD_PERIOD_LABELS[periode].toLowerCase()}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Tableau de bord</h1>
          <p className="text-sm text-muted-foreground">Bonjour {me.user.fullName.split(" ")[0]}, voici l'activité de l'entreprise.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Période">
          {dashboard.isFetching && <Loader2 className="mr-1 size-4 animate-spin text-muted-foreground" aria-label="Mise à jour…" />}
          {PERIODS.map((p) => (
            <Button key={p} size="sm" variant={p === periode ? "default" : "outline"} onClick={() => set("periode", p)}>
              {DASHBOARD_PERIOD_LABELS[p]}
            </Button>
          ))}
        </div>
      </div>

      {dashboard.isError ? (
        <LoadError error={dashboard.error} fallback="Impossible de charger le tableau de bord." />
      ) : !d ? (
        <DashboardSkeleton />
      ) : (
        <>
          {d.alerts.length > 0 && <Alerts alerts={d.alerts} />}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {d.revenue && (
              <Kpi
                icon={TrendingUp}
                label="Chiffre d'affaires"
                value={formatGnf(d.revenue.total)}
                hint={[
                  d.revenue.sales !== undefined && `${d.revenue.salesCount} vente${d.revenue.salesCount === 1 ? "" : "s"} : ${formatGnf(d.revenue.sales)}`,
                  d.revenue.services !== undefined && d.revenue.servicesCount ? `${d.revenue.servicesCount} prestation${d.revenue.servicesCount > 1 ? "s" : ""} : ${formatGnf(d.revenue.services)}` : null,
                  d.revenue.ownOnly && "vos opérations",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
            )}
            {d.cash && <Kpi icon={ArrowDownCircle} label="Recettes" value={formatGnf(d.cash.received)} hint={`Argent encaissé ${onPeriod}`} to="/finances/journal?sens=in" />}
            {d.cash && <Kpi icon={ArrowUpCircle} label="Dépenses" value={formatGnf(d.cash.expenses)} hint={`Payées ${onPeriod}`} to="/finances/depenses" />}
            {d.profit && (
              <Kpi
                icon={Wallet}
                label="Bénéfice estimé"
                value={formatGnf(d.profit.estimate)}
                danger={d.profit.estimate < 0}
                hint={`Marge ${formatGnf(d.profit.salesMargin)} + prestations ${formatGnf(d.profit.services)} − dépenses ${formatGnf(d.profit.expenses)}`}
              />
            )}
            {d.stock && <Kpi icon={Package} label="Valeur du stock" value={formatGnf(d.stock.value)} hint={`${d.stock.products} produit${d.stock.products > 1 ? "s" : ""} en stock, au coût d'achat`} to="/produits/stock" />}
            {d.customers && <Kpi icon={Users} label="Clients" value={String(d.customers.total)} hint={d.customers.new ? `${d.customers.new} nouveau${d.customers.new > 1 ? "x" : ""} ${onPeriod}` : `Aucun nouveau ${onPeriod}`} to="/clients" />}
            {d.revenue?.salesCount !== undefined && <Kpi icon={ShoppingCart} label="Nombre de ventes" value={String(d.revenue.salesCount)} hint={d.revenue.returns ? `Retours : ${formatGnf(d.revenue.returns)}` : `Sans retour ${onPeriod}`} to="/ventes/historique" />}
            {d.services && (
              <Kpi
                icon={Wrench}
                label="Prestations en cours"
                value={String(d.services.pending + d.services.inProgress + d.services.done)}
                hint={`${d.services.pending} en attente · ${d.services.inProgress} en cours · ${d.services.done} à livrer${d.services.late ? ` · ${d.services.late} en retard` : ""}`}
                to="/services?vue=open"
              />
            )}
          </div>

          {d.chart.revenue || d.chart.expenses ? (
            <Card className="p-5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold">Évolution</h2>
                <div className="flex gap-1" role="group" aria-label="Plage du graphique">
                  {CHARTS.map((c) => (
                    <Button key={c} size="sm" variant={c === graphique ? "secondary" : "ghost"} onClick={() => set("graphique", c)}>
                      {DASHBOARD_CHART_LABELS[c]}
                    </Button>
                  ))}
                </div>
              </div>
              <EvolutionChart chart={d.chart} />
            </Card>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            {d.balances && <Balances balances={d.balances} onPeriod={onPeriod} />}
            {(d.receivables || d.payables) && (
              <Card className="p-5">
                <h2 className="mb-3 font-semibold">Créances et dettes</h2>
                <div className="space-y-3">
                  {d.receivables && (
                    <Row
                      to="/clients?solde=due"
                      label="Dû par les clients"
                      value={formatGnf(d.receivables.total)}
                      hint={d.receivables.customers ? `${d.receivables.customers} client${d.receivables.customers > 1 ? "s" : ""}` : "Aucune créance"}
                    />
                  )}
                  {d.payables && (
                    <Row
                      to="/fournisseurs?solde=due"
                      label="Dû aux fournisseurs"
                      value={formatGnf(d.payables.total)}
                      hint={[
                        d.payables.suppliers ? `${d.payables.suppliers} fournisseur${d.payables.suppliers > 1 ? "s" : ""}` : "Aucune dette",
                        d.payables.overdueCount ? `dont ${formatGnf(d.payables.overdueAmount ?? 0)} échus` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      danger={!!d.payables.overdueCount}
                    />
                  )}
                </div>
              </Card>
            )}
          </div>

          {!d.revenue && !d.cash && !d.stock && !d.customers && !d.services && !d.balances && !d.receivables && !d.payables && d.alerts.length === 0 && (
            <Card className="py-12 text-center text-sm text-muted-foreground">Aucun indicateur n'est disponible avec vos permissions actuelles.</Card>
          )}
        </>
      )}
    </div>
  );
}

function Alerts({ alerts }: { alerts: Dashboard["alerts"] }) {
  return (
    <Card className="p-4">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <AlertTriangle className="size-4 text-amber-600" />
        À traiter
      </h2>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {alerts.map((a) => {
          const def = ALERTS[a.key];
          if (!def) return null;
          return (
            <li key={a.key}>
              <Link
                to={def.to}
                className={cn(
                  "flex items-center gap-3 rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-muted/50",
                  def.tone === "critical" ? "border-destructive/30 bg-destructive/5" : "border-warning/40 bg-warning/5",
                )}
              >
                <def.icon className={cn("size-4 shrink-0", def.tone === "critical" ? "text-destructive" : "text-amber-600")} />
                <span className="min-w-0 flex-1">
                  {def.text(a.count)}
                  {a.amount !== undefined && <span className="block text-xs text-muted-foreground">{formatGnf(a.amount)}</span>}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Kpi({ icon: Icon, label, value, hint, to, danger }: { icon: LucideIcon; label: string; value: string; hint?: ReactNode; to?: string; danger?: boolean }) {
  const body = (
    <Card className={cn("h-full p-4", to && "transition-colors hover:bg-muted/40")}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{label}</p>
        <Icon className="size-4 text-muted-foreground" />
      </div>
      <p className={cn("mt-1 text-2xl font-bold tracking-tight", danger && "text-destructive")}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
  return to ? (
    <Link to={to} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}

function Balances({ balances, onPeriod }: { balances: NonNullable<Dashboard["balances"]>; onPeriod: string }) {
  const icon = (kind: string) => (kind === "CASH" ? Banknote : kind === "MOBILE_MONEY" ? Smartphone : Landmark);
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="font-semibold">Soldes par mode de paiement</h2>
        <Link to="/finances" className="text-sm text-primary hover:underline">
          Trésorerie
        </Link>
      </div>
      <ul className="divide-y">
        {balances.methods.map((m) => {
          const Icon = icon(m.kind);
          return (
            <li key={m.id} className="flex items-center justify-between gap-3 py-2">
              <span className="flex items-center gap-2">
                <Icon className="size-4 text-muted-foreground" />
                <span>
                  {m.name}
                  <span className="block text-xs text-muted-foreground">
                    Reçu {onPeriod} : {formatGnf(m.received)}
                  </span>
                </span>
              </span>
              <span className={cn("font-semibold whitespace-nowrap", m.balance < 0 && "text-destructive")}>{formatGnf(m.balance)}</span>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex justify-between border-t pt-2 font-bold">
        <span>Total</span>
        <span>{formatGnf(balances.total)}</span>
      </div>
    </Card>
  );
}

function Row({ to, label, value, hint, danger }: { to: string; label: string; value: string; hint: string; danger?: boolean }) {
  return (
    <Link to={to} className="flex items-center justify-between gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/40">
      <span>
        <span className="block text-sm text-muted-foreground">{label}</span>
        <span className={cn("block text-xs", danger ? "text-destructive" : "text-muted-foreground")}>{hint}</span>
      </span>
      <span className="text-lg font-bold whitespace-nowrap">{value}</span>
    </Link>
  );
}

/** Pendant le premier chargement : la mise en page apparaît tout de suite. */
function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Chargement du tableau de bord">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Card key={i} className="h-24 animate-pulse bg-muted/40" />
        ))}
      </div>
      <Card className="h-72 animate-pulse bg-muted/40" />
    </div>
  );
}
