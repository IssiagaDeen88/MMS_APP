import type { ModuleKey } from "@micka/shared";
import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { ForbiddenPage } from "@/pages/forbidden-page";
import { useAuth } from "./auth-context";

export function FullPageLoader() {
  return (
    <div className="flex h-full items-center justify-center gap-3 text-muted-foreground">
      <Loader2 className="size-5 animate-spin" />
      Chargement…
    </div>
  );
}

/** Pages réservées aux utilisateurs connectés ; mot de passe provisoire → changement obligatoire. */
export function RequireAuth() {
  const { state } = useAuth();
  const location = useLocation();

  if (state.status === "loading") return <FullPageLoader />;
  if (state.status === "anonymous") {
    return <Navigate to="/connexion" replace state={{ from: location.pathname, reason: state.reason }} />;
  }
  if (state.me.user.mustChangePassword) return <Navigate to="/changer-mot-de-passe" replace />;
  return <Outlet />;
}

/** Écran de connexion : redirige vers l'application si déjà connecté. */
export function RedirectIfAuthenticated({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === "loading") return <FullPageLoader />;
  if (state.status === "authenticated") {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from && from !== "/connexion" ? from : "/"} replace />;
  }
  return children;
}

/**
 * Affiche la page seulement si l'utilisateur a accès au module.
 * Simple confort d'affichage : l'API refuse de toute façon les accès non autorisés.
 */
export function RequireModule({ modules, children }: { modules: ModuleKey[]; children: ReactNode }) {
  const { hasModule } = useAuth();
  return modules.some(hasModule) ? children : <ForbiddenPage />;
}
