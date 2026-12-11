# Partie 6 : Finances

Cette partie s'adresse aux **responsables**, au **directeur** et à toute personne qui suit l'argent de l'entreprise. Les **caissiers** y trouveront comment enregistrer une dépense. Elle explique comment :
- savoir combien d'argent l'entreprise a, en espèces, sur Orange Money, sur MTN MoMo et en banque ;
- retrouver chaque entrée et chaque sortie d'argent ;
- déplacer de l'argent d'un mode à un autre ;
- enregistrer les dépenses et les faire valider.

Tout se passe dans le menu **Finances**, avec les onglets **Trésorerie**, **Journal**, **Dépenses**, **Transferts** et **Catégories de dépenses**. Vous ne voyez que les onglets permis par votre rôle.

> **Aucune somme n'est inventée.** Les soldes sont calculés à partir des opérations elles-mêmes : ventes, règlements, prestations, dépenses, paiements aux fournisseurs, transferts. Il n'existe aucun champ pour taper un solde. Pour rectifier un écart, on enregistre une **correction**, avec son motif et votre nom.
>
> L'application **n'est reliée à aucune banque ni à aucun opérateur** : un paiement Orange Money ou un virement est saisi à la main, avec sa référence. Vérifiez régulièrement que les soldes affichés correspondent à vos relevés.

---

## 1. La trésorerie

L'onglet **Trésorerie** donne, pour chaque mode de paiement, l'argent disponible : tout ce qui est entré, moins tout ce qui est sorti.

![Trésorerie](images/06-tresorerie.png)

En haut, quatre totaux : le **solde total disponible**, le **total reçu**, le **total sorti**, et, si vous choisissez une période, le solde au début de la période.

Chaque carte de mode de paiement montre :
- son **solde** ;
- le **départ**, l'argent **reçu** et l'argent **sorti** ;
- le détail par nature : ventes, règlements clients, prestations, dépenses, règlements fournisseurs, transferts, écarts de caisse… avec le nombre d'opérations ;
- le lien **Journal**, qui ouvre la liste des opérations de ce seul mode.

**Choisir une période.** Les boutons **Aujourd'hui**, **7 jours**, **Ce mois**, **Mois dernier** et **Tout**, ou les deux dates **Du** et **Au**, limitent les chiffres à une période. Les cartes affichent alors le solde au début de la période, ce qui est entré et sorti pendant la période, et le solde à la fin.

### Une sortie ne peut pas dépasser le solde

Une dépense, un paiement à un fournisseur, un transfert ou une correction à la baisse est **refusé** si le mode de paiement n'a pas assez d'argent. Le message indique ce qu'il contient : « Solde insuffisant : « Orange Money » ne contient que … ».

C'est pourquoi il faut saisir le **solde de départ** de chaque mode avant de commencer. Tant qu'il manque, la carte l'indique en orange : « Solde de départ non saisi ».

### Saisir le solde de départ ou une correction

Ce bouton est réservé aux personnes qui ont le droit **Transférer entre modes de paiement**.

1. Cliquez sur **Solde de départ / correction**.
2. Choisissez le **mode de paiement**. Son solde actuel s'affiche en dessous.
3. Choisissez la **nature** :
   - **Solde de départ** : l'argent déjà présent sur ce mode le jour où vous commencez à utiliser l'application, par exemple ce qu'il y a dans le coffre ou sur le compte bancaire. Il ne se saisit **qu'une seule fois** par mode ;
   - **Correction** : pour rectifier un écart constaté, par exemple des frais bancaires ou un oubli. Choisissez le **sens** : entrée (le solde augmente) ou sortie (le solde baisse).
4. Saisissez le **montant** et le **motif**.
5. Cliquez sur **Enregistrer**.

![Correction pour frais bancaires](images/06-correction.png)

Une fois le solde de départ saisi, une nouvelle tentative est refusée : « Le solde de départ … est déjà saisi : faites une correction ».

## 2. Le journal

