-- AlterTable
ALTER TABLE "purchase_orders" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" UUID,
ADD COLUMN     "closeReason" TEXT,
ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "closedById" UUID,
ADD COLUMN     "orderedById" UUID;

-- AlterTable
ALTER TABLE "goods_receipts" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "returnedAmount" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "total" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "goods_receipt_items" ADD COLUMN     "returnedQuantity" DECIMAL(14,3) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "supplier_invoices" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" UUID,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "returnedAmount" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "supplier_payments" ADD COLUMN     "cancelledById" UUID,
ADD COLUMN     "groupId" UUID,
ADD COLUMN     "note" TEXT;

-- CreateTable
CREATE TABLE "supplier_returns" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "goodsReceiptId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_return_items" (
    "id" UUID NOT NULL,
    "supplierReturnId" UUID NOT NULL,
    "goodsReceiptItemId" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "amount" BIGINT NOT NULL,

    CONSTRAINT "supplier_return_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "supplier_returns_companyId_supplierId_createdAt_idx" ON "supplier_returns"("companyId", "supplierId", "createdAt");

-- CreateIndex
CREATE INDEX "purchase_orders_companyId_supplierId_createdAt_idx" ON "purchase_orders"("companyId", "supplierId", "createdAt");

-- CreateIndex
CREATE INDEX "goods_receipts_companyId_supplierId_receivedAt_idx" ON "goods_receipts"("companyId", "supplierId", "receivedAt");

-- CreateIndex
CREATE INDEX "supplier_invoices_companyId_supplierId_invoiceDate_idx" ON "supplier_invoices"("companyId", "supplierId", "invoiceDate");

-- CreateIndex
CREATE INDEX "supplier_payments_companyId_supplierId_paidAt_idx" ON "supplier_payments"("companyId", "supplierId", "paidAt");

-- CreateIndex
CREATE INDEX "supplier_payments_groupId_idx" ON "supplier_payments"("groupId");

-- CreateIndex
CREATE INDEX "supplier_payments_cashSessionId_idx" ON "supplier_payments"("cashSessionId");

-- AddForeignKey
ALTER TABLE "supplier_returns" ADD CONSTRAINT "supplier_returns_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_returns" ADD CONSTRAINT "supplier_returns_goodsReceiptId_fkey" FOREIGN KEY ("goodsReceiptId") REFERENCES "goods_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_return_items" ADD CONSTRAINT "supplier_return_items_supplierReturnId_fkey" FOREIGN KEY ("supplierReturnId") REFERENCES "supplier_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_return_items" ADD CONSTRAINT "supplier_return_items_goodsReceiptItemId_fkey" FOREIGN KEY ("goodsReceiptItemId") REFERENCES "goods_receipt_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

