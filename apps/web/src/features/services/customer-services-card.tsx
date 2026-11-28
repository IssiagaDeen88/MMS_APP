import { formatGnf } from "@micka/shared";
import { Loader2, Plus, Wrench } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/features/auth/auth-context";
import { useServiceOrders } from "./api";
import { NewServiceOrderDialog } from "./orders-page";
import { dateOnly, ServiceStatusBadge } from "./service-bits";

/** Fiche client : dernières prestations et création d'une nouvelle demande. */
export function CustomerServicesCard({ customer, archived }: { customer: { id: string; name: string }; archived: boolean }) {
  const { hasPermission } = useAuth();
  const [creating, setCreating] = useState(false);
  const orders = useServiceOrders({ customerId: customer.id, pageSize: 5 }, hasPermission("services.view"));
  if (!hasPermission("services.view")) return null;

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <Wrench className="size-4 text-primary" />
          Prestations
        </h2>
        <div className="flex gap-2">
          {orders.data && orders.data.total > 5 && (
            <Button asChild variant="outline" size="sm">
              <Link to={`/services?client=${customer.id}`}>Voir les {orders.data.total}</Link>
            </Button>
          )}
          {!archived && hasPermission("services.create") && (
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus />
              Nouvelle prestation
            </Button>
          )}
        </div>
      </div>
      {!orders.data ? (
        <div className="flex items-center justify-center gap-3 py-8 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" /> Chargement…
        </div>
      ) : orders.data.items.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">Aucune prestation pour ce client.</p>
      ) : (
        <ul className="divide-y">
          {orders.data.items.map((o) => (
            <li key={o.id}>
              <Link to={`/services/prestations/${o.id}`} className="flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-accent/50">
                <span className="min-w-0">
                  <span className="block font-medium">
                    {o.number} · {o.service.name}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {dateOnly(o.createdAt)}
                    {o.assignedTo && ` · ${o.assignedTo.fullName}`}
                  </span>
                </span>
                <span className="flex flex-col items-end gap-1">
                  <span className="font-medium whitespace-nowrap">{formatGnf(o.total)}</span>
                  <ServiceStatusBadge status={o.status} label={o.statusLabel} late={o.late} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {creating && <NewServiceOrderDialog customer={customer} onClose={() => setCreating(false)} />}
    </Card>
  );
}
