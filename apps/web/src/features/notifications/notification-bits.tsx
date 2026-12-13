import { URGENT_NOTIFICATION_TYPES, type NotificationItem, type NotificationType } from "@micka/shared";
import {
  AlertTriangle,
  Banknote,
  Bell,
  ClipboardList,
  HandCoins,
  PackageMinus,
  PackageX,
  Percent,
  ReceiptText,
  ShoppingBasket,
  UserCheck,
  WifiOff,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { useNavigate } from "react-router";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useHideNotifications, useMarkRead } from "./api";

const ICONS: Record<NotificationType, LucideIcon> = {
  stock_out: PackageX,
  stock_low: PackageMinus,
  purchase_order: ShoppingBasket,
  service_order: ClipboardList,
  service_assigned: UserCheck,
  payment: HandCoins,
  expense_pending: ReceiptText,
  cash_to_validate: Banknote,
  cash_to_count: Banknote,
  unusual_cancellations: XCircle,
  unusual_cash_difference: AlertTriangle,
  unusual_discount: Percent,
  offline_refused: WifiOff,
};

/** Une notification : un clic la marque comme lue et ouvre l'élément concerné ; la croix la masque. */
export function NotificationRow({ n, onOpen, compact }: { n: NotificationItem; onOpen?: () => void; compact?: boolean }) {
  const navigate = useNavigate();
  const markRead = useMarkRead();
  const hide = useHideNotifications();
  const Icon = ICONS[n.type] ?? Bell;
  const urgent = URGENT_NOTIFICATION_TYPES.includes(n.type);

  function open() {
    if (!n.read) markRead.mutate([n.id]);
    onOpen?.();
    if (n.link) navigate(n.link);
  }

  return (
    <div className={cn("group relative rounded-lg transition-colors hover:bg-secondary/60", !n.read && "bg-primary/5", hide.isPending && "opacity-50")}>
      <button type="button" onClick={open} className="flex w-full items-start gap-3 rounded-lg py-2.5 pr-10 pl-3 text-left">
        <span className={cn("mt-0.5 rounded-md p-1.5", urgent ? "bg-destructive/10 text-destructive" : "bg-secondary text-primary")}>
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block text-sm", !n.read ? "font-semibold" : "font-medium text-muted-foreground")}>{n.title}</span>
          {n.body && <span className={cn("block text-xs text-muted-foreground", compact && "line-clamp-2")}>{n.body}</span>}
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {n.typeLabel} · {formatRelative(n.createdAt)}
          </span>
        </span>
        {!n.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label="Non lue" />}
      </button>
      <button
        type="button"
        onClick={() => hide.mutate([n.id])}
        disabled={hide.isPending}
        title="Masquer"
        aria-label={`Masquer la notification « ${n.title} »`}
        className="absolute top-2 right-2 rounded-md p-1.5 text-muted-foreground transition-opacity hover:bg-background hover:text-foreground focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
