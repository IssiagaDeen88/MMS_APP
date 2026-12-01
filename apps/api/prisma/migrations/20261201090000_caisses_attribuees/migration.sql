-- Caisses attribuées : employés autorisés à ouvrir chaque caisse (l'administrateur les ouvre toutes).
CREATE TABLE "cash_register_users" (
    "cashRegisterId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_register_users_pkey" PRIMARY KEY ("cashRegisterId","userId")
);

CREATE INDEX "cash_register_users_userId_idx" ON "cash_register_users"("userId");

ALTER TABLE "cash_register_users" ADD CONSTRAINT "cash_register_users_cashRegisterId_fkey" FOREIGN KEY ("cashRegisterId") REFERENCES "cash_registers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "cash_register_users" ADD CONSTRAINT "cash_register_users_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
