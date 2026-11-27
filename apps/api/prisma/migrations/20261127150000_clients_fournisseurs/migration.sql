-- CreateEnum
CREATE TYPE "BalanceEntryType" AS ENUM ('OPENING_BALANCE', 'SALE_CREDIT', 'SALE_RETURN', 'CUSTOMER_PAYMENT', 'SUPPLIER_INVOICE', 'SUPPLIER_RETURN', 'SUPPLIER_PAYMENT', 'ADJUSTMENT');

-- AlterTable
ALTER TABLE "suppliers" ADD COLUMN     "createdById" UUID,
ADD COLUMN     "paymentTerms" TEXT;

-- CreateTable
CREATE TABLE "balance_entries" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "customerId" UUID,
    "supplierId" UUID,
    "type" "BalanceEntryType" NOT NULL,
    "amount" BIGINT NOT NULL,
    "balanceAfter" BIGINT NOT NULL,
    "reason" TEXT,
    "sourceType" TEXT,
    "sourceId" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "balance_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "balance_entries_customerId_createdAt_idx" ON "balance_entries"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "balance_entries_supplierId_createdAt_idx" ON "balance_entries"("supplierId", "createdAt");

-- CreateIndex
CREATE INDEX "balance_entries_sourceType_sourceId_idx" ON "balance_entries"("sourceType", "sourceId");

-- CreateIndex
CREATE INDEX "suppliers_companyId_phone_idx" ON "suppliers"("companyId", "phone");

-- AddForeignKey
ALTER TABLE "balance_entries" ADD CONSTRAINT "balance_entries_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "balance_entries" ADD CONSTRAINT "balance_entries_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Règle ajoutée à la main : une ligne du registre concerne soit un client, soit un fournisseur.
ALTER TABLE "balance_entries" ADD CONSTRAINT "balance_entries_one_party_check"
  CHECK (("customerId" IS NULL) <> ("supplierId" IS NULL));
