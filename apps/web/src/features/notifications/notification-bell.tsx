import { Bell, CheckCheck } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useMarkRead, useNotifications, useUnreadCount } from "./api";
import { NotificationRow } from "./notification-bits";

/** Cloche de l'en-tête : compteur des non lues, dernières notifications, lien vers la page complète. */
export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const unread = useUnreadCount();
  const list = useNotifications({ pageSize: 8 }, open);
  const markRead = useMarkRead();
  const count = unread.data?.unread ?? 0;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={count ? `Notifications (${count} non lue${count > 1 ? "s" : ""})` : "Notifications"}>
          <Bell className="size-5" />
          {count > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-white">
              {count > 99 ? "99+" : count}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(24rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="font-semibold">Notifications</p>
          {count > 0 && (
            <Button variant="ghost" size="sm" onClick={() => markRead.mutate(undefined)} disabled={markRead.isPending}>
              <CheckCheck />
              Tout marquer comme lu
            </Button>
          )}
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-1.5">
          {!list.data ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">Chargement…</p>
          ) : list.data.items.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">Aucune notification pour le moment.</p>
          ) : (
            list.data.items.map((n) => <NotificationRow key={n.id} n={n} compact onOpen={() => setOpen(false)} />)
          )}
        </div>
        <div className="border-t p-1.5">
          <Link to="/notifications" onClick={() => setOpen(false)} className="block rounded-md px-3 py-2 text-center text-sm font-medium text-primary hover:bg-secondary/60">
            Voir toutes les notifications
          </Link>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
