import { BookOpen, Wrench } from "lucide-react";
import { NavLink, Outlet } from "react-router";
import { useAuth } from "@/features/auth/auth-context";
import { cn } from "@/lib/utils";

/** Rubrique « Services » (section 4.5) : prestations et catalogue. */
export function ServicesSection() {
  const { hasPermission } = useAuth();
  const tabs = [
    { to: "/services", label: "Prestations", icon: Wrench, end: true, show: true },
    { to: "/services/catalogue", label: "Catalogue & tarifs", icon: BookOpen, end: false, show: hasPermission("services.view") },
  ].filter((t) => t.show);
  const tabClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors [&_svg]:size-4",
      isActive ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
    );
  return (
    <div>
      <h1 className="text-2xl font-bold">Services</h1>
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
