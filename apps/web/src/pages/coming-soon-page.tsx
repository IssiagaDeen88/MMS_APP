import { Hammer } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

/** Page provisoire des modules pas encore développés. */
export function ComingSoonPage({ title, icon: Icon }: { title: string; icon: LucideIcon }) {
  return (
    <div>
      <div className="flex items-center gap-3">
        <div className="flex size-11 items-center justify-center rounded-xl bg-secondary text-primary">
          <Icon className="size-6" />
        </div>
        <h1 className="text-2xl font-bold">{title}</h1>
      </div>

      <Card className="mt-6">
        <CardContent className="flex flex-col items-center py-16 text-center">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-secondary text-primary">
            <Hammer className="size-7" />
          </div>
          <h2 className="mt-5 text-lg font-semibold">Module en cours de développement</h2>
          <p className="mt-2 max-w-md text-sm text-muted-foreground">
            Cette partie de l'application sera disponible dans une prochaine version.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
