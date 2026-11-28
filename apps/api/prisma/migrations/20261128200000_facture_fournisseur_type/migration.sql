-- Numérotation automatique des factures fournisseurs (FF-2026-000001).
-- Migration séparée : une nouvelle valeur d'énumération ne peut pas servir dans la même transaction.
ALTER TYPE "DocumentType" ADD VALUE 'SUPPLIER_INVOICE';
