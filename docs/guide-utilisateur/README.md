# Guide utilisateur — Micka Multi-Services

Ce guide explique comment utiliser l'application Micka Multi-Services, sur la **plateforme Web** et sur l'**application mobile**. Chaque partie s'adresse à un poste. Lisez d'abord la partie 1, puis celles qui concernent votre travail.

| Partie | Pour qui | Contenu |
|---|---|---|
| [1. Premiers pas](01-premiers-pas.md) | Tout le monde | Connexion, mot de passe, se repérer, recherche, notifications, application mobile, sécurité |
| [2. Vendre](02-vendre.md) | Caissiers, commerciaux | Caisse, panier, remises, encaissement, crédit, devis, retours, annulations, clôture |
| [3. Prestations multiservices](03-prestations.md) | Employés multiservice, caissiers | Demande, acompte, suivi du travail, livraison, bon de prestation, catalogue des services |
| [4. Stock et achats](04-stock-achats.md) | Gestionnaires de stock, achats | Catalogue des produits, mouvements, inventaire, commande, réception, facture et règlement fournisseur |
| [5. Clients et fournisseurs](05-clients-fournisseurs.md) | Commerciaux, caissiers, achats | Fiches, plafond de crédit, solde de départ, historique du solde, import depuis Excel |
| [6. Finances](06-finances.md) | Responsables, directeur | Trésorerie par mode de paiement, journal, transferts, dépenses et leur validation |
| [7. Rapports](07-rapports.md) | Directeur, responsables | Les 18 rapports, filtres, téléchargement en PDF et en Excel |
| [8. Administration](08-administration.md) | Administrateur | Utilisateurs, rôles et permissions, paramètres, attribution des caisses, journal d'audit |
| [9. Questions fréquentes et dépannage](09-questions-frequentes.md) | Tout le monde | Messages d'erreur courants, travail sans connexion sur le téléphone, qui appeler |

## Quelques principes à connaître

- **Chacun son compte.** Toutes les opérations sont enregistrées au nom de la personne connectée, dans le journal d'audit.
- **Rien ne s'efface.** Une vente, une dépense ou un mouvement de stock ne se supprime pas : il s'annule ou se corrige, avec un motif, et l'historique reste visible.
- **Les montants sont en francs guinéens (GNF)**, sans décimales.
- **L'application n'est reliée à aucune banque ni à aucun opérateur.** Un paiement Orange Money, MTN MoMo ou un virement est saisi à la main, avec sa référence.
- **Ce que vous voyez dépend de vos permissions.** Si un menu décrit ici n'apparaît pas chez vous, votre poste n'y a pas accès.

## À propos des captures d'écran

Les captures de la plateforme Web sont prises automatiquement sur des **données de démonstration** : les noms, montants et numéros sont fictifs. Elles se refont en une commande quand l'application évolue :

```
pnpm --filter @micka/web guide:captures
```
