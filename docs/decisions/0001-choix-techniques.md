# 0001 – Choix techniques initiaux

- **Date :** 26 novembre 2026
- **Statut :** Accepté
- **Référence :** Cahier des charges V1.3, section 2

## Contexte

L'application gère des ventes, des stocks, des caisses et des paiements saisis manuellement. Les opérations doivent rester cohérentes entre elles (une vente touche le stock, les paiements et la caisse) et être entièrement traçables.

## Décisions

| Sujet | Décision | Raison |
|---|---|---|
| Langage | TypeScript 6.0 partout | Fiabilité du code manipulant montants et permissions. Version standard retenue plutôt que la 7.0 : ESLint (typescript-eslint) ne supporte pas encore la 7. À réévaluer plus tard. |
| Organisation | Monorepo pnpm + Turborepo | Code partagé entre API, Web et futur mobile |
| Base de données | PostgreSQL | Transactions, contraintes d'intégrité, rapports SQL |
| Hébergement BDD (développement) | Neon – offre gratuite (1 Go) | Rien à installer ; largement suffisant pour le développement |
| Accès aux données | Prisma | Migrations versionnées, requêtes typées |
| Backend | Node.js + Express | Conforme au cahier des charges, simple et maîtrisé |
| Frontend | React + Vite + Tailwind + shadcn/ui | Interface moderne et rapide à construire |
| Gestionnaire de paquets | pnpm 12 via Corepack | Rapide, adapté aux monorepos |
| Paiements | Saisie manuelle, aucune API d'opérateur | Décision client (périmètre V1) |

## Conséquences

- La production nécessitera une offre payante (base de données et hébergement) : à prévoir dans l'offre commerciale.
- Les montants sont stockés en entiers (GNF, sans décimales).
