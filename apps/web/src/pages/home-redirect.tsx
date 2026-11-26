import { Compass } from "lucide-react";
import { Navigate } from "react-router";
import { Card, CardContent } from "@/components/ui/card";
import { visibleNavItems } from "@/config/navigation";
import { useAuth, useMe } from "@/features/auth/auth-context";

/** Page d'accueil : première rubrique autorisée (le tableau de bord en général). */
export function HomeRedirect() {
  const { hasModule } = useAuth();
  const me = useMe();
  const first = visibleNavItems(hasModule)[0];
  if (first) return <Navigate to={first.path} replace />;

  // Aucun module autorisé : compte sans rôle ou rôle vide.
  return (
    <Card>
      <CardContent className="flex flex-col items-center py-16 text-center">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-secondary text-primary">
          <Compass className="size-7" />
        </div>
        <h1 className="mt-5 text-xl font-semibold">Bienvenue, {me.user.fullName}</h1>
        <p className="mt-2 max-w-md text-sm text-muted-foreground">
          Aucun module ne vous est encore attribué. Contactez votre administrateur pour obtenir les accès nécessaires.
        </p>
      </CardContent>
    </Card>
  );
}