L'onglet **Journal** liste **toutes les entrées et sorties d'argent**, de la plus récente à la plus ancienne, avec :
- la date ;
- l'opération, avec un lien vers la vente, la prestation, la dépense ou la session de caisse d'origine ;
- le mode de paiement ;
- la personne qui l'a faite ;
- le montant, en vert pour une entrée, en rouge pour une sortie.

![Journal de trésorerie](images/06-journal.png)

Vous pouvez filtrer par **période**, par **mode de paiement**, par **nature** (ventes, dépenses, règlements fournisseurs…) et par **sens** (entrées ou sorties). Les trois totaux en haut, **Entrées**, **Sorties** et **Différence**, suivent les filtres. **Exporter** télécharge le journal filtré au format CSV, qui s'ouvre dans Excel.

> Pour savoir ce qui est entré sur Orange Money ce mois-ci : période **Ce mois**, mode **Orange Money**, sens **Entrées**. Comparez ensuite avec votre relevé Orange Money.

## 3. Déplacer de l'argent d'un mode à un autre

Quand vous retirez de l'argent d'Orange Money pour le mettre en caisse, ou quand vous déposez les espèces à la banque, l'argent change de mode mais le total ne change pas. C'est un **transfert**.

1. Dans **Trésorerie**, cliquez sur **Transfert entre modes**.
2. Choisissez le mode **Depuis**, dont le solde s'affiche, et le mode **Vers**.
3. Saisissez le **montant**.
4. Saisissez la **référence de l'opération**. Elle est obligatoire quand l'un des deux modes est Orange Money, MTN MoMo ou un virement.
5. Ajoutez une **note** si besoin, puis cliquez sur **Transférer**.

![Transfert entre modes](images/06-transfert.png)

Si votre caisse est ouverte, elle est concernée : un retrait Orange Money converti en espèces ajoute ces espèces à votre caisse, et elles seront attendues à la clôture.

L'onglet **Transferts** liste tous les transferts, avec leur référence, leur caisse et leur auteur.

![Liste des transferts](images/06-transferts.png)

**Annuler un transfert.** Le bouton **Annuler**, avec un motif, remet l'argent sur le mode de départ. Le transfert reste visible, marqué « Annulé ». L'annulation est refusée si la caisse concernée est déjà clôturée, ou si le mode d'arrivée n'a plus ce montant.

## 4. Les dépenses

L'onglet **Dépenses** sert à enregistrer les frais de l'entreprise : loyer, électricité, carburant du groupe électrogène, transport, réparations… Chaque dépense reçoit un numéro (DEP-…) et sort de la trésorerie.

### Enregistrer une dépense

1. Cliquez sur **Nouvelle dépense**.
2. Choisissez la **catégorie** et la **date**. La date ne peut pas être dans le futur.
3. Saisissez une **description**, par exemple « gasoil pour le groupe électrogène ».
4. Saisissez le **montant** et choisissez le mode de paiement dans **Payée par**. Pour Orange Money, MTN MoMo ou un virement, la **référence de la transaction** est obligatoire.
5. Joignez si possible un **justificatif** : une photo du reçu (JPEG, PNG, WebP) ou un PDF, de 2 Mo au maximum.
6. Cliquez sur **Enregistrer**.

![Nouvelle dépense](images/06-nouvelle-depense.png)

Si votre caisse est ouverte et que la dépense est payée en **espèces**, l'argent sort de **votre caisse** : il sera déduit des espèces attendues à la clôture.

Sans le droit **Consulter les finances**, la rubrique Finances ne montre que l'onglet **Dépenses**, et seulement **vos** dépenses.

### Le seuil de validation

L'administrateur fixe un **seuil de validation des dépenses** dans **Paramètres → Règles & seuils**, par exemple 500 000 GNF.

- **Jusqu'au seuil**, la dépense est **payée aussitôt**.
- **Au-delà du seuil**, elle est enregistrée **« À valider »** : aucun argent ne sort tant qu'un responsable ne l'a pas validée.

