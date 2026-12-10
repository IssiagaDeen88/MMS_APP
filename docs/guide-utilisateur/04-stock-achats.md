# Partie 4 : Stock et achats

Cette partie s'adresse aux **gestionnaires de stock** et aux personnes chargées des **achats**. Elle explique comment :
- tenir le catalogue des produits ;
- suivre et corriger le stock ;
- faire un inventaire ;
- acheter auprès des fournisseurs : commande, réception, facture, retour et règlement.

Deux menus sont concernés :
- **Produits & stocks**, avec les onglets Produits, Alertes & valeur, Mouvements, Inventaires, Catégories et Unités ;
- **Achats**, avec les onglets Commandes, Réceptions, Factures, Règlements et Retours.

> **Le coût moyen (CUMP).** Chaque produit a un coût moyen d'achat, recalculé à chaque entrée en stock. Par exemple, 10 savons achetés 8 000 GNF puis 10 achetés 9 000 GNF donnent un coût moyen de 8 500 GNF. Ce coût sert à calculer la **valeur du stock** et la **marge** des ventes.

---

## 1. Le catalogue des produits

**Produits & stocks → Produits** liste tous les articles vendus, avec :
- la catégorie ;
- le prix de vente ;
- la quantité en stock ;
- l'état du stock : **En stock**, **Stock faible** ou **Rupture**.

![Liste des produits](images/04-produits.png)

Vous pouvez chercher un produit par désignation, référence ou code-barres. Vous pouvez aussi filtrer par catégorie, par alerte (stock faible, rupture) et par état (actifs, archivés). **Exporter** télécharge la liste au format CSV, qui s'ouvre dans Excel.

### Créer un produit

Cliquez sur **Nouveau produit**, puis remplissez les quatre parties du formulaire.

**Identification**
- **Désignation** : le nom affiché en caisse et sur les factures. C'est le seul champ obligatoire de cette partie.
- **Référence** : laissez vide, elle est créée automatiquement (ART-000040…).
- **Code-barres** : scannez-le avec la douchette directement dans ce champ.
- **Catégorie**.
- **Unité de mesure**. Une unité comme le kilogramme accepte les quantités à virgule (1,5 kg) ; la pièce n'accepte que des quantités entières.

**Prix**
- **Prix d'achat** et **Prix de vente**, en GNF. La **marge** est calculée aussitôt.

**Stock**
- **Suivre le stock de ce produit** : décochez-le pour un article sans stock (frais, service vendu au comptoir…).
- **Seuil d'alerte** : à ce niveau ou en dessous, le produit passe en **stock faible**.

**Stock de départ (facultatif)**
- La quantité déjà présente au magasin et son coût unitaire.

Cliquez sur **Créer le produit**.

![Nouveau produit](images/04-nouveau-produit.png)

### La fiche d'un produit

La fiche montre :
- les prix et la marge ;
- le **coût moyen (CUMP)** ;
- le stock et sa valeur ;
- tous ses **mouvements de stock**.

**Ajouter une image** permet de mettre une photo, qui apparaît ensuite à la caisse. **Modifier** change ses informations.

