# Partie 3 : Prestations multiservices

Cette partie concerne les **employés multiservice** (réparation, impression, informatique…) et les personnes qui reçoivent les clients. Elle explique comment enregistrer une demande, la confier à un employé, suivre l'avancement du travail, encaisser les acomptes et le solde, puis remettre le travail au client.

Tout se passe dans le menu **Services**, qui a deux onglets :
- **Prestations** : les demandes des clients et leur suivi ;
- **Catalogue & tarifs** : la liste des services proposés et leurs prix.

---

## 1. La liste des prestations

![Liste des prestations](images/03-prestations.png)

En haut de la page, quatre compteurs donnent l'état du travail :
- **En attente** ;
- **En cours** ;
- **Terminées, à livrer** ;
- **En retard** : la date promise au client est dépassée.

Vous pouvez chercher une prestation par numéro, client, service ou description, et filtrer :
- par **statut** ;
- par **vue** : Non livrées, En retard, Avec un reste dû ;
- par **employé** : **Mes prestations** affiche le travail qui vous est attribué, **Non attribuées** le travail que personne n'a encore pris ;
- par **période** (Du, Au).

Chaque ligne montre :
- le numéro (par exemple PRE-2026-000016) et le service ;
- le client ;
- l'employé ;
- la date promise, en rouge si elle est dépassée ;
- le total et le **reste à payer** ;
- le statut.

Cliquez sur un numéro pour ouvrir la fiche.

---

## 2. Enregistrer la demande d'un client

1. Cliquez sur **Nouvelle prestation**.
2. **Service demandé** : choisissez dans le catalogue. Le prix du catalogue est proposé automatiquement.
3. **Client** : tapez le nom ou le téléphone et choisissez le client. Ce champ est facultatif ; sans client, la prestation est au nom d'un « Client de passage ».
4. **Besoin du client** : décrivez précisément le travail et l'état de l'objet déposé. Par exemple : « Écran Samsung A54 cassé, le tactile ne répond plus, coque fournie ».
5. **Prix convenu** et **Remise** : modifiez-les si un autre prix a été convenu avec le client.
6. **Promise le** : la date à laquelle le travail sera prêt. Passé cette date, la prestation est signalée **en retard**.
7. **Attribuer à** : choisissez l'employé qui fera le travail, ou laissez **Plus tard**.
8. Cliquez sur **Enregistrer**.

![Nouvelle prestation](images/03-nouvelle-prestation.png)

Une **fiche numérotée** est créée et s'ouvre. L'employé choisi reçoit une **notification**. Si personne n'est choisi, ce sont les responsables chargés d'attribuer le travail qui sont prévenus.

> Un client qui paie la prestation **tout de suite à la caisse** n'a pas besoin de cette étape. Le caissier ajoute la prestation dans le panier comme un article (voir la partie 2) ; la fiche est créée automatiquement et marquée « réglée par la facture ».

---

## 3. La fiche d'une prestation