![Dépense en attente de validation](images/06-depense-a-valider.png)

Une personne qui a elle-même le droit de valider les dépenses n'a pas besoin de validation : ses dépenses sont payées aussitôt. Un seuil à 0 supprime la validation pour tout le monde.

### Valider ou rejeter une dépense

Les responsables qui ont le droit **Valider une dépense** sont prévenus par une **notification**. Le nombre de dépenses en attente s'affiche aussi sur l'onglet **Dépenses** et dans les alertes du tableau de bord.

![Dépenses en attente](images/06-depenses.png)

1. Cliquez sur la carte **En attente de validation**, ou choisissez l'état **À valider**.
2. Ouvrez la dépense. Vérifiez la description, le montant et le justificatif.
3. Choisissez :
   - **Valider et payer** : l'argent sort du mode choisi, et de votre caisse si vous en avez une ouverte et que la dépense est en espèces ;
   - **Rejeter** : saisissez le motif, par exemple « pas prévu au budget ». La dépense ne sera pas payée, et la personne qui l'a saisie voit le motif.

![Valider une dépense](images/06-valider-depense.png)

La fiche garde la trace de qui a saisi la dépense, de qui l'a validée ou rejetée, quand, et pourquoi.

### Joindre un justificatif plus tard

Ouvrez la dépense et cliquez sur **Joindre**, ou **Remplacer** s'il y en a déjà un. C'est possible tant que la dépense n'est ni rejetée ni annulée, pour son auteur et pour les responsables. Un clic sur le nom du fichier l'ouvre.

### Annuler une dépense

Une dépense ne se supprime jamais : elle s'**annule**, avec un motif, et reste visible, marquée « Annulée ».
- Une dépense **à valider** peut être annulée par son auteur ou par un responsable.
- Une dépense **payée** ne peut être annulée que par un responsable, et seulement tant que la caisse d'où l'argent est sorti est ouverte. L'argent revient alors sur son mode de paiement.

### Les catégories de dépenses

L'onglet **Catégories de dépenses**, réservé aux responsables qui valident les dépenses, permet de :
- **ajouter** une catégorie ;
- la **renommer** avec le crayon ;
- la **désactiver**. Elle n'est plus proposée, mais ses dépenses restent visibles. Elle peut être réactivée.

![Catégories de dépenses](images/06-categories.png)

## 5. Les dépenses sur le téléphone

Dans l'application mobile, l'onglet **Compte** contient une carte **Dépenses** :
- **Nouvelle dépense** : catégorie, montant, mode de paiement (Espèces par défaut), description et date (aujourd'hui, hier ou avant-hier). Les mêmes règles s'appliquent : payée aussitôt jusqu'au seuil, à valider au-delà ;
- **Voir mes dépenses**, ou **Voir et valider les dépenses** pour un responsable, qui peut alors valider ou rejeter depuis son téléphone.

Une dépense ne s'enregistre qu'**avec une connexion Internet**.

<!-- Captures mobiles à ajouter (prises sur le téléphone) : 06-mobile-nouvelle-depense.png, 06-mobile-valider.png -->

---

## En résumé

| Je veux… | Je fais… |
|---|---|
| Savoir combien j'ai, mode par mode | **Finances → Trésorerie** |
| Démarrer avec l'argent déjà en caisse ou en banque | **Solde de départ / correction**, nature **Solde de départ** (une fois par mode) |
| Rectifier des frais bancaires | **Solde de départ / correction**, nature **Correction**, sens **Sortie** |
| Retirer de l'argent d'Orange Money vers la caisse | **Transfert entre modes** |
| Voir toutes les entrées et sorties | **Finances → Journal**, avec les filtres |
| Payer une facture d'électricité | **Dépenses → Nouvelle dépense** |
| Valider une grosse dépense | **Dépenses**, carte **En attente de validation**, puis **Valider et payer** |
| Corriger une dépense saisie en double | Ouvrir la dépense, **Annuler la dépense** |
| Classer les dépenses autrement | **Catégories de dépenses** |
