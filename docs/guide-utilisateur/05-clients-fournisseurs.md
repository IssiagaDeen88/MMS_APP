# Partie 5 : Clients et fournisseurs

Cette partie s'adresse aux **commerciaux**, aux **caissiers**, aux **responsables** et aux personnes chargées des **achats**. Elle explique comment :
- tenir le fichier des clients et des fournisseurs ;
- fixer un plafond de crédit à un client ;
- reprendre les dettes et les créances qui existaient avant l'application ;
- suivre ce que chacun doit, et pourquoi.

Deux menus sont concernés : **Clients** et **Fournisseurs**. Les deux écrans fonctionnent de la même façon.

> **Le solde.** Chaque fiche a un solde, mis à jour automatiquement :
> - pour un **client**, c'est ce qu'il **nous doit**. Il augmente avec les ventes et les prestations à crédit, et baisse avec ses règlements et ses retours ;
> - pour un **fournisseur**, c'est ce que **nous lui devons**. Il augmente avec ses factures, et baisse avec nos règlements et nos retours.
>
> On ne modifie jamais un solde à la main : chaque changement vient d'une opération, enregistrée dans l'**historique du solde** de la fiche.

---

## 1. La liste des clients

Le menu **Clients** liste les clients actifs, avec :
- le téléphone et l'adresse ;
- le **plafond** de crédit, ou « Pas de crédit » ;
- ce que le client **doit**, avec le badge **Plafond dépassé** si sa dette dépasse son plafond.

![Liste des clients](images/05-clients.png)

Vous pouvez chercher un client par **nom**, **téléphone** ou **e-mail**. Pour le téléphone, quelques chiffres suffisent, avec ou sans espaces ni +224.

Les deux cartes en haut de l'écran servent de filtres :
- **Créances clients** : le total que les clients nous doivent. Un clic n'affiche que les clients qui doivent de l'argent ;
- **Plafond de crédit dépassé** : le nombre de clients à relancer en priorité. Un clic n'affiche qu'eux.

![Clients qui doivent de l'argent](images/05-clients-creances.png)

Le menu **Tous les soldes** fait la même chose, et le menu **Actifs** permet de voir les fiches **archivées**. **Exporter** télécharge la liste affichée au format CSV, qui s'ouvre dans Excel, avec le solde et le crédit disponible de chaque client.

## 2. Créer un client

1. Cliquez sur **Nouveau client**.
2. Saisissez le **nom** du client ou de son entreprise. C'est le seul champ obligatoire.
3. Si vous les avez, ajoutez le **téléphone** (9 chiffres, par exemple 622 12 34 56), l'**e-mail** et l'**adresse** (quartier, commune, ville).
4. **Plafond de crédit** : le montant maximum que ce client peut devoir. Laissez **0** pour qu'il ne puisse pas acheter à crédit.
5. **Solde de départ** : seulement pour un client qui doit déjà de l'argent, par exemple dans votre ancien cahier de crédit. Voir plus bas.
6. **Notes** : toute information utile.
7. Cliquez sur **Créer**. La fiche du client s'ouvre.

![Nouveau client](images/05-nouveau-client.png)

Un client peut aussi être créé sans quitter l'écran où vous êtes : bouton **Nouveau** dans la caisse (partie 2) ou dans une nouvelle prestation (partie 3).

### Le plafond de crédit

Le plafond protège l'entreprise contre les dettes trop lourdes. Une vente ou une prestation à crédit est refusée si elle ferait dépasser le plafond (voir la partie 2, « Vente à crédit »).

> Fixer ou modifier un plafond demande un droit à part : **Modifier le plafond de crédit d'un client**. Sans ce droit, le champ est grisé, même si vous pouvez modifier le reste de la fiche. Ainsi, seul un responsable décide qui peut acheter à crédit, et pour combien.

### Reprendre une dette existante : le solde de départ

Au démarrage, vos clients vous doivent peut-être déjà de l'argent. Saisissez ce montant dans **Solde de départ (ce qu'il doit déjà)** à la création de la fiche. Il apparaît dans l'historique du solde sous le nom « Solde de départ », avec votre nom et la date.

