-- Notifications (section 4.10) : lien vers l'élément, clé anti-doublon ; seuils d'activité inhabituelle.
ALTER TABLE "companies" ADD COLUMN "cashDifferenceAlert" BIGINT NOT NULL DEFAULT 50000;
ALTER TABLE "companies" ADD COLUMN "cancellationAlertCount" INTEGER NOT NULL DEFAULT 3;

ALTER TABLE "notifications" ADD COLUMN "link" TEXT;
ALTER TABLE "notifications" ADD COLUMN "key" TEXT;

CREATE INDEX "notifications_userId_createdAt_idx" ON "notifications"("userId", "createdAt");
CREATE INDEX "notifications_key_idx" ON "notifications"("key");
