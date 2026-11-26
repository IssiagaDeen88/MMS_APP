# 0002 – Base de données vide au démarrage et ordre de travail

- **Date :** 26 novembre 2026
- **Statut :** Accepté

## Base de données vide

La base de production démarre **vide** : produits, clients, fournisseurs, ventes, prestations et dépenses sont saisis par les utilisateurs.

Seul le strict nécessaire est créé à l'installation :

| Élément | Décision |
|---|---|
| Premier administrateur | Créé par la commande **`pnpm admin:create-first`** (nom, e-mail, identifiant court facultatif). L'administrateur **choisit lui-même son mot de passe** (saisie masquée, 10 caractères minimum avec lettre et chiffre) : pas de changement forcé à la première connexion. Connexion par e-mail ou par identifiant. |
| Rôles | Uniquement **« Administrateur général »** (rôle système protégé, qui a toujours **toutes** les permissions, y compris celles ajoutées plus tard). Les autres rôles sont créés par l'administrateur selon l'organisation de l'entreprise. |
| Modes de paiement | Liste **pré-remplie et modifiable** : Espèces, Orange Money, MTN MoMo, Virement, Chèque (référence obligatoire pour tous sauf Espèces). |
| Paramètres de l'entreprise | Seul le **nom** est demandé à l'installation (obligatoire en base). Le reste (NIF, RCCM, adresse, logo, TVA…) est renseigné par l'administrateur. |
| Agence | Une agence principale **« Siège »** est créée (renommable) : caisses, stock et utilisateurs doivent être rattachés à une agence. |
| Permissions | Ne sont pas des données saisies : la liste fait partie du code (`packages/shared`). |
| Données de démonstration | **Uniquement dans la base de développement**, jamais en production. |

## Ordre de travail

1. **Backend d'abord** : c'est la partie commune au Web et au mobile.
2. Ensuite, **module par module** : backend du module, puis ses écrans Web, afin que le client voie des avancées régulières.
3. Application mobile après la plateforme Web.

Dépôt : https://github.com/IssiagaDeen88/MMS_APP
