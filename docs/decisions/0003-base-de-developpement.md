# 0003 – Base de développement et future base de production

- **Date :** 28 novembre 2026
- **Statut :** Accepté (base de production : remplacé par [0005](0005-base-sur-le-serveur.md))
- **Complète :** [0002 – Base de données vide au démarrage](0002-base-vide-et-ordre-de-travail.md)

## Contexte

Jusqu'ici, une seule base Neon existait. Elle servait à la fois au développement et était appelée « production ». Or les essais faits à la main dans l'application et les données de démonstration ne doivent jamais se retrouver dans la base qu'utilisera l'entreprise.

Un déploiement **ne vide pas** une base : les migrations ajoutent des tables et des colonnes sans effacer les données. Si la production utilisait la base actuelle, toutes les fausses ventes, les faux clients et les numéros de factures consommés seraient encore là au lancement. De plus, l'application ne supprime jamais une opération (traçabilité), on ne pourrait donc pas les « nettoyer ».

## Décision

| Base | Rôle |
|---|---|
| **Base Neon actuelle** (celle du fichier `apps/api/.env`) | **Base de développement.** Elle reçoit les essais faits à la main, la recette interne et les données de démonstration (`pnpm db:seed-demo`). |
| **Base de production** | **N'existe pas encore.** Elle sera **créée vide au moment du déploiement**, dans un projet ou une branche Neon distincts. |
| `micka_test` | Base des tests automatiques (poste local ou intégration continue). Vidée à chaque test. |

## Mise en production (le moment venu)

1. Créer une **nouvelle base vide** pour la production.
2. Renseigner ses adresses (`DATABASE_URL`, `DIRECT_URL`) **uniquement chez l'hébergeur**, jamais sur le poste de développement ni dans le code.
3. Appliquer les migrations : `pnpm --filter @micka/api db:deploy`.
4. Créer le premier administrateur : `pnpm --filter @micka/api admin:create-first`.
5. L'administrateur saisit les soldes de départ de chaque mode de paiement, puis les données réelles (décision 0002).

## Conséquences

- On peut essayer librement l'application sans risque pour les futures données réelles.
- Les données de démonstration ne sont **jamais** lancées en production : la commande refuse de s'exécuter si `NODE_ENV=production`, ou si la base contient déjà des ventes.
- La base de développement peut être vidée et réinstallée à tout moment.