Le solde de départ ne se saisit qu'**à la création**. Ensuite, le solde ne bouge plus qu'avec les ventes, les prestations, les retours et les règlements.

### Le même numéro qu'un autre client

Si le téléphone saisi est déjà celui d'un autre client actif, l'application s'arrête et vous montre ce client :

![Numéro déjà utilisé](images/05-doublon-telephone.png)

- S'il s'agit de la **même personne**, cliquez sur **Voir sa fiche** : inutile de créer un double.
- Si ce sont **deux personnes différentes** qui partagent un numéro, par exemple deux membres d'une famille, cliquez sur **Enregistrer quand même**.
- Si vous vous êtes trompé de numéro, corrigez-le : l'alerte disparaît.

> Deux fiches pour un même client, c'est deux dettes séparées et deux plafonds : le client peut alors prendre à crédit deux fois plus que prévu. Vérifiez toujours avant d'enregistrer quand même.

## 3. La fiche d'un client

Cliquez sur le nom d'un client pour ouvrir sa fiche. Elle montre :
- ses **coordonnées**. Un clic sur le téléphone ou l'e-mail lance l'appel ou le message ;
- son **solde** : ce qu'il doit, son plafond de crédit et le **crédit disponible**, c'est-à-dire ce qu'il peut encore prendre à crédit. La barre devient orange au-delà de 80 % du plafond, et rouge quand il est dépassé ;
- ses **prestations** : les cinq dernières, avec le bouton **Nouvelle prestation** ;
- l'**historique du solde**.

