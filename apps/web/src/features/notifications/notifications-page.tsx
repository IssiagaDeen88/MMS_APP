import { Bell, CheckCheck, EyeOff } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useFilters } from "@/features/finance/finance-bits";
import { Empty, LoadError, Loading } from "@/features/purchases/purchase-bits";
import { cn } from "@/lib/utils";
import { useHideNotifications, useMarkRead, useNotifications } from "./api";
import { NotificationRow } from "./notification-bits";

/** Toutes les notifications de l'utilisateur connecté (section 4.10). */
export function NotificationsPage() {
  const filters = useFilters();
  const etat = filters.get("etat") === "non_lues" ? "non_lues" : "toutes";
  const list = useNotifications({ etat, page: filters.page });
  const markRead = useMarkRead();
  const hide = useHideNotifications();
  const [confirmHide, setConfirmHide] = useState(false);
  const unread = list.data?.unread ?? 0;
  // Nombre de notifications lues (toutes moins les non lues), connu seulement sur le filtre « Toutes ».
  const read = etat === "toutes" && list.data ? list.data.total - unread : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Notifications</h1>
          <p className="text-sm text-muted-foreground">
            Alertes de stock, commandes, prestations, paiements et opérations à valider. Cliquez sur une notification pour l'ouvrir, ou sur la croix pour la masquer.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => markRead.mutate(undefined)} disabled={unread === 0 || markRead.isPending}>
            <CheckCheck />
            Tout marquer comme lu
          </Button>
          {etat === "toutes" && (
            <Button variant="outline" onClick={() => setConfirmHide(true)} disabled={read === 0 || hide.isPending}>
              <EyeOff />
              Masquer les lues
            </Button>
          )}
        </div>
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

      <ConfirmDialog
        open={confirmHide}
        onOpenChange={setConfirmHide}
        title="Masquer les notifications lues ?"
        description={<p>Les {read} notification{read > 1 ? "s" : ""} déjà lue{read > 1 ? "s" : ""} disparaîtront de votre liste. Les non lues restent affichées.</p>}
        confirmLabel="Masquer les lues"
        pending={hide.isPending}
        onConfirm={() => hide.mutate(undefined, { onSuccess: () => setConfirmHide(false) })}
      />
    </div>
  );
}
