-- AlterEnum
ALTER TYPE "DocumentType" ADD VALUE 'RECEIPT';

-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "defaultAlertThreshold" DECIMAL(14,3) NOT NULL DEFAULT 0,
ADD COLUMN     "receiptFooter" TEXT;

-- CreateTable
CREATE TABLE "company_logos" (
    "companyId" UUID NOT NULL,
    "data" BYTEA NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_logos_pkey" PRIMARY KEY ("companyId")
);

-- CreateTable
CREATE TABLE "document_formats" (
    "companyId" UUID NOT NULL,
    "type" "DocumentType" NOT NULL,
    "prefix" TEXT NOT NULL,
    "padding" INTEGER NOT NULL DEFAULT 6,
    "resetYearly" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_formats_pkey" PRIMARY KEY ("companyId","type")
);