![Fiche d'une prestation](images/03-fiche.png)

La fiche regroupe :
- **Demande** : le besoin du client, le client, l'employé et la date promise ;
- **Historique des statuts** : chaque étape, avec la date, la personne et la note éventuelle ;
- le **prix**, ce qui est **payé** et le **reste à payer** ;
- les **paiements** reçus. L'icône d'imprimante à côté d'un paiement réimprime son reçu.

Les boutons en haut de la fiche dépendent du statut et de vos droits :

| Bouton | Usage |
|---|---|
| **Démarrer**, **Marquer terminé**, **Livrer au client** | Faire avancer le travail |
| **Encaisser** | Encaisser un acompte ou le solde |
| **Attribuer** ou **Réattribuer** | Confier le travail à un employé, ou le confier à un autre |
| **Modifier** | Corriger le besoin, le client, le prix ou la date promise, jusqu'à la livraison |
| **Annuler** | Annuler la demande (le client renonce) |
| **Bon** | Imprimer le bon de prestation à remettre au client |

---

## 4. Encaisser un acompte

Il est conseillé de demander un **acompte** au dépôt, surtout quand il faut acheter une pièce.

1. Sur la fiche, cliquez sur **Encaisser**.
2. Saisissez le **Montant payé** (au plus le reste à payer) et le **mode de paiement**.
3. Pour des espèces, saisissez si vous le voulez le **montant remis par le client** : la monnaie à rendre est calculée.
4. Cliquez sur **Encaisser**. Un **reçu** numéroté peut être imprimé.

![Encaisser un acompte](images/03-acompte.png)

> Il faut une **caisse ouverte** à votre nom pour encaisser (voir la partie 2). Sinon le message « Ouvrez votre caisse pour encaisser » s'affiche.

---

## 5. Faire avancer le travail

Une prestation passe par ces étapes :

**En attente → En cours → Terminé → Livré**

- **Démarrer** : le travail commence. Le statut passe à « En cours ».
- **Remettre en attente** : le travail est bloqué, par exemple en attendant une pièce.
- **Marquer terminé** : le travail est prêt à être remis au client.
- **Reprendre le travail** : un problème est découvert après coup ; la prestation revient « En cours ».
- **Livrer au client** : le client a récupéré son bien. C'est la dernière étape.

À chaque changement, une fenêtre de confirmation s'ouvre. Vous pouvez y ajouter une **note**, qui apparaîtra dans l'historique. Par exemple : « Écran commandé chez le fournisseur ».

![Changer le statut](images/03-changer-statut.png)

> L'employé à qui la prestation est attribuée peut faire avancer **ses** prestations. Il les retrouve avec le filtre **Mes prestations**, sur le Web comme sur le téléphone.

---

## 6. Livrer au client

Cliquez sur **Livrer au client**.

- **La prestation est entièrement payée** : confirmez, c'est terminé.
- **Il reste un solde à payer** : la fenêtre l'indique, et deux choix sont possibles :
  - **Encaisser le solde** : le client paie maintenant le reste, puis vous confirmez la livraison ;
  - **Livrer à crédit** : le reste est ajouté à la **créance du client**, dans la limite de son plafond de crédit. Il le réglera plus tard, comme une vente à crédit (voir « Encaisser un règlement », partie 2).

![Livrer au client](images/03-livraison.png)

La livraison à crédit n'est pas possible pour un **client de passage** ni si vous n'avez pas le droit de vendre à crédit. Dans ces cas, il faut encaisser le solde avant de livrer.

Une fois livrée, la fiche est **figée** : on ne peut plus la modifier ni l'annuler. Seul le bouton **Bon** reste disponible.

![Prestation livrée](images/03-fiche-livree.png)

---

## 7. Le bon de prestation

Le bouton **Bon** ouvre le bon à remettre au client lors du dépôt. Il indique :
- le numéro ;
- la date de dépôt ;
- le client et son téléphone ;
- le travail demandé ;
- la date prévue ;
- le total et ce qui est déjà payé.

Le client le présente au retrait.

Choisissez le format au-dessus du bon :
- **Ticket**, pour l'imprimante thermique, en **58 mm** ou **80 mm** selon votre rouleau ;
- **A4**, avec une zone pour la **signature du client**.

Cliquez ensuite sur **Imprimer**.

![Bon de prestation](images/03-bon.png)

---

## 8. Annuler une prestation

Si le client renonce avant la livraison :

1. Sur la fiche, cliquez sur **Annuler**.
2. Saisissez le **motif** (obligatoire). Par exemple : « le client ne veut plus la réparation ».
3. Si un acompte a été versé, choisissez comment le **rembourser**. Une caisse ouverte est nécessaire.
4. Confirmez.

La fiche reste dans l'historique, marquée « Annulé ».

> Une prestation **vendue à la caisse** ne s'annule pas depuis sa fiche. On annule la vente, ou on fait un retour, depuis la facture (partie 2).

---

## 9. Le catalogue et les tarifs

L'onglet **Catalogue & tarifs** liste les services proposés, avec leur prix et le nombre de prestations déjà faites. Les services sont regroupés en **catégories** (Réparation, Bureautique, Informatique…).

![Catalogue des services](images/03-catalogue.png)

- **Nouveau service** : saisissez le nom, la catégorie, le **tarif** et une description si besoin, puis cliquez sur **Enregistrer**.
- Le **crayon** à côté d'un service permet de modifier son tarif ou de le **désactiver**. Un service désactivé n'est plus proposé, mais son historique est conservé. Cochez **Afficher les services désactivés** pour le retrouver.
- **Ajouter**, dans le cadre **Catégories**, crée une nouvelle catégorie.

![Nouveau service](images/03-nouveau-service.png)

> Changer un tarif ne modifie pas les prestations déjà enregistrées : elles gardent le prix convenu avec le client.

---

## 10. Les prestations sur l'application mobile

L'onglet **Services** de l'application mobile permet :
- de consulter ses prestations, avec un repère **En retard** ;
- d'enregistrer une **nouvelle prestation** ;
- de faire avancer le travail : **Commencer le travail**, **Marquer comme terminée**, **Livrer au client** ;
- d'**encaisser** un acompte ou le solde ;
- d'**attribuer** la prestation à un employé, selon vos droits.

C'est pratique pour le technicien qui travaille loin du comptoir.

---

## En résumé

| Je veux… | Je fais… |
|---|---|
| Enregistrer une demande | **Services → Nouvelle prestation**, puis **Enregistrer** |
| Voir mon travail | Filtre **Mes prestations** |
| Confier le travail | **Attribuer** ou **Réattribuer** sur la fiche |
| Encaisser un acompte | **Encaisser** sur la fiche (caisse ouverte) |
| Commencer, terminer | **Démarrer**, puis **Marquer terminé** |
| Remettre au client | **Livrer au client** : encaisser le solde ou livrer à crédit |
| Donner un justificatif au client | **Bon** (ticket ou A4) |
| Le client renonce | **Annuler**, avec un motif, en remboursant l'acompte |
| Changer un prix du catalogue | **Catalogue & tarifs**, puis le crayon du service |
