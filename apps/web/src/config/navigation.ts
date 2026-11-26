import type { ModuleKey } from "@micka/shared";
import {
  BarChart3,
  Building2,
  Cog,
  LayoutDashboard,
  Package,
  ScrollText,
  ShieldCheck,
  ShoppingBasket,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  /** Rubrique visible si l'utilisateur a accès à au moins un de ces modules. */
  modules: ModuleKey[];
}

/** Rubriques du menu latéral (ordre des maquettes du cahier des charges). */
export const NAV_ITEMS: NavItem[] = [
  { label: "Tableau de bord", path: "/tableau-de-bord", icon: LayoutDashboard, modules: ["dashboard"] },
  { label: "Ventes", path: "/ventes", icon: ShoppingCart, modules: ["sales"] },
  { label: "Achats", path: "/achats", icon: ShoppingBasket, modules: ["purchases"] },
  { label: "Produits & stocks", path: "/produits", icon: Package, modules: ["products", "stock"] },
  { label: "Services", path: "/services", icon: Wrench, modules: ["services"] },
  { label: "Clients", path: "/clients", icon: Users, modules: ["customers"] },
  { label: "Fournisseurs", path: "/fournisseurs", icon: Truck, modules: ["suppliers"] },
  { label: "Finances", path: "/finances", icon: Wallet, modules: ["cash", "finance"] },
  { label: "Rapports", path: "/rapports", icon: BarChart3, modules: ["reports"] },
  { label: "Utilisateurs & permissions", path: "/utilisateurs", icon: ShieldCheck, modules: ["users", "roles"] },
  { label: "Paramètres", path: "/parametres", icon: Cog, modules: ["settings"] },
  { label: "Journal d'audit", path: "/journal", icon: ScrollText, modules: ["audit"] },
];

export const COMPANY_ICON = Building2;

export function visibleNavItems(hasModule: (module: ModuleKey) => boolean): NavItem[] {
  return NAV_ITEMS.filter((item) => item.modules.some(hasModule));
}
