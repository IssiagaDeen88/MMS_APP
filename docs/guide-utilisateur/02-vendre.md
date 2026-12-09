# Partie 2 : Vendre

Cette partie s'adresse aux **caissiers** et aux **commerciaux**. Elle suit une journée de caisse dans l'ordre : ouvrir sa caisse, servir les clients, encaisser, gérer les crédits, les retours et les devis, puis clôturer.

Tout se passe dans le menu **Ventes**. Ses onglets sont **Caisse**, **Historique**, **Devis**, **Sessions de caisse** et **Paniers abandonnés**. Seuls les onglets permis par vos droits s'affichent.

> Les montants sont toujours en **francs guinéens (GNF)**, sans centimes. L'application n'est reliée à aucun service de paiement : pour Orange Money, MTN MoMo, un virement ou un chèque, vous **constatez** le paiement (le client vous montre la confirmation) puis vous le saisissez.

---

## 1. Ouvrir sa caisse

Avant la première vente de la journée, il faut ouvrir une **session de caisse**. Toutes vos ventes y sont rattachées jusqu'à la clôture.

1. Allez dans **Ventes → Caisse**.
2. Choisissez votre caisse (par exemple « Caisse 2 »). Seules les caisses que l'administrateur vous a attribuées apparaissent.
3. Dans **Fond de caisse (espèces)**, saisissez l'argent présent dans le tiroir avant la première vente. Mettez **0** s'il n'y en a pas.
4. Cliquez sur **Ouvrir la caisse**.

![Ouvrir la caisse](images/02-ouvrir-caisse.png)

Une fois la caisse ouverte, un bandeau rappelle en haut de l'écran :
- le nom de la caisse ;
- l'heure d'ouverture ;
- le nombre de ventes de la session ;
- le total encaissé.

> **Une caisse = une personne à la fois.** Si une caisse est déjà ouverte par un collègue, elle est marquée « Ouverte par… » et vous ne pouvez pas la prendre.
>
> **Clôture automatique à 23 h 55.** Une session oubliée le soir se ferme toute seule à 23 h 55. Entre 23 h 55 et minuit, on ne peut pas ouvrir de caisse.

Messages possibles :
- « Aucune caisse ne vous est attribuée » : demandez à l'administrateur de vous en attribuer une.
- « Aucune session de caisse ouverte à votre nom » : vous n'avez pas le droit d'ouvrir une caisse. Demandez à un responsable de l'ouvrir ou de vous donner ce droit.

---

## 2. Remplir le panier

![La caisse](images/02-caisse.png)

L'écran de caisse a deux parties : **à gauche, la recherche d'articles** et **à droite, le panier**.

### Ajouter un article ou une prestation

- **Avec une douchette** (lecteur de code-barres) : scannez l'article. Il s'ajoute directement au panier.
- **Au clavier** : tapez une partie du nom ou de la référence, puis cliquez sur l'article voulu. Si un seul article correspond, **Entrée** l'ajoute directement.

