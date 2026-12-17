# Micka Multiservice

Plateforme intégrée de gestion commerciale et multiservice, développée par **Sobanet Technology**.

> Une entreprise • Un système central • Plusieurs interfaces • Des données synchronisées

## Documentation

- Cahier des charges de référence : [docs/cahier-des-charges/](docs/cahier-des-charges/) (version 1.3)
- Décisions techniques : [docs/decisions/](docs/decisions/)
- Guide utilisateur : [docs/guide-utilisateur/](docs/guide-utilisateur/README.md)
- Mise en ligne : [site et API](docs/publication/serveur.md), [application Android](docs/publication/android-apk.md)

## Structure du projet

```
apps/
  api/        Backend – Node.js, Express, TypeScript, Prisma, PostgreSQL
  web/        Plateforme Web – React, Vite, TypeScript, Tailwind
  mobile/     Application mobile – React Native, Expo (Android en priorité)
packages/
  shared/     Code commun : types, validation, permissions, calculs GNF
deploy/       Mise en ligne : Docker Compose, Caddy, sauvegardes
docs/         Cahier des charges, décisions techniques, guides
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
| `pnpm --filter @micka/api donnees:reinitialiser` | Réinitialiser les données de la base du `.env`, **sans sauvegarde**, API arrêtée (sur le serveur : `deploy/reinitialiser.sh`) |

### Application mobile (essais sur téléphone)

1. Installer **Expo Go** sur le téléphone Android (Play Store). Le téléphone et l'ordinateur doivent être sur le **même Wi-Fi**.
2. Lancer l'API : `pnpm --filter @micka/api dev` (port 4000).
3. Dans un autre terminal, lancer l'application : `pnpm --filter @micka/mobile start:telephone`.
   - La commande trouve seule l'adresse Wi-Fi de l'ordinateur (en ignorant les cartes virtuelles VMware, VirtualBox, Hyper-V, WSL), la donne à Expo et lance Expo pour **Expo Go** (`expo start --go`).
   - Adresse imposée si besoin : `pnpm --filter @micka/mobile start:telephone 192.168.1.50`.
   - Ne pas utiliser `pnpm --filter @micka/mobile start` pour Expo Go : depuis l'ajout de `expo-dev-client`, il prépare l'application de développement compilée (EAS), et l'adresse annoncée peut être `127.0.0.1`, injoignable par le téléphone.
4. Scanner le QR code avec Expo Go, ou saisir l'adresse affichée (`exp://<adresse>:8081`). L'application joint l'API de l'ordinateur sur le port 4000 (Node.js doit être autorisé dans le pare-feu Windows pour le réseau utilisé, public ou privé).
5. Autre serveur (recette, production) : définir `EXPO_PUBLIC_API_URL` (ex. `https://api.exemple.gn/api/v1`).

Si l'application est lente ou affiche « Serveur injoignable » alors que tout est lancé : l'API de l'ordinateur utilise la base Neon, et la connexion Internet vers Neon peut être lente ou coupée par moments (vérifier avec `http://localhost:4000/api/v1/health` : `latencyMs`).

### Données de démonstration

La base Neon du fichier `apps/api/.env` est la **base de développement** (décision [0003](docs/decisions/0003-base-de-developpement.md)). La production sera une nouvelle base vide, créée au déploiement.

`db:seed-demo` crée des rôles, des utilisateurs, des caisses, des produits, des clients, des fournisseurs et des services, puis simule 30 jours d'activité : ventes, retours, devis, prestations, achats, dépenses, transferts, clôtures de caisse. Tout passe par l'API, donc le stock, les soldes, la trésorerie et la numérotation sont exacts.

- Comptes : `directeur`, `commercial`, `stock`, `caissier1`, `caissier2`, `technicien` (mot de passe `Micka2026!`).
- La commande **refuse** de s'exécuter si `NODE_ENV=production` ou si la base contient déjà une vente.

## Mise en ligne

| | Site web | Application Android |
|---|---|---|
| Pour les employés | S'ouvre dans un navigateur, rien à installer | APK fourni par l'entreprise, sans Google Play |
| Hébergement | VPS Linux, avec l'API et la base (Docker Compose, HTTPS par Caddy) | Compilé et signé par EAS, téléchargé par un lien ou un QR code |
| API utilisée | `https://<domaine>/api/v1` | La même, inscrite dans l'APK |
| Mise à jour | Sur le serveur, visible au rechargement de la page | Nouvel APK transmis par l'entreprise |
| Guide | [serveur.md](docs/publication/serveur.md) | [android-apk.md](docs/publication/android-apk.md) |

**Ordre** : mettre d'abord le site et l'API en ligne, puis compiler l'APK avec l'adresse définitive :

```bash
# Serveur, dans deploy/ (première installation : voir le guide)
docker compose up -d

# Poste de développement, dans apps/mobile
pnpm dlx eas-cli@latest build --profile production-apk --platform android
```

Les deux utilisent les mêmes comptes, créés par l'administrateur. La publication sur Google Play reste possible plus tard : [play-store.md](docs/publication/play-store.md).

## Règles de travail

- Chaque étape est proposée, validée, réalisée, puis validée à nouveau avant de passer à la suivante.
- Un commit par étape validée.
- Aucun secret (mot de passe, adresse de base de données) dans le code : utiliser les fichiers `.env` (non versionnés).
