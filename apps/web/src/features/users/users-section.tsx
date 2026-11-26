import { ShieldCheck, Users } from "lucide-react";
import { Navigate, NavLink, Outlet, useLocation } from "react-router";
import { useAuth } from "@/features/auth/auth-context";
import { ForbiddenPage } from "@/pages/forbidden-page";
import { cn } from "@/lib/utils";

/** Rubrique « Utilisateurs & permissions » : onglets Utilisateurs / Rôles selon les droits. */
export function UsersSection() {
  const { hasPermission } = useAuth();
  const location = useLocation();
  const canUsers = hasPermission("users.view");
  const canRoles = hasPermission("roles.view");

  if (!canUsers && !canRoles) return <ForbiddenPage />;
  if (!canUsers && location.pathname === "/utilisateurs") return <Navigate to="/utilisateurs/roles" replace />;

  const tabClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors [&_svg]:size-4",
      isActive ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
    );

  return (
    <div>
      <h1 className="text-2xl font-bold">Utilisateurs & permissions</h1>
      <p className="mt-1 text-sm text-muted-foreground">Comptes des employés, rôles et droits d'accès.</p>

      <nav className="mt-6 flex gap-1 border-b" aria-label="Sections">
        {canUsers && (
          <NavLink to="/utilisateurs" end className={tabClass}>
            <Users />
            Utilisateurs
          </NavLink>
        )}
        {canRoles && (
          <NavLink to="/utilisateurs/roles" className={tabClass}>
            <ShieldCheck />
            Rôles
          </NavLink>
        )}
      </nav>

      <div className="pt-6">
        <Outlet />
      </div>
    </div>
  );
}
