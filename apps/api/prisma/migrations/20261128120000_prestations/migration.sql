-- AlterEnum
ALTER TYPE "BalanceEntryType" ADD VALUE 'SERVICE_CREDIT';

-- AlterTable
ALTER TABLE "service_orders" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" UUID,
ADD COLUMN     "creditAmount" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "deliveredAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "payments_serviceOrderId_idx" ON "payments"("serviceOrderId");

-- CreateIndex
CREATE INDEX "service_orders_companyId_status_createdAt_idx" ON "service_orders"("companyId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "service_orders_customerId_createdAt_idx" ON "service_orders"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "service_order_status_history_serviceOrderId_changedAt_idx" ON "service_order_status_history"("serviceOrderId", "changedAt");

