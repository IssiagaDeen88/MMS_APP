import { Bell, CheckCheck } from "lucide-react";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useFilters } from "@/features/finance/finance-bits";
import { Empty, LoadError, Loading } from "@/features/purchases/purchase-bits";
import { cn } from "@/lib/utils";
import { useMarkRead, useNotifications } from "./api";
import { NotificationRow } from "./notification-bits";

/** Toutes les notifications de l'utilisateur connecté (section 4.10). */
export function NotificationsPage() {
  const filters = useFilters();
  const etat = filters.get("etat") === "non_lues" ? "non_lues" : "toutes";
  const list = useNotifications({ etat, page: filters.page });
  const markRead = useMarkRead();
  const unread = list.data?.unread ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Notifications</h1>
          <p className="text-sm text-muted-foreground">Alertes de stock, commandes, prestations, paiements et opérations à valider. Cliquez sur une notification pour l'ouvrir.</p>
        </div>
        <Button variant="outline" onClick={() => markRead.mutate(undefined)} disabled={unread === 0 || markRead.isPending}>
          <CheckCheck />
          Tout marquer comme lu
        </Button>
      </div>

      <div className="flex gap-1.5" role="group" aria-label="Filtre">
        {(
          [
            ["toutes", "Toutes"],
            ["non_lues", `Non lues${unread ? ` (${unread})` : ""}`],
          ] as const
        ).map(([key, label]) => (
          <Button key={key} size="sm" variant={etat === key ? "default" : "outline"} onClick={() => filters.set("etat", key === "toutes" ? "" : key)}>
            {label}
          </Button>
        ))}
      </div>

      {list.isError ? (
        <LoadError error={list.error} fallback="Impossible de charger les notifications." />
      ) : !list.data ? (
        <Loading />
      ) : list.data.items.length === 0 ? (
        <Empty icon={<Bell />} title={etat === "non_lues" ? "Tout est lu" : "Aucune notification"} text="Les nouvelles alertes apparaîtront ici et sur la cloche en haut de l'écran." />
      ) : (
        <>
          <Card className={cn("divide-y p-1.5", list.isFetching && "opacity-80")}>
            {list.data.items.map((n) => (
              <NotificationRow key={n.id} n={n} />
            ))}
          </Card>
          <Pagination page={list.data.page} pageCount={list.data.pageCount} total={list.data.total} onPageChange={(p) => filters.set("page", String(p))} noun="notification" />
        </>
      )}
    </div>
  );
}