![Recherche d'un article](images/02-recherche-article.png)

Chaque article affiche son prix et son stock. Si vous demandez plus que le stock disponible, le panier affiche « Stock insuffisant sur au moins une ligne » et l'encaissement est bloqué jusqu'à ce que vous réduisiez la quantité, sauf si l'entreprise autorise la vente en stock négatif. Les **prestations** (réparation, impression…) s'ajoutent de la même façon et sont marquées « Prestation ».

### Modifier les lignes

![Le panier](images/02-panier.png)

Sur chaque ligne du panier, vous pouvez :
- changer la quantité avec **−** et **+**, ou taper directement la quantité (avec décimales pour les articles au kilo ou au litre) ;
- **Remise** : accorder une remise sur cette ligne ;
- 🗑 : retirer la ligne.

Si vous en avez le droit, cliquez sur le prix unitaire pour le **modifier** ; **Prix de la fiche** remet le prix normal.

### Choisir le client

Par défaut, la vente est faite au **client comptoir**, c'est-à-dire un client non identifié. Pour une facture au nom d'un client, ou pour une vente à crédit, cliquez sur **Client comptoir (choisir un client…)**, tapez son nom ou son téléphone et choisissez-le. **Nouveau** permet de créer un client sans quitter la caisse.

### Accorder une remise

- **Sur une ligne** : bouton **Remise** de la ligne.
- **Sur tout le panier** : **Ajouter une remise sur le total**, sous le sous-total.

Choisissez **En %** ou **En GNF**, saisissez la valeur, puis cliquez sur **Appliquer**. Le montant de la remise et le nouveau prix s'affichent avant de valider.

![Remise sur une ligne](images/02-remise.png)

**Plafond de remise.** Chaque entreprise fixe un plafond, par exemple 10 %. Au-delà, l'encaissement est bloqué et le message « Remise de … % : au-delà du plafond » apparaît :

![Remise au-delà du plafond](images/02-remise-plafond.png)

Cliquez sur **Faire autoriser par un responsable**. Le responsable saisit lui-même **son identifiant et son mot de passe** sur votre écran, puis clique sur **Autoriser la remise**. Son nom est enregistré avec la vente : « Remise autorisée par … ».

![Autorisation d'un responsable](images/02-autorisation-responsable.png)

> Seuls les comptes qui ont le droit d'accorder des remises au-delà du plafond peuvent autoriser. Un responsable sans ce droit reçoit le message « … n'a pas le droit d'accorder une remise au-delà du plafond ».

---

## 3. Encaisser

Cliquez sur le grand bouton **Encaisser** (le total à payer y est rappelé).

### Paiement comptant

Le paiement en **Espèces** est proposé pour le montant total.

- **Espèces** : dans **Montant remis par le client**, saisissez le billet reçu, ou touchez une suggestion (**Compte juste**, 290 000 GNF, 300 000 GNF…). La **monnaie à rendre** est calculée.
- **Autre mode** (Orange Money, MTN MoMo, virement, chèque) : changez le mode dans la liste. Saisissez la **référence de la transaction** quand elle est demandée.
- **Plusieurs modes** : **Ajouter un mode de paiement**. Par exemple 200 000 GNF en espèces et le reste en Orange Money. Le récapitulatif montre le total payé et le reste à payer.

Cliquez sur **Valider la vente**.

![Encaissement](images/02-encaissement.png)

La vente est enregistrée avec un **numéro de facture** (par exemple FAC-2026-000195). L'écran rappelle en grand la **monnaie à rendre**.

![Vente enregistrée](images/02-vente-enregistree.png)

- **Ticket** imprime un ticket de caisse sur l'imprimante thermique ;
- **Facture A4** imprime une facture complète. Choisissez « Enregistrer en PDF » dans la fenêtre d'impression pour l'envoyer au client ;
- **Nouvelle vente** vide l'écran pour le client suivant.

> Si vous n'avez pas le droit d'encaisser (certains commerciaux), le panier affiche « Vous n'avez pas le droit d'encaisser : un caissier doit valider la vente ». Préparez le panier ; un caissier l'encaissera.

### Vente à crédit

Pour un client qui ne paie pas tout de suite :

1. Choisissez le **client** dans le panier. Le crédit est impossible pour un client comptoir.
2. Cliquez sur **Encaisser**, puis sur **Vente à crédit**.
3. Si le client verse quelque chose maintenant, saisissez cet **acompte**. Mettez **0** s'il ne verse rien.
4. Vérifiez le récapitulatif :
   - **Reste → devient créance** : le montant que le client vous devra ;
   - **Nouvelle créance** : tout ce qu'il devra au total ;
   - **Crédit disponible après** : ce qu'il pourra encore prendre à crédit.
5. Cliquez sur **Valider la vente à crédit**.

![Vente à crédit](images/02-vente-credit.png)

La vente à crédit est refusée, avec un message qui en donne la raison, dans quatre cas :
- vous n'avez pas le droit de vendre à crédit ;
- le client n'a **pas de plafond de crédit** (à fixer dans sa fiche client) ;
- le client a déjà atteint son plafond ;
- le reste dû dépasserait son crédit disponible. Dans ce cas, augmentez l'acompte.

---

## 4. Paniers en attente, abandons et devis

### Servir un autre client sans perdre le panier

Un client a oublié son argent ou va chercher un autre article ? Cliquez sur **Attente**. Le panier est mis de côté, sous forme d'une étiquette « En attente · montant » en haut du panier, et un panier vide s'ouvre pour le client suivant. Cliquez sur l'étiquette pour **reprendre** le panier.

![Paniers en attente](images/02-paniers-en-attente.png)

**Nouveau panier** fait la même chose : il met le panier actuel en attente et en ouvre un nouveau.

### Vider ou abandonner

- **Vider** retire toutes les lignes, mais garde le panier ouvert.
- **Abandon** sert quand le client ne prend rien. Le panier est conservé pour contrôle dans **Ventes → Paniers abandonnés**, et un panier vide s'ouvre.

### Faire un devis

Pour un client qui veut un prix avant de décider :

1. Remplissez le panier comme pour une vente, de préférence avec le client choisi.
2. Cliquez sur **Devis**.
3. Indiquez la **durée de validité**. Elle est de 30 jours par défaut et peut aller de 1 à 365 jours. Ajoutez une note si besoin, par exemple « livraison incluse ».
4. Cliquez sur **Enregistrer le devis**, puis imprimez-le en A4. Le panier est vidé pour le client suivant.

Un devis n'a **aucun effet sur le stock ni sur la caisse**.

![Enregistrer en devis](images/02-devis.png)

Les devis se retrouvent dans **Ventes → Devis**. Vous pouvez les filtrer : Valables, Expirés, Transformés en vente, Refusés.

![Liste des devis](images/02-devis-liste.png)

Ouvrez un devis pour :
- **Transformer en vente** : le devis est chargé dans la caisse **aux prix du devis**. Il ne reste qu'à encaisser.
- **Marquer comme refusé**, si le client n'en veut pas.

Un devis **expiré** ne peut plus être transformé, car ses prix ne sont plus garantis. Refaites un devis aux prix du jour.

---

## 5. Retrouver une vente, encaisser une dette, retour, annulation

### L'historique des ventes

**Ventes → Historique** liste toutes les ventes. Vous pouvez chercher par numéro de facture ou par client, choisir une période (**Du**, **Au**) et filtrer par paiement (Payées, Payées en partie, Non payées). Cliquez sur un numéro de facture pour ouvrir la vente.

![Historique des ventes](images/02-historique.png)

La fiche d'une vente montre :
- les articles ;
- le total, ce qui a été encaissé et le **reste dû** ;
- le client ;
- les paiements.

Les boutons **Ticket** et **Facture A4** permettent de réimprimer.

![Fiche d'une vente](images/02-facture.png)

### Encaisser le règlement d'une dette (créance client)

Quand un client vient payer tout ou partie de ce qu'il doit :

1. Ouvrez la vente à crédit. Vous pouvez la retrouver par la recherche globale avec le nom du client, ou dans l'historique.
2. Cliquez sur **Encaisser un règlement**.
3. Saisissez le **Montant réglé**, le **mode de paiement**, et éventuellement le montant remis pour calculer la monnaie.
4. Cliquez sur **Encaisser**. Un reçu peut être imprimé, en ticket ou en A4.

![Encaisser un règlement](images/02-reglement.png)

La créance du client baisse d'autant. Si le client a plusieurs factures impayées, le règlement **solde d'abord les plus anciennes**. Il faut une caisse ouverte pour encaisser un règlement.

### Retour d'articles (avoir)

Un client rapporte un article :

1. Ouvrez la vente, puis cliquez sur **Retour / avoir**.
2. Indiquez la **quantité retournée** pour chaque article concerné. **Remettre en stock** est coché par défaut ; décochez-le pour un article abîmé qui ne peut pas être revendu.
3. Saisissez le **motif** (obligatoire).
4. Vérifiez le montant de l'avoir :
   - si la vente était payée, choisissez comment **rembourser** le client (une caisse ouverte est nécessaire) ;
   - si elle était à crédit, le montant est **déduit de ce que le client doit**.
5. Cliquez sur **Enregistrer le retour**. Un **avoir numéroté** est créé.

![Retour d'articles](images/02-retour.png)

### Annuler une vente (erreur de saisie)

**Annuler** sert à corriger une erreur, par exemple une mauvaise quantité. La vente reste dans l'historique, marquée « Annulée » :
- les articles reviennent en stock ;
- les paiements sont annulés : rendez l'argent au client ;
- la créance éventuelle du client baisse.

Saisissez le **motif** (obligatoire), puis confirmez.

![Annuler une vente](images/02-annulation.png)

L'annulation n'est possible que **tant que la session de caisse de la vente est ouverte**, et si aucun règlement n'a été encaissé depuis. Après la clôture, faites un **retour**.

> Les boutons **Retour / avoir** et **Annuler** n'apparaissent que si vous en avez le droit.

---

## 6. Clôturer sa caisse

En fin de service :

1. Dans **Ventes → Caisse**, cliquez sur **Clôturer la caisse** (en haut à droite du bandeau).
2. Pour **chaque mode de paiement**, comptez ce que vous avez réellement :
   - les espèces du tiroir ;
   - le solde affiché sur le téléphone Orange Money ou MTN MoMo ;
   - les chèques reçus ;
   - etc.

   Saisissez chaque montant dans **Montant constaté**. Mettez 0 s'il n'y a rien.
3. L'application compare chaque montant avec ce qui était **attendu** : le fond de caisse plus ce qui a été encaissé, moins les sorties. Elle affiche **Juste**, ou l'écart en rouge.
4. En cas d'**écart**, l'**explication est obligatoire**. Par exemple : « Billet de 5 000 GNF rendu en trop à un client ».
5. Cliquez sur **Clôturer la caisse**.

![Clôture de la caisse](images/02-cloture.png)

Après la clôture :
- **Sans écart**, la session est validée directement.
- **Avec un écart**, la session reste « Écart à valider » jusqu'à ce que l'administrateur l'examine et la valide dans **Ventes → Sessions de caisse**.

> **Session clôturée automatiquement à 23 h 55** : personne n'a compté l'argent. Elle apparaît « Clôture auto · à compter » dans **Sessions de caisse**. L'administrateur saisit alors les montants constatés.

La page **Ventes → Sessions de caisse** liste toutes les sessions. On peut les filtrer : Ouvertes, À compter ou écart à valider, Validées. Le détail d'une session donne, pour chaque mode de paiement :
- le fond de caisse ;
- les montants encaissés ;
- les sorties et les transferts ;
- le montant attendu, le montant constaté et l'écart.

---

## 7. Vendre avec l'application mobile

L'onglet **Ventes** de l'application mobile permet de vendre de la même façon :

1. **Ouvrez la caisse** si ce n'est pas fait : choisissez la caisse et saisissez le fond de caisse.
2. Ajoutez les articles avec **Chercher un article**, ou avec **Scanner un code-barres** grâce à l'appareil photo du téléphone.
3. Choisissez le client si besoin (**Touchez pour choisir le client**), et accordez les remises comme sur le Web, y compris l'autorisation d'un responsable au-delà du plafond.
4. Touchez **Encaisser**, saisissez les paiements, puis **Valider la vente**. L'écran « Vente enregistrée » rappelle la monnaie à rendre.

Le panier est le même sur le Web et sur le téléphone pour un même utilisateur. Rien n'est perdu si l'application se ferme.

**Sans connexion Internet**, l'écran devient « Caisse hors connexion ». Vous pouvez continuer à vendre : les ventes sont gardées sur le téléphone et envoyées automatiquement au retour de la connexion. Vous pouvez suivre cet envoi dans **Compte → Opérations hors ligne**.

> La **clôture de la caisse** se fait sur la plateforme Web.

---

## En résumé

| Je veux… | Je fais… |
|---|---|
| Commencer ma journée | **Ventes → Caisse**, choisir la caisse, saisir le fond, **Ouvrir la caisse** |
| Ajouter un article | Scanner, ou taper le nom puis cliquer (ou **Entrée**) |
| Faire une remise | **Remise** sur la ligne, ou **Ajouter une remise sur le total** |
| Remise au-delà du plafond | **Faire autoriser par un responsable** : il saisit ses identifiants |
| Encaisser | **Encaisser**, saisir le montant remis, **Valider la vente** |
| Vendre à crédit | Choisir le client, **Encaisser**, **Vente à crédit**, acompte éventuel |
| Servir un autre client | **Attente**, puis reprendre le panier en touchant son étiquette |
| Faire un devis | Remplir le panier, **Devis**, **Enregistrer le devis** |
| Encaisser une dette | Ouvrir la vente, **Encaisser un règlement** |
| Reprendre un article | Ouvrir la vente, **Retour / avoir** |
| Corriger une erreur de vente | Ouvrir la vente, **Annuler** (caisse encore ouverte) |
| Finir ma journée | **Clôturer la caisse**, saisir les montants constatés, expliquer les écarts |