![Fiche d'un nouveau client](images/05-fiche-client.png)

Les boutons en haut de la fiche :
- **Encaisser un règlement**, quand le client doit de l'argent. Il faut une caisse ouverte (voir la partie 2) ;
- **Modifier**, pour corriger les coordonnées, le plafond ou les notes ;
- **Archiver**, voir plus bas.

### L'historique du solde

C'est le relevé de compte du client. Chaque ligne indique :
- la **date** ;
- l'**opération** : Solde de départ, Vente à crédit, Prestation à crédit, Retour de vente ou Règlement du client ;
- le **motif**, avec un lien vers la vente, la prestation, le reçu ou l'avoir d'origine ;
- le **montant** : en plus quand la dette augmente, en vert et en moins quand elle baisse ;
- le **solde après** l'opération ;
- l'utilisateur qui l'a faite.

![Historique du solde d'un client](images/05-historique-solde.png)

En cas de désaccord avec un client sur ce qu'il doit, c'est cet historique qu'il faut lui montrer : chaque montant renvoie à son document.

Dans le cas rare où le solde passe en dessous de zéro, la fiche affiche en vert un **avoir** : de l'argent que l'entreprise doit au client.

### Archiver un client

Un client qui ne vient plus peut être **archivé** : il disparaît des listes et des recherches, mais tout son historique est gardé. Une fiche ne se supprime jamais.

Un client ne peut être archivé que si son solde est **à zéro**. S'il doit encore de l'argent, ou s'il a un avoir, l'archivage est refusé :

![Archivage refusé](images/05-archivage-refuse.png)

Pour retrouver une fiche archivée, choisissez **Archivés** dans la liste, ouvrez-la, puis cliquez sur **Restaurer**.

## 4. Importer ses clients depuis Excel

Si vous avez déjà la liste de vos clients dans Excel, cliquez sur **Importer**. L'import fonctionne comme celui des produits (voir la partie 4) :
1. téléchargez le **modèle** ;
2. remplissez-le dans Excel et enregistrez-le au format CSV ;
3. choisissez le fichier : l'application vérifie chaque ligne et affiche un aperçu ;
4. si tout est correct, confirmez. Sinon, rien n'est importé : corrigez les lignes signalées et recommencez.

Les colonnes du modèle :

| Colonne | Contenu |
|---|---|
| Nom | Obligatoire |
| Téléphone | 9 chiffres, avec ou sans +224 |
| E-mail, Adresse, Notes | Facultatifs |
| Plafond de crédit (GNF) | 0 ou vide : pas de vente à crédit |
| Solde dû (GNF) | Ce que le client doit déjà (solde de départ) |

L'aperçu affiche le total des soldes de départ repris. Chacun est inscrit dans l'historique du solde de sa fiche.

## 5. Les fournisseurs

Le menu **Fournisseurs** liste les fournisseurs actifs, avec leur téléphone, leurs **conditions de paiement** et ce que **nous leur devons**. La carte **Dettes fournisseurs** donne le total, et un clic n'affiche que les fournisseurs à payer.

![Liste des fournisseurs](images/05-fournisseurs.png)

La recherche trouve un fournisseur par son nom, son téléphone, son e-mail ou le nom de la **personne à contacter**.

### Créer un fournisseur

1. Cliquez sur **Nouveau fournisseur**.
2. Saisissez son **nom**, seul champ obligatoire.
3. Ajoutez si possible la **personne à contacter**, le téléphone, l'e-mail et l'adresse.
4. **Conditions de paiement** : ce qui a été convenu avec lui, par exemple « 30 jours » ou « comptant à la livraison ». C'est un repère pour savoir quand payer.
5. **Solde de départ (ce que nous lui devons déjà)** : seulement pour reprendre une dette existante.
6. Cliquez sur **Créer**.

![Nouveau fournisseur](images/05-nouveau-fournisseur.png)

Comme pour les clients, l'application signale un numéro déjà utilisé par un autre fournisseur, et les fournisseurs peuvent être importés depuis Excel. Le modèle a en plus les colonnes **Contact** et **Conditions de paiement**, et pas de plafond.

### La fiche d'un fournisseur

Elle montre ses coordonnées, ce que nous lui devons, ses conditions de paiement et l'historique du solde : factures, retours et règlements.

![Fiche d'un fournisseur](images/05-fiche-fournisseur.png)

Le cadre **Achats** donne accès directement à ses **commandes**, **réceptions**, **factures** et **règlements**, déjà filtrés sur ce fournisseur. **Nouvelle commande** ouvre une commande à son nom (voir la partie 4).

Le bouton **Régler** apparaît quand nous lui devons de l'argent. Il fonctionne comme le règlement depuis une facture : les factures les plus anciennes sont soldées en premier.

Un fournisseur ne peut être archivé que si son solde est à zéro.

## 6. Les clients sur le téléphone

L'onglet **Clients** de l'application mobile permet de :
- chercher un client par nom ou téléphone ;
- filtrer ceux qui **doivent de l'argent** ou qui ont **dépassé leur plafond**, avec le total dû ;
- ouvrir sa fiche : ce qu'il doit, son plafond, son crédit disponible, ses coordonnées, ses dernières ventes et l'historique de son solde ;
- l'**appeler** d'un geste ;
- **encaisser un règlement**, avec une caisse ouverte.

Cet onglet a besoin d'une connexion Internet. Les clients se créent et se modifient sur la plateforme Web, ou depuis la caisse du téléphone avec le bouton de création rapide. Les fournisseurs se gèrent uniquement sur la plateforme Web.

<!-- Captures mobiles à ajouter (prises sur le téléphone) : 05-mobile-clients.png, 05-mobile-fiche-client.png -->

---

## En résumé

| Je veux… | Je fais… |
|---|---|
| Ajouter un client | **Clients → Nouveau client** |
| Autoriser un client à acheter à crédit | Fiche du client, **Modifier**, **Plafond de crédit** (droit spécial) |
| Reprendre une dette du cahier | **Solde de départ** à la création de la fiche, ou colonne **Solde dû** de l'import |
| Savoir qui me doit de l'argent | **Clients**, carte **Créances clients** |
| Savoir qui relancer en priorité | **Clients**, carte **Plafond de crédit dépassé** |
| Comprendre le solde d'un client | Fiche du client, **Historique du solde** |
| Encaisser ce qu'un client doit | Fiche du client, **Encaisser un règlement** |
| Ne plus voir un ancien client | Solde à zéro, puis **Archiver** |
| Ajouter un fournisseur | **Fournisseurs → Nouveau fournisseur** |
| Voir tout ce qu'on a acheté à un fournisseur | Fiche du fournisseur, cadre **Achats** |
| Payer un fournisseur | Fiche du fournisseur, **Régler** |
