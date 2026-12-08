import { TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { useRouteError } from "react-router";
import { Button } from "@/components/ui/button";
import { isStaleBundleError, reportError } from "@/lib/sentry";

/** Écran affiché quand une page plante : l'erreur est envoyée au suivi des erreurs, l'utilisateur peut recharger. */
export function RouteErrorPage() {
  const error = useRouteError();
  const stale = isStaleBundleError(error);

  useEffect(() => {
    reportError(error, "page");
  }, [error]);

  return (
    <div className="flex min-h-svh flex-col items-center justify-center p-6 text-center">
      <div className="flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        <TriangleAlert className="size-7" />
      </div>
      <h1 className="mt-5 text-2xl font-bold">{stale ? "Nouvelle version disponible" : "Une erreur est survenue"}</h1>
      <p className="mt-2 max-w-md text-muted-foreground">
        {stale
          ? "Le site a été mis à jour. Rechargez la page pour continuer."
          : "Cette page n'a pas pu s'afficher. Rechargez la page ; si le problème continue, prévenez l'administrateur."}
      </p>
      <div className="mt-6 flex gap-3">
        <Button onClick={() => window.location.reload()}>Recharger la page</Button>
        <Button variant="outline" onClick={() => window.location.assign("/")}>
          Retour à l'accueil
        </Button>
      </div>
    </div>
  );
}
