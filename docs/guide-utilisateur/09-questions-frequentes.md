# Partie 9 : Questions fréquentes et dépannage

Cette partie s'adresse à **tous les utilisateurs**. Elle répond aux questions les plus courantes et explique quoi faire face aux messages que l'application peut afficher. Dans la plupart des cas, le message dit déjà ce qu'il faut faire. Lisez-le jusqu'au bout avant d'appeler un responsable.

---

## 1. Connexion et compte

**J'ai oublié mon mot de passe.**
Demandez à l'administrateur de le réinitialiser. Il vous donnera un mot de passe provisoire, et vous en choisirez un nouveau à la connexion (partie 1).

**« Trop de tentatives incorrectes : compte bloqué pendant 15 minutes ».**
Après 5 mots de passe faux de suite, le compte se bloque pendant 15 minutes. Attendez, ou demandez à l'administrateur de réinitialiser votre mot de passe : cela débloque aussi le compte.

**« Trop de tentatives de connexion. Réessayez dans quelques minutes. »**
Trop d'essais de connexion ont été faits depuis cet ordinateur ou ce réseau. Attendez un quart d'heure avant de réessayer.

**J'ai été déconnecté tout seul.**
Sur la plateforme Web, la déconnexion est automatique après 30 minutes sans activité (partie 1). Un administrateur a aussi pu désactiver votre compte ou réinitialiser votre mot de passe : dans ce cas, renseignez-vous auprès de lui.

**Un menu décrit dans ce guide n'apparaît pas chez moi.**
Votre rôle ne vous y donne pas accès. Demandez à l'administrateur s'il pense que vous en avez besoin (partie 8).

**« Vous n'avez pas l'autorisation d'effectuer cette action. »**
L'action demande une permission que vous n'avez pas. Un responsable peut la faire à votre place, ou l'administrateur peut vous l'accorder.

## 2. Caisse et ventes

**« La caisse … ne vous est pas attribuée : demandez à l'administrateur. »**
Seuls les employés attribués à une caisse peuvent l'ouvrir. L'administrateur vous l'attribue dans **Paramètres → Agence & caisses** (partie 8).

**« La caisse … est déjà ouverte par … »**
Une caisse ne peut être ouverte que par une personne à la fois. Demandez à votre collègue de la clôturer, ou utilisez une autre caisse.

**Je ne peux pas encaisser : on me demande d'ouvrir une caisse.**
Ventes, règlements de clients et soldes de prestations demandent une **session de caisse ouverte**, pour que l'argent soit compté à la clôture (partie 2).

**« Remise … au-delà du plafond ».**
Faites autoriser la remise par un responsable, avec le bouton **Faire autoriser par un responsable** : il saisit ses identifiants sur votre poste (partie 2).

**La vente à crédit est refusée.**
Le message donne la raison :
- le client n'a pas de plafond de crédit ;
- son plafond est atteint ;
- le reste dû dépasse son crédit disponible : demandez un acompte plus élevé ;
- vous n'avez pas le droit de vendre à crédit.

Le plafond se règle dans la fiche du client (partie 5).

**« Stock insuffisant ».**
L'application ne vend pas plus que ce qui est en stock. Vérifiez la quantité réelle. Si le stock affiché est faux, un gestionnaire de stock le **corrige** (partie 4) avant la vente.

**Je me suis trompé dans une vente déjà encaissée.**
Une vente ne se modifie pas et ne se supprime pas. Selon le cas :
- **retour** d'un ou plusieurs articles, avec un avoir ;
- **annulation** de la vente entière, avec un motif, si vous en avez le droit.

Les deux sont décrits dans la partie 2.

**Il y a un écart à la clôture de la caisse.**
Recomptez d'abord. Si l'écart est réel, saisissez le montant constaté et expliquez l'écart : un responsable le validera. Un écart important prévient automatiquement les administrateurs (parties 2 et 8).

## 3. Stock, achats et finances

**Le stock affiché ne correspond pas à l'étagère.**
Pour un produit, utilisez **Corriger** dans sa fiche. Pour un rayon entier, faites un **inventaire** (partie 4). Le motif de la correction reste dans l'historique.

