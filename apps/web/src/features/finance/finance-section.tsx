import { ArrowLeftRight, FolderTree, Landmark, Receipt, ScrollText } from "lucide-react";
import { Navigate, NavLink, Outlet } from "react-router";
import { useAuth } from "@/features/auth/auth-context";
import { cn } from "@/lib/utils";
import { useExpenses } from "./api";
import { TreasuryPage } from "./treasury-page";

/** Rubrique « Finances » (section 4.7) : trésorerie, journal, dépenses, transferts. */
export function FinanceSection() {
  const { hasPermission } = useAuth();
  const view = hasPermission("finance.view");
  const validator = hasPermission("finance.expense_validate");
  const expenseAccess = view || validator || hasPermission("finance.expense_create");
  // Compteur « à valider » sur l'onglet Dépenses (pour ceux qui valident).
  const pending = useExpenses({ status: "PENDING_APPROVAL", pageSize: 1 }, validator);
  const pendingCount = pending.data?.summary.pendingCount ?? 0;

  const tabs = [
    { to: "/finances", label: "Trésorerie", icon: Landmark, end: true, show: view },
    { to: "/finances/journal", label: "Journal", icon: ScrollText, end: false, show: view },
    { to: "/finances/depenses", label: "Dépenses", icon: Receipt, end: false, show: expenseAccess, badge: validator ? pendingCount : 0 },
    { to: "/finances/transferts", label: "Transferts", icon: ArrowLeftRight, end: false, show: view },
    { to: "/finances/categories", label: "Catégories de dépenses", icon: FolderTree, end: false, show: validator },
  ].filter((t) => t.show);
  const tabClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors [&_svg]:size-4",
      isActive ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
    );
  return (
    <div>
      <h1 className="text-2xl font-bold">Finances</h1>
      <nav className="mt-4 flex gap-1 overflow-x-auto border-b" aria-label="Sections">
        {tabs.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} className={tabClass}>
            <t.icon />
            {t.label}
            {!!t.badge && (
              <span className="rounded-full bg-warning px-1.5 py-0.5 text-xs leading-none font-semibold text-white" aria-label={`${t.badge} à valider`}>
                {t.badge}
              </span>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="pt-5">
        <Outlet />
      </div>
    </div>
  );
}

/** Onglet par défaut : la trésorerie, ou les dépenses pour qui ne consulte pas les soldes. */
export function FinanceIndex() {
  const { hasPermission } = useAuth();
  return hasPermission("finance.view") ? <TreasuryPage /> : <Navigate to="/finances/depenses" replace />;
}
