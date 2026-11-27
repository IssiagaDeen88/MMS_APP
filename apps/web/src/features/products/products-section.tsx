import type { PermissionCode } from "@micka/shared";
import { AlertTriangle, ClipboardList, FolderTree, History, Package, Ruler } from "lucide-react";
import { Navigate, NavLink, Outlet, useLocation } from "react-router";
import { useAuth } from "@/features/auth/auth-context";
import { cn } from "@/lib/utils";

const TABS: { to: string; label: string; icon: typeof Package; permission: PermissionCode; end?: boolean }[] = [
  { to: "/produits", label: "Produits", icon: Package, permission: "products.view", end: true },
  { to: "/produits/stock", label: "Alertes & valeur", icon: AlertTriangle, permission: "stock.view" },
  { to: "/produits/mouvements", label: "Mouvements", icon: History, permission: "stock.view" },
  { to: "/produits/inventaires", label: "Inventaires", icon: ClipboardList, permission: "stock.view" },
  { to: "/produits/categories", label: "Catégories", icon: FolderTree, permission: "products.view" },
  { to: "/produits/unites", label: "Unités", icon: Ruler, permission: "products.view" },
];

/** Rubrique « Produits & stocks » : onglets selon les droits de l'utilisateur. */
export function ProductsSection() {
  const { hasPermission } = useAuth();
  const location = useLocation();
  const tabs = TABS.filter((t) => hasPermission(t.permission));
  // Sans droit sur le catalogue (ex. magasinier « stock » seul) : ouverture sur le stock.
  if (location.pathname === "/produits" && !hasPermission("products.view") && tabs[0]) return <Navigate to={tabs[0].to} replace />;

  const tabClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors [&_svg]:size-4",
      isActive ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
    );

  return (
    <div>
      <h1 className="text-2xl font-bold">Produits & stocks</h1>
      <p className="mt-1 text-sm text-muted-foreground">Catalogue des articles, prix, stock, mouvements et inventaires.</p>
      <nav className="mt-6 flex gap-1 overflow-x-auto border-b" aria-label="Sections">
        {tabs.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} className={tabClass}>
            <t.icon />
            {t.label}
          </NavLink>
        ))}
      </nav>
      <div className="pt-6">
        <Outlet />
      </div>
    </div>
  );
}
