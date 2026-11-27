-- Règle ajoutée à la main : un seul panier « en cours » (OPEN) par utilisateur.
-- Deux ouvertures simultanées de l'écran de caisse ne peuvent plus créer deux paniers en cours.
CREATE UNIQUE INDEX "carts_one_open_per_user" ON "carts"("userId") WHERE "status" = 'OPEN';
