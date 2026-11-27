import type { PermissionCode } from "@micka/shared";
import { FileText, History, Landmark, ShoppingCart, ShoppingBasket } from "lucide-react";
import { Navigate, NavLink, Outlet, useLocation } from "react-router";
import { useAuth } from "@/features/auth/auth-context";
import { cn } from "@/lib/utils";

const TABS: { to: string; label: string; icon: typeof ShoppingCart; permission: PermissionCode; end?: boolean }[] = [
  { to: "/ventes", label: "Caisse", icon: ShoppingCart, permission: "sales.create", end: true },
  { to: "/ventes/historique", label: "Historique", icon: History, permission: "sales.view" },
  { to: "/ventes/devis", label: "Devis", icon: FileText, permission: "sales.view" },
  { to: "/ventes/sessions", label: "Sessions de caisse", icon: Landmark, permission: "cash.view" },
  { to: "/ventes/abandons", label: "Paniers abandonnés", icon: ShoppingBasket, permission: "sales.view" },
];

/** Rubrique « Ventes » : caisse, historique, sessions (onglets selon les droits). */
export function SalesSection() {
  const { hasPermission } = useAuth();
  const location = useLocation();
  const tabs = TABS.filter((t) => hasPermission(t.permission));
  if (location.pathname === "/ventes" && !hasPermission("sales.create") && tabs[0]) return <Navigate to={tabs[0].to} replace />;

  const tabClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors [&_svg]:size-4",
      isActive ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
    );

  return (
    <div>
      <h1 className="text-2xl font-bold">Ventes</h1>
      <nav className="mt-4 flex gap-1 overflow-x-auto border-b" aria-label="Sections">
        {tabs.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} className={tabClass}>
            <t.icon />
            {t.label}
          </NavLink>
        ))}
      </nav>
      <div className="pt-5">
        <Outlet />
      </div>
    </div>
  );
}