**Je ne trouve pas un produit à la caisse.**
Il est peut-être archivé, ou il n'a pas le code-barres que vous scannez. Cherchez-le par son nom dans **Produits & stocks** et vérifiez sa fiche.

**« Solde insuffisant : « … » ne contient que … »**
Une dépense, un paiement à un fournisseur ou un transfert ne peut pas sortir plus d'argent que ce qu'il y a sur ce mode de paiement. Vérifiez le solde dans **Finances → Trésorerie**. Si le solde de départ n'a jamais été saisi, faites-le d'abord (partie 6).

**Ma dépense est « À valider ».**
Elle dépasse le seuil fixé par l'administrateur : elle attend qu'un responsable la valide. Aucun argent n'est sorti en attendant (partie 6).

**Les chiffres d'un rapport me paraissent faux.**
Vérifiez d'abord la **période** et les filtres en haut du rapport : par défaut, un rapport couvre les 30 derniers jours (partie 7).

## 4. Le téléphone sans connexion

L'application mobile continue de fonctionner sans Internet, avec la **copie** du catalogue, des clients et des services gardée sur le téléphone. En haut de l'écran, un bandeau indique que vous êtes hors connexion.

**Ce qui marche sans connexion :**
- consulter les produits et leur stock, d'après la dernière copie ;
- **vendre** au comptant, si votre caisse est déjà ouverte ;
- **enregistrer une prestation**.

Ces opérations sont mises en attente et **partent toutes seules** au retour du réseau. Le serveur revérifie alors tout (prix, stock, caisse) et attribue le numéro de facture.

**Ce qui demande une connexion :**
- ouvrir ou clôturer une caisse ;
- vendre à crédit, ou payer avec plusieurs modes à la fois ;
- faire autoriser une remise au-delà du plafond ;
- consulter les clients, encaisser le règlement d'un client, enregistrer une dépense.

**« Ce téléphone n'a pas encore de copie du catalogue… »**
Le téléphone doit avoir été connecté au réseau au moins une fois avec votre compte pour préparer sa copie. Connectez-vous à Internet, attendez la fin de la préparation, puis vous pourrez travailler hors connexion.

**« Aucune caisse ouverte sur ce téléphone : une caisse ne s'ouvre pas sans réseau. »**
Ouvrez votre caisse dès que la connexion revient. Conseil : ouvrez-la le matin, quand le réseau est bon.

**Suivre l'envoi des opérations.**
**Compte → Opérations hors ligne** liste ce qui attend, ce qui est parti et ce qui a été **refusé**. Le bouton **Envoyer maintenant** relance l'envoi dès que le réseau est là.

**Une opération est « Refusée ».**
Au retour du réseau, le serveur a refusé l'opération, et le motif est affiché : par exemple, le prix a changé ou le stock était épuisé. Vous avez deux choix :
- **Renvoyer**, après avoir corrigé la cause, par exemple en rouvrant une caisse ;
- **Supprimer**, seulement si la vente a été réglée autrement, par exemple refaite en ligne. Une opération supprimée ne sera **jamais** enregistrée.

> Une opération appartient au compte qui l'a faite. Si vous vous déconnectez avec des opérations en attente, elles restent sur le téléphone et partiront à votre prochaine connexion. Ne désinstallez pas l'application tant que des opérations attendent : elles seraient perdues.

## 5. Quand appeler qui ?

| Situation | À qui s'adresser |
|---|---|
| Mot de passe oublié, compte bloqué, menu manquant | **L'administrateur** de l'application |
| Remise au-delà du plafond, écart de caisse, dépense à valider | **Un responsable** (directeur, responsable commercial) |
| Stock faux, produit introuvable | **Le gestionnaire de stock** |
| Message d'erreur inattendu qui revient, application inaccessible pour tout le monde | **Le développeur**, avec une capture d'écran du message, l'heure et ce que vous faisiez |

> Les données de l'entreprise ne s'effacent jamais depuis l'application : il n'existe aucun bouton pour « tout remettre à zéro ». Si une remise à zéro est vraiment nécessaire, elle se fait avec le développeur.
