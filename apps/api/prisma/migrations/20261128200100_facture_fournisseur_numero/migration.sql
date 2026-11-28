-- Numéro automatique de chaque facture fournisseur ; le numéro du fournisseur devient facultatif.
ALTER TABLE "supplier_invoices" ADD COLUMN "number" TEXT;
ALTER TABLE "supplier_invoices" ALTER COLUMN "reference" DROP NOT NULL;

-- Factures existantes : numérotées dans l'ordre de leur date (puis de leur saisie), par entreprise et par année.
WITH numbered AS (
  SELECT "id", "companyId", EXTRACT(YEAR FROM "invoiceDate")::int AS "year",
    ROW_NUMBER() OVER (PARTITION BY "companyId", EXTRACT(YEAR FROM "invoiceDate") ORDER BY "invoiceDate", "createdAt", "id") AS "n"
  FROM "supplier_invoices"
)
UPDATE "supplier_invoices" s
SET "number" = 'FF-' || numbered."year" || '-' || LPAD(numbered."n"::text, 6, '0')
FROM numbered WHERE numbered."id" = s."id";

-- Compteurs : la prochaine facture prend la suite, sans trou ni doublon.
INSERT INTO "document_sequences" ("companyId", "type", "year", "prefix", "nextNumber")
SELECT "companyId", 'SUPPLIER_INVOICE', EXTRACT(YEAR FROM "invoiceDate")::int, 'FF', COUNT(*) + 1
FROM "supplier_invoices"
GROUP BY "companyId", EXTRACT(YEAR FROM "invoiceDate")
ON CONFLICT ("companyId", "type", "year") DO NOTHING;

ALTER TABLE "supplier_invoices" ALTER COLUMN "number" SET NOT NULL;
CREATE UNIQUE INDEX "supplier_invoices_companyId_number_key" ON "supplier_invoices"("companyId", "number");
