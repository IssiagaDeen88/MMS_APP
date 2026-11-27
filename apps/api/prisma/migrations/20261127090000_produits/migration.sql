-- AlterEnum
ALTER TYPE "DocumentType" ADD VALUE 'PRODUCT';

-- CreateTable
CREATE TABLE "product_images" (
    "productId" UUID NOT NULL,
    "data" BYTEA NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_images_pkey" PRIMARY KEY ("productId")
);

