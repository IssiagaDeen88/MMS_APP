# Partie 7 : Rapports

Cette partie s'adresse au **directeur**, aux **responsables** et à toute personne qui doit suivre l'activité ou rendre des comptes. Elle explique comment :
- trouver le bon rapport ;
- le régler sur la bonne période et les bons filtres ;
- le lire à l'écran ;
- le télécharger en **PDF**, pour l'imprimer ou l'envoyer, ou en **Excel**, pour faire vos propres calculs.

Tout se passe dans le menu **Rapports**. Les rapports se consultent sur la plateforme Web uniquement.

> Deux droits sont en jeu :
> - **Consulter les rapports** : voir les rapports à l'écran ;
> - **Exporter les rapports (PDF / Excel)** : les télécharger. Chaque téléchargement est inscrit dans le journal d'audit, avec le rapport, les filtres et le nombre de lignes.

---

## 1. Choisir un rapport

Le menu **Rapports** présente 18 rapports, classés en six familles. Chaque carte rappelle ce que contient le rapport. Cliquez sur une carte pour l'ouvrir.

![Liste des rapports](images/07-rapports.png)

| Famille | Rapports |
|---|---|
| **Ventes** | Ventes par période · Ventes par produit · Encaissements par mode de paiement · Journal des ventes |
| **Achats** | Achats par fournisseur · Journal des réceptions |
| **Stock** | Produits en rupture et à réapprovisionner · État du stock (valorisation) · Mouvements de stock · Inventaires |
| **Prestations** | Prestations par période · Prestations par service |
| **Finances** | Recettes et dépenses · État par mode de paiement · Clôtures de caisse |
| **Créances, dettes et employés** | Créances clients · Dettes fournisseurs · Performances des employés |

## 2. Régler les filtres

En haut de chaque rapport, un cadre regroupe ses filtres. Le rapport se met à jour aussitôt que vous changez un filtre.

**La période.** Par défaut, un rapport couvre les **30 derniers jours**. Les boutons **Aujourd'hui**, **7 jours**, **Ce mois** et **Mois dernier** changent la période en un clic. Pour une autre période, remplissez **Du** et **Au**. Une période ne peut pas dépasser **366 jours**.

Les rapports qui décrivent la situation du moment n'ont pas de période : le stock, les produits à réapprovisionner, les créances et les dettes.

**Les autres filtres** dépendent du rapport, par exemple :
- **Regroupement** : par jour, par semaine ou par mois pour les ventes ; par service ou par catégorie pour les prestations ;
- **Catégorie** de produits ;
- **Fournisseur** ;
- **état** : ventes avec un reste dû ou annulées, prestations en retard, clôtures avec un écart, clients au plafond dépassé, fournisseurs avec une facture échue…

![Ventes par semaine](images/07-ventes-periode.png)

> L'adresse de la page garde les filtres. Ajoutez-la aux favoris du navigateur pour retrouver un rapport réglé comme vous l'aimez.

## 3. Lire un rapport

Un rapport se compose de trois parties :
1. **les chiffres clés**, dans des cartes : par exemple le chiffre d'affaires, la marge et le nombre de ventes ;
2. **le rappel des filtres** et le **nombre de lignes** ;
3. **le tableau**, avec une ligne **Total** en bas quand c'est utile.

L'aperçu à l'écran montre les **200 premières lignes**. Le PDF et le fichier Excel contiennent toutes les lignes, jusqu'à 5 000. Au-delà, un message vous invite à réduire la période ou à ajouter un filtre.

### Quelques rapports utiles au quotidien

**Ventes par produit** : ce qui se vend le plus, ce qui rapporte le plus de marge. Le filtre **Articles** sépare les produits et les prestations vendues en caisse.

![Ventes par produit](images/07-ventes-produits.png)

**Produits en rupture et à réapprovisionner** : les produits épuisés ou sous leur seuil d'alerte, avec le dernier fournisseur et le **coût estimé** pour revenir au seuil. C'est la liste de courses avant une commande.

![Produits à réapprovisionner](images/07-stock-alertes.png)

**Recettes et dépenses** : l'argent encaissé (ventes, règlements, prestations) face à l'argent sorti (dépenses par catégorie, fournisseurs), avec le **résultat** de la période.

![Recettes et dépenses](images/07-recettes-depenses.png)

**Clôtures de caisse** : chaque clôture, avec pour chaque mode de paiement le montant attendu, le montant constaté et l'**écart**. Le filtre **Clôtures** isole celles qui ont un écart, ou un écart encore à valider.

![Clôtures de caisse](images/07-clotures.png)

**Créances clients** : les clients qui doivent de l'argent, avec leur plafond et l'**ancienneté** de leurs factures impayées (0 à 30 jours, 31 à 60, 61 à 90, plus de 90). Commencez les relances par les colonnes de droite.

![Créances clients](images/07-creances.png)

**Performances des employés** : pour chaque employé, ses ventes, son chiffre d'affaires, les remises accordées, les annulations, les prestations livrées et les écarts de caisse.

![Performances des employés](images/07-performances.png)

## 4. Télécharger en PDF ou en Excel

En haut à droite du rapport :
- **PDF** télécharge un document A4 prêt à imprimer ou à envoyer ;
- **Excel** télécharge un classeur à ouvrir dans Excel.

Le fichier reprend exactement le rapport affiché, avec les mêmes filtres. Son nom contient le rapport et la date du jour, par exemple `ventes-par-periode-2026-12-11.pdf`.

**Le PDF** comporte :
- en tête, le logo et les coordonnées de l'entreprise saisies dans **Paramètres → Entreprise** (nom, adresse, téléphone, NIF, RCCM, quand ils sont renseignés), le titre du rapport, les filtres, la date et le nom de la personne qui l'a produit ;
- les chiffres clés ;
- le tableau, dont l'en-tête se répète sur chaque page, puis la ligne de total ;
- « Page x / y » en bas de chaque page.

Une page passe automatiquement **à l'horizontale** quand le tableau est trop large.

![Un rapport en PDF](images/07-rapport-pdf.png)

**Le fichier Excel** contient le même en-tête, puis un tableau avec de **vrais nombres**, que vous pouvez additionner, trier et filtrer. Les en-têtes de colonnes restent visibles quand vous faites défiler.

Sans le droit **Exporter les rapports (PDF / Excel)**, les boutons sont remplacés par un message. Vous pouvez quand même consulter le rapport à l'écran.

![Rapport sans le droit d'export](images/07-sans-export.png)

---

## En résumé

| Je veux… | J'ouvre… |
|---|---|
| Le chiffre d'affaires et la marge du mois | **Ventes par période**, bouton **Ce mois** |
| Les produits les plus vendus | **Ventes par produit** |
| Ce qui est entré sur chaque mode de paiement | **Encaissements par mode de paiement** |
| Les ventes qui ne sont pas encore payées | **Journal des ventes**, filtre **Avec un reste dû** |
| Quoi commander | **Produits en rupture et à réapprovisionner** |
| La valeur de mon stock | **État du stock (valorisation)** |
| Les écarts du dernier inventaire | **Inventaires**, affichage **Détail des écarts par produit** |
| Les prestations en retard | **Prestations par période**, filtre **En retard** |
| Le résultat du mois | **Recettes et dépenses** |
| Les caisses qui ne tombent pas juste | **Clôtures de caisse**, filtre **Avec un écart** |
| Qui relancer en priorité | **Créances clients** |
| Ce que je dois aux fournisseurs | **Dettes fournisseurs** |
| Le travail de chaque employé | **Performances des employés** |
| Un document à imprimer ou envoyer | N'importe quel rapport, bouton **PDF** |
