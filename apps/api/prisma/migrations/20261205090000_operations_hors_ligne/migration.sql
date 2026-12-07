-- Opérations hors ligne (application mobile) : une prestation envoyée deux fois n'est créée qu'une fois.
-- (Les ventes utilisent déjà "sales"."idempotencyKey".)
ALTER TABLE "service_orders" ADD COLUMN "offlineId" TEXT;
CREATE UNIQUE INDEX "service_orders_offlineId_key" ON "service_orders"("offlineId");
