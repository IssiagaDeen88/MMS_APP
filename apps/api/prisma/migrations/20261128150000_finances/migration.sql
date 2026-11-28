-- AlterEnum
ALTER TYPE "MoneyMovementType" ADD VALUE 'OPENING_BALANCE';

-- AlterTable
ALTER TABLE "fund_transfers" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" UUID,
ADD COLUMN     "cashSessionId" UUID,
ADD COLUMN     "reference" TEXT;

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" UUID,
ADD COLUMN     "paidAt" TIMESTAMP(3),
ADD COLUMN     "reference" TEXT;

-- CreateTable
CREATE TABLE "expense_attachments" (
    "expenseId" UUID NOT NULL,
    "data" BYTEA NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_attachments_pkey" PRIMARY KEY ("expenseId")
);

-- CreateIndex
CREATE INDEX "fund_transfers_companyId_createdAt_idx" ON "fund_transfers"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "fund_transfers_cashSessionId_idx" ON "fund_transfers"("cashSessionId");

-- CreateIndex
CREATE INDEX "expenses_companyId_status_idx" ON "expenses"("companyId", "status");

-- CreateIndex
CREATE INDEX "expenses_cashSessionId_idx" ON "expenses"("cashSessionId");

-- AddForeignKey
ALTER TABLE "expense_attachments" ADD CONSTRAINT "expense_attachments_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "expenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

