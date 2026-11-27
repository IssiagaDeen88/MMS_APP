import { ClipboardList, FileText, PackageCheck, PackageOpen, Wallet } from "lucide-react";
import { NavLink, Outlet } from "react-router";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/achats", label: "Commandes", icon: ClipboardList, end: true },
  { to: "/achats/receptions", label: "Réceptions", icon: PackageCheck },
  { to: "/achats/factures", label: "Factures", icon: FileText },
  { to: "/achats/reglements", label: "Règlements", icon: Wallet },
  { to: "/achats/retours", label: "Retours", icon: PackageOpen },
];

/** Rubrique « Achats » (section 4.4) : commande → réception → facture → règlement. */
export function PurchasesSection() {
  const tabClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors [&_svg]:size-4",
      isActive ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
    );
  return (
    <div>
      <h1 className="text-2xl font-bold">Achats</h1>
      <nav className="mt-4 flex gap-1 overflow-x-auto border-b" aria-label="Sections">
        {TABS.map((t) => (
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
