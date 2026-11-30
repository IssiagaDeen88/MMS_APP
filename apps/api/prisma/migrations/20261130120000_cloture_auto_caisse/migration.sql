-- Clôture automatique des sessions de caisse à 23 h 55 (comptage fait ensuite par un responsable).
ALTER TABLE "cash_sessions" ADD COLUMN "autoClosed" BOOLEAN NOT NULL DEFAULT false;