![Fiche d'un produit](images/04-fiche-produit.png)

> **Archiver** un produit le retire des ventes et de la liste des produits actifs, sans rien effacer : ses ventes et ses mouvements restent dans l'historique. Il peut être **restauré** à tout moment. Un produit ne se supprime jamais.

### Importer des produits depuis Excel

Pour créer beaucoup de produits d'un coup, par exemple au démarrage :

1. Dans **Produits**, cliquez sur **Importer**, puis sur **Télécharger le modèle**.
2. Remplissez le modèle dans Excel, une ligne par produit, avec 2 000 lignes au maximum. Seules la **Désignation** et le **Prix de vente (GNF)** sont obligatoires. Les autres colonnes sont facultatives :
   - Référence ;
   - Catégorie, créée si elle n'existe pas ;
   - Unité ;
   - Code-barres ;
   - Prix d'achat ;
   - Seuil d'alerte ;
   - Suivi du stock (Oui ou Non) ;
   - Stock initial et Coût du stock initial.
3. Enregistrez le fichier au format **CSV (séparateur : point-virgule)**.
4. Choisissez le fichier. L'application affiche une **vérification**, ligne par ligne, avant d'importer.
5. Confirmez. L'import se fait **en entier ou pas du tout** : s'il y a une erreur, rien n'est importé. Corrigez alors le fichier et recommencez.

![Importer des produits](images/04-import.png)

### Catégories et unités

Les onglets **Catégories** et **Unités** permettent de créer et de renommer les catégories (Boissons, Alimentation…) et les unités de mesure (pièce, kg, litre, sac…). Pour une unité, indiquez si elle accepte les quantités à virgule. Une catégorie qui ne contient aucun produit peut être supprimée.

---

## 2. Faire bouger le stock à la main

Le stock bouge **tout seul** avec les ventes, les retours clients, les réceptions et les retours fournisseurs. Les opérations à la main servent pour **tout le reste**. Elles se font depuis la **fiche du produit**, dans le cadre **Stock**.

- **Entrée** : de la marchandise arrive **sans commande fournisseur**. Choisissez le motif : Achat au comptant, Don, Retour d'un prêt, Stock retrouvé ou Autre. Saisissez ensuite la quantité et le **coût unitaire**, qui met à jour le coût moyen.
- **Sortie** : de la marchandise part **sans vente**. Les motifs sont : Casse, Produit périmé, Consommation interne, Perte ou vol, Don ou Autre.
- **Corriger** : vous avez recompté et le stock affiché est faux. Saisissez la **quantité réellement constatée** et le **motif de la correction** (obligatoire).

![Entrée de stock](images/04-entree-stock.png)

Avant de valider, la fenêtre affiche le **stock après l'opération** et, pour une correction, l'**écart** en quantité et en valeur.

![Corriger le stock](images/04-correction-stock.png)

> Chaque opération est enregistrée avec la date, la personne et le motif. Rien ne peut être effacé : une erreur se corrige par une nouvelle opération.

### Alertes et valeur du stock

L'onglet **Alertes & valeur** donne :
- la **valeur totale du stock**, au coût moyen ;
- le nombre de produits suivis, en **stock faible** et en **rupture** ;
- le détail par catégorie.

![Alertes et valeur du stock](images/04-alertes-valeur.png)

Les produits en rupture et en stock faible sont aussi signalés sur le **tableau de bord**, dans « À traiter ».

### L'historique des mouvements

L'onglet **Mouvements** liste tous les mouvements de stock : ventes, réceptions, retours, entrées, sorties, corrections et inventaires. Pour chacun, on voit la date, le produit, la quantité, le stock après le mouvement et la personne. Vous pouvez filtrer par type et l'exporter.

![Mouvements de stock](images/04-mouvements.png)

---

## 3. Faire un inventaire

L'inventaire consiste à **compter physiquement** le stock pour corriger les écarts. Faites-le régulièrement, par exemple chaque fin de mois, sur tout le magasin ou sur une seule catégorie.

1. **Produits & stocks → Inventaires**, puis **Nouvel inventaire**.
2. Dans **Produits à compter**, choisissez **Tous les produits suivis en stock** ou une seule catégorie. Ajoutez une note si besoin, puis cliquez sur **Ouvrir l'inventaire**.

   ![Nouvel inventaire](images/04-nouvel-inventaire.png)

3. Comptez les produits et saisissez chaque **quantité comptée** en face de la quantité attendue. Les écarts s'affichent tout de suite, en quantité et en valeur. La saisie est **enregistrée automatiquement** : vous pouvez fermer la page et reprendre plus tard, ou compter à plusieurs.
4. Le haut de la page suit l'avancement :
   - le nombre de produits comptés ;
   - les produits avec un écart ;
   - la valeur manquante et la valeur en excédent.

   Le filtre **Pas encore comptés** aide à ne rien oublier.

   ![Comptage de l'inventaire](images/04-inventaire.png)

5. Cliquez sur **Valider**. Le récapitulatif rappelle les écarts. Les produits **non comptés ne sont pas modifiés**. Confirmez avec **Valider et ajuster le stock**.

   ![Valider l'inventaire](images/04-valider-inventaire.png)

Le stock de chaque produit compté est alors ajusté. Les écarts apparaissent dans les mouvements comme des ajustements d'inventaire.

> **Annuler** abandonne les quantités saisies, sans toucher au stock. Un seul inventaire peut être en cours à la fois.

---

## 4. Commander à un fournisseur

Un achat suit ces étapes :

**Commande → Réception → Facture → Règlement**

Le **stock** augmente à la **réception**. La **dette** envers le fournisseur naît à la **facture**.

### La liste des commandes

**Achats → Commandes** liste les bons de commande avec leur état :
- **Brouillon** ;
- **Commandée** ;
- **Reçue en partie** ;
- **Reçue** ;
- **Annulée**.

En haut de la page, on voit le nombre de commandes en attente de livraison et leur valeur.

![Commandes fournisseurs](images/04-commandes.png)

### Créer une commande

1. Cliquez sur **Nouvelle commande**.
2. Choisissez le **fournisseur**. Ajoutez si besoin la **date de livraison prévue** et une **note pour le fournisseur**.
3. Ajoutez les produits :
   - **un par un**, avec la recherche « Ajouter un produit ». Le coût proposé est le **dernier prix d'achat** ;
   - **ou d'un coup**, avec **Voir les produits en rupture**. Cette liste montre les produits en rupture ou en stock faible, avec la **quantité à commander** pour revenir au seuil d'alerte. Par défaut, elle ne garde que les produits achetés en dernier chez ce fournisseur ; décochez cette case pour tout voir. Cochez les produits voulus, puis cliquez sur **Ajouter**.

   ![Produits en rupture](images/04-produits-rupture.png)

4. Ajustez les **quantités** et les **coûts unitaires**. Le total se calcule automatiquement.
5. Choisissez :
   - **Enregistrer le brouillon** pour la finir plus tard. Elle reste modifiable ;
   - **Enregistrer et passer la commande** pour l'envoyer.

![Nouvelle commande](images/04-nouvelle-commande.png)

La fiche de la commande permet :
- d'imprimer le **Bon de commande**, à remettre ou à envoyer au fournisseur ;
- de **Réceptionner** la marchandise quand elle arrive ;
- d'**Annuler** la commande, avec un motif ;
- de **Clôturer le reliquat** : quand le fournisseur ne livrera pas le reste d'une commande reçue en partie, les quantités manquantes ne sont plus attendues.

![Fiche d'une commande](images/04-commande.png)

---

## 5. Réceptionner la marchandise

À la livraison :

1. Ouvrez la commande, puis cliquez sur **Réceptionner**.
2. Les quantités attendues sont déjà remplies. **Corrigez-les selon ce qui est réellement livré.** Pour un produit non livré, mettez **0** : il restera attendu sur la commande.
3. Vérifiez le **coût unitaire réel**.
4. Notez le numéro du bon de livraison dans **Note**.
5. Cliquez sur **Valider la réception**.

![Réception de la marchandise](images/04-reception.png)

Le **stock est mis à jour immédiatement**, et le coût moyen aussi. Si tout n'a pas été livré, la commande passe à « Reçue en partie » ; une nouvelle réception sera faite à la prochaine livraison.

![Fiche de la réception](images/04-fiche-reception.png)

> **Achat direct (sans commande)** : dans **Achats → Réceptions**, ce bouton enregistre une marchandise reçue sans bon de commande préalable.

### Retourner de la marchandise au fournisseur

Si des articles reçus sont abîmés ou ne correspondent pas :

1. Ouvrez la **réception**, puis cliquez sur **Retour au fournisseur**.
2. Indiquez la **quantité retournée** de chaque produit et le **motif** (obligatoire).
3. Cliquez sur **Enregistrer le retour**.

Le stock baisse. Si la facture du fournisseur est déjà enregistrée, le montant retourné est **déduit de ce que vous lui devez**.

![Retour au fournisseur](images/04-retour-fournisseur.png)

Tous les retours sont listés dans **Achats → Retours**.

---

## 6. Enregistrer la facture du fournisseur

La facture du fournisseur **crée la dette**. Elle fait foi, même si elle diffère de la livraison.

1. Depuis la réception, cliquez sur **Enregistrer la facture**. Vous pouvez aussi passer par **Achats → Factures → Enregistrer une facture**.
2. Le fournisseur et la réception sont déjà choisis. Le **montant** est proposé d'après la réception ; corrigez-le s'il diffère de la facture papier.
3. Saisissez le **numéro chez le fournisseur**, celui écrit sur sa facture papier, pour la retrouver. Indiquez aussi la **date de la facture** et, si besoin, l'**échéance** (date limite de paiement).
4. Cliquez sur **Enregistrer la facture**.

![Facture du fournisseur](images/04-facture-fournisseur.png)

**Achats → Factures** liste les factures avec le **reste dû**. Vous pouvez les filtrer : Non payées, Payées en partie, **Échues** (échéance dépassée), Payées.

![Factures fournisseurs](images/04-factures.png)

Les factures échues sont aussi signalées sur le tableau de bord. Une facture saisie par erreur s'**annule** avec un motif. On ne peut pas l'annuler si elle a déjà été réglée ou si un retour y a été imputé.

---

## 7. Régler un fournisseur

1. Ouvrez la facture, puis cliquez sur **Régler**. Vous pouvez aussi passer par **Achats → Factures → Régler un fournisseur**.
2. Saisissez le **montant réglé** et le **mode de paiement** : espèces, Orange Money, MTN MoMo, virement ou chèque. Ajoutez la **référence de la transaction** si elle est demandée.
3. Cliquez sur **Enregistrer le règlement**.

![Régler un fournisseur](images/04-reglement-fournisseur.png)

Le règlement est **déduit du solde de son mode de paiement** dans la trésorerie. Si votre caisse est ouverte, l'argent **sort de la caisse** et le montant attendu à la clôture baisse d'autant.

> Sans facture choisie, le règlement solde d'abord les **factures les plus anciennes**. Un règlement ne peut jamais dépasser ce que vous devez au fournisseur. Un règlement saisi par erreur s'annule avec un motif, dans **Achats → Règlements**.

---

## 8. Consulter le stock sur le téléphone

L'onglet **Produits** de l'application mobile permet de **retrouver un produit**, par sa désignation ou en scannant son code-barres, et de voir :
- son prix ;
- sa référence ;
- sa catégorie ;
- sa quantité en stock et son seuil d'alerte.

Il fonctionne même hors connexion, avec la dernière copie gardée sur le téléphone. Les opérations de stock et les achats se font sur la plateforme Web.

---

## En résumé

| Je veux… | Je fais… |
|---|---|
| Créer un produit | **Produits & stocks → Nouveau produit** |
| Créer beaucoup de produits | **Importer**, avec le modèle CSV rempli dans Excel |
| Ajouter du stock sans commande | Fiche du produit, **Entrée** |
| Retirer du stock (casse, périmé…) | Fiche du produit, **Sortie** |
| Corriger après recomptage | Fiche du produit, **Corriger** |
| Compter tout le magasin | **Inventaires → Nouvel inventaire**, compter, **Valider** |
| Savoir quoi racheter | **Alertes & valeur**, ou **Voir les produits en rupture** dans une commande |
| Commander | **Achats → Nouvelle commande**, puis **Enregistrer et passer la commande** |
| Recevoir la livraison | Fiche de la commande, **Réceptionner**, puis **Valider la réception** |
| Renvoyer un article abîmé | Fiche de la réception, **Retour au fournisseur** |
| Enregistrer la facture | Fiche de la réception, **Enregistrer la facture** |
| Payer le fournisseur | Fiche de la facture, **Régler** |
