import { FolderTree, Package, Ruler } from "lucide-react";
import { NavLink, Outlet } from "react-router";
import { cn } from "@/lib/utils";

/** Rubrique « Produits & stocks » : onglets Produits / Catégories / Unités. */
export function ProductsSection() {
  const tabClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors [&_svg]:size-4",
      isActive ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
    );

  return (
    <div>
      <h1 className="text-2xl font-bold">Produits & stocks</h1>
      <p className="mt-1 text-sm text-muted-foreground">Catalogue des articles, prix, stock et alertes.</p>
      <nav className="mt-6 flex gap-1 overflow-x-auto border-b" aria-label="Sections">
        <NavLink to="/produits" end className={tabClass}>
          <Package />
          Produits
        </NavLink>
        <NavLink to="/produits/categories" className={tabClass}>
          <FolderTree />
          Catégories
        </NavLink>
        <NavLink to="/produits/unites" className={tabClass}>
          <Ruler />
          Unités
        </NavLink>
      </nav>
      <div className="pt-6">
        <Outlet />
      </div>
    </div>
  );
}
