# Micka Multiservice

Plateforme intégrée de gestion commerciale et multiservice, développée par **Sobanet Technology**.

> Une entreprise • Un système central • Plusieurs interfaces • Des données synchronisées

## Documentation

- Cahier des charges de référence : [docs/cahier-des-charges/](docs/cahier-des-charges/) (version 1.3)
- Décisions techniques : [docs/decisions/](docs/decisions/)

## Structure du projet

```
apps/
  api/        Backend – Node.js, Express, TypeScript, Prisma, PostgreSQL (à venir)
  web/        Plateforme Web – React, Vite, TypeScript, Tailwind (à venir)
  mobile/     Application mobile – React Native, Expo (Android en priorité)
packages/
  shared/     Code commun : types, validation, permissions, calculs GNF (à venir)
docs/         Cahier des charges et décisions techniques
```

## Prérequis

- Node.js 24 ou plus
- pnpm 12 (activé via Corepack)
- Une base PostgreSQL (Neon en développement)
- PostgreSQL 17 installé sur le poste, **uniquement pour les tests automatiques** (rapides et indépendants d'Internet)

### Base de test locale

1. Installer PostgreSQL 17 pour Windows (installateur EnterpriseDB, service sur le port 5432).
2. Créer `apps/api/.env.test` (jamais versionné) :
   ```
   TEST_DATABASE_URL="postgresql://postgres:MOT_DE_PASSE@localhost:5432/micka_test"
   ```
3. `pnpm test` crée la base `micka_test`, lui applique les migrations et la vide avant chaque test.
   Sans `.env.test`, les tests utilisent une base `micka_test` sur le serveur Neon du `.env` (plus lent).

## Commandes

| Commande | Rôle |
|---|---|
| `pnpm install` | Installer les dépendances |
| `pnpm dev` | Lancer les applications en développement |
| `pnpm build` | Compiler les applications |
| `pnpm typecheck` | Vérifier les types TypeScript |
| `pnpm lint` | Vérifier la qualité du code |
| `pnpm test` | Lancer les tests |
| `pnpm --filter @micka/api db:deploy` | Appliquer les migrations à la base du `.env` |
| `pnpm --filter @micka/api db:seed-demo` | Remplir la **base de développement** avec 30 jours de données de démonstration |

### Application mobile (essais sur téléphone)

1. Installer **Expo Go** sur le téléphone Android (Play Store). Le téléphone et l'ordinateur doivent être sur le **même Wi-Fi**.
2. Lancer l'API (`pnpm dev`), puis l'application : `pnpm --filter @micka/mobile start`.
3. Scanner le QR code affiché avec Expo Go. L'application joint l'API de l'ordinateur sur le port 4000
   (autoriser ce port dans le pare-feu Windows si la connexion échoue).
4. Autre serveur (recette, production) : définir `EXPO_PUBLIC_API_URL` (ex. `https://api.exemple.gn/api/v1`).

### Données de démonstration

La base Neon du fichier `apps/api/.env` est la **base de développement** (décision [0003](docs/decisions/0003-base-de-developpement.md)). La production sera une nouvelle base vide, créée au déploiement.

`db:seed-demo` crée des rôles, des utilisateurs, des caisses, des produits, des clients, des fournisseurs et des services, puis simule 30 jours d'activité : ventes, retours, devis, prestations, achats, dépenses, transferts, clôtures de caisse. Tout passe par l'API, donc le stock, les soldes, la trésorerie et la numérotation sont exacts.

- Comptes : `directeur`, `commercial`, `stock`, `caissier1`, `caissier2`, `technicien` (mot de passe `Micka2026!`).
- La commande **refuse** de s'exécuter si `NODE_ENV=production` ou si la base contient déjà une vente.

## Règles de travail

- Chaque étape est proposée, validée, réalisée, puis validée à nouveau avant de passer à la suivante.
- Un commit par étape validée.
- Aucun secret (mot de passe, adresse de base de données) dans le code : utiliser les fichiers `.env` (non versionnés).
