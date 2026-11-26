import { ShieldX } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";

export function ForbiddenPage() {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="flex size-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
        <ShieldX className="size-7" />
      </div>
      <h1 className="mt-5 text-2xl font-bold">Accès refusé</h1>
      <p className="mt-2 max-w-md text-muted-foreground">
        Vous n'avez pas l'autorisation d'accéder à cette partie de l'application. Si vous pensez que c'est une erreur,
        contactez votre administrateur.
      </p>
      <Button asChild className="mt-6">
        <Link to="/">Retour à l'accueil</Link>
      </Button>
    </div>
  );
}
