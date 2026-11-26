# 0002 – Base de données vide au démarrage et ordre de travail

- **Date :** 26 novembre 2026
- **Statut :** Accepté

## Base de données vide

La base de production démarre **vide** : produits, clients, fournisseurs, ventes, prestations et dépenses sont saisis par les utilisateurs.

Seul le strict nécessaire est créé à l'installation :

| Élément | Décision |
|---|---|
| Premier administrateur | Créé par une **commande d'installation** (e-mail + mot de passe provisoire). Changement du mot de passe **obligatoire** à la première connexion. |
| Rôles | Uniquement **« Administrateur général »**. Les autres rôles sont créés par l'administrateur selon l'organisation de l'entreprise. |
| Modes de paiement | Liste **pré-remplie et modifiable** : Espèces, Orange Money, MTN MoMo, Virement, Chèque. |
| Paramètres de l'entreprise | Vides : renseignés par l'administrateur à la première connexion. |
| Permissions | Ne sont pas des données saisies : la liste fait partie du code (`packages/shared`). |
| Données de démonstration | **Uniquement dans la base de développement**, jamais en production. |

## Ordre de travail

1. **Backend d'abord** : c'est la partie commune au Web et au mobile.
2. Ensuite, **module par module** : backend du module, puis ses écrans Web, afin que le client voie des avancées régulières.
3. Application mobile après la plateforme Web.

Dépôt : https://github.com/IssiagaDeen88/MMS_APP
