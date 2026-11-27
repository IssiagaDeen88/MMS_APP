-- AlterTable
ALTER TABLE "carts" ADD COLUMN     "quoteId" UUID;

-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "returnedAmount" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sale_returns" ADD COLUMN     "cashSessionId" UUID,
ADD COLUMN     "creditAmount" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "receiptNumber" TEXT,
ADD COLUMN     "saleReturnId" UUID;

-- CreateIndex
CREATE INDEX "payments_companyId_receiptNumber_idx" ON "payments"("companyId", "receiptNumber");

