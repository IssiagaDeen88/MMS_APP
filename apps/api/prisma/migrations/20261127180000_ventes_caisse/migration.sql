-- AlterTable
ALTER TABLE "carts" ADD COLUMN     "discountApprovedAt" TIMESTAMP(3),
ADD COLUMN     "discountApprovedById" UUID,
ADD COLUMN     "discountApprovedPct" DECIMAL(5,2),
ADD COLUMN     "globalDiscountPct" DECIMAL(5,2);

-- AlterTable
ALTER TABLE "cart_items" ADD COLUMN     "discountPct" DECIMAL(5,2),
ADD COLUMN     "priceOverridden" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "discountApprovedById" UUID;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "amountTendered" BIGINT;

-- AlterTable
ALTER TABLE "cash_sessions" ADD COLUMN     "closingNote" TEXT,
ADD COLUMN     "validationNote" TEXT;


-- Règles ajoutées à la main : une seule session ouverte par caisse, et par utilisateur.
CREATE UNIQUE INDEX "cash_sessions_one_open_per_register" ON "cash_sessions"("cashRegisterId") WHERE "status" = 'OPEN';
CREATE UNIQUE INDEX "cash_sessions_one_open_per_user" ON "cash_sessions"("openedById") WHERE "status" = 'OPEN';
