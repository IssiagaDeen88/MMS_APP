# Partie 8 : Administration

Cette partie s'adresse à **l'administrateur** de l'application et aux responsables qui gèrent les comptes. Elle explique comment :
- créer les comptes des employés et leur donner les bons droits ;
- organiser les rôles ;
- régler l'application : identité de l'entreprise, factures, règles, modes de paiement, caisses ;
- contrôler qui a fait quoi grâce au journal d'audit.

Trois menus sont concernés : **Utilisateurs & permissions**, **Paramètres** et **Journal d'audit**.

> **L'Administrateur général** a toujours toutes les permissions, y compris celles qui seront ajoutées plus tard. Certaines actions lui sont réservées :
> - attribuer les caisses aux employés ;
> - donner le rôle d'Administrateur général ;
> - modifier le compte d'un autre administrateur.
>
> L'entreprise garde toujours **au moins un Administrateur général actif** : l'application refuse de désactiver, d'archiver ou de retirer son rôle au dernier.

---

## 1. Les utilisateurs

**Utilisateurs & permissions → Utilisateurs** liste les comptes, avec leur rôle, leur statut (**Actif**, **Désactivé**, **Archivé**) et leur dernière connexion. Vous pouvez chercher par nom, identifiant, e-mail ou téléphone, et filtrer par statut ou par rôle.

![Liste des utilisateurs](images/08-utilisateurs.png)

### Créer le compte d'un employé

1. Cliquez sur **Nouvel utilisateur**.
2. Saisissez son **nom complet** et son **identifiant de connexion**, par exemple `fanta.camara`. C'est ce qu'il tapera pour se connecter.
3. Vérifiez l'**agence**. Ajoutez si vous voulez son **e-mail** et son **téléphone**.
4. Cochez son ou ses **rôles**, par exemple **Caissier**.
5. Cliquez sur **Créer l'utilisateur**.

![Nouvel utilisateur](images/08-nouvel-utilisateur.png)

L'application génère un **mot de passe provisoire**. Il ne s'affiche **qu'une seule fois** : notez-le ou copiez-le avec le bouton prévu, puis donnez-le à l'employé en main propre. À sa première connexion, il devra choisir son propre mot de passe (voir la partie 1).

![Mot de passe provisoire](images/08-mot-de-passe-provisoire.png)

> Ne créez jamais un compte partagé par plusieurs personnes. Chaque opération est enregistrée au nom du compte qui l'a faite : un compte par personne, c'est savoir qui a fait quoi.

### La fiche d'un utilisateur

Cliquez sur un nom pour ouvrir sa fiche. Elle a quatre onglets :
- **Informations** : nom, identifiant, agence, e-mail et téléphone, modifiables ;
- **Rôles** : cochez ou décochez ses rôles, puis enregistrez. L'utilisateur cumule les permissions de tous ses rôles. Les changements s'appliquent **dès sa prochaine action**, sans qu'il ait besoin de se reconnecter ;
- **Permissions** : le détail de ce qu'il peut faire, voir plus bas ;
- **Activité** : ses dernières opérations, tirées du journal d'audit.

![Rôles d'un utilisateur](images/08-utilisateur-roles.png)

### Les boutons de la fiche

- **Réinitialiser le mot de passe** : pour un employé qui a oublié son mot de passe ou dont le compte est bloqué après 5 erreurs. Un nouveau mot de passe provisoire s'affiche, une seule fois. L'employé est déconnecté de tous ses appareils et devra choisir un nouveau mot de passe. Le compte est aussi débloqué.
- **Désactiver** : l'employé est **déconnecté immédiatement** de tous ses appareils (Web et téléphone) et ne peut plus se connecter. À faire tout de suite quand un employé quitte l'entreprise, ou en cas de doute. **Réactiver** lui rend l'accès avec son mot de passe actuel.
- **Archiver** : le compte est désactivé et disparaît de la liste. Son historique reste entier : ses ventes et ses opérations gardent son nom. Un compte ne se supprime jamais.

Vous ne pouvez ni désactiver ni archiver votre propre compte. Pour votre mot de passe, utilisez **Changer mon mot de passe** dans votre menu (partie 1).

## 2. Les permissions

Chaque action de l'application demande une **permission**, par exemple « Vendre à crédit », « Valider une dépense » ou « Exporter les rapports ». Certaines sont marquées **Sensible** : elles touchent à l'argent, aux droits ou aux données de l'entreprise. Accordez-les avec prudence.

Certaines permissions ont aussi un **périmètre** :
- **Ses données** : uniquement ses propres opérations, par exemple ses propres ventes ;
- **Son agence** : les opérations de son agence ;
- **Tout** : toutes les opérations du module.

### Ajuster les permissions d'une seule personne

L'onglet **Permissions** de la fiche montre, module par module, chaque permission, ce qu'en disent les rôles, et le **résultat**. Pour une personne en particulier, vous pouvez :
- **accorder** une permission qu'aucun de ses rôles ne donne, par exemple autoriser une caissière de confiance à accorder des remises au-delà du plafond ;
- la **retirer**, même si un rôle la donne : un retrait l'emporte toujours ;
- laisser **Selon les rôles**, le cas normal.

![Permissions d'un utilisateur](images/08-utilisateur-permissions.png)

> Préférez les rôles aux exceptions individuelles. Si plusieurs personnes ont besoin du même réglage, créez plutôt un rôle.

**Pas de prise de pouvoir.** Un responsable qui gère les comptes ne peut accorder que les permissions qu'il possède lui-même, avec un périmètre au plus égal au sien. Seul l'Administrateur général peut tout accorder.

## 3. Les rôles

**Utilisateurs & permissions → Rôles** présente les rôles de l'entreprise, avec leur description, leur nombre de permissions et leur nombre d'utilisateurs. Un rôle regroupe les permissions d'un poste.

![Les rôles](images/08-roles.png)

L'application propose les modèles prévus par le cahier des charges : **Directeur**, **Responsable commercial**, **Gestionnaire de stock**, **Caissier** et **Employé multiservice**. Le rôle **Administrateur général** est un rôle système protégé : il a toutes les permissions, et seule sa description peut être modifiée.

### Créer ou modifier un rôle

1. Cliquez sur **Nouveau rôle**. Partez d'un **modèle** ou de zéro.
2. Donnez-lui un **nom** et une **description**.
3. À gauche, choisissez un **module** (Ventes, Stock, Finances…). À droite, cochez ses permissions et choisissez leur périmètre. Des boutons permettent de tout cocher ou tout décocher dans un module.
4. Cliquez sur **Enregistrer**.

![Un rôle et ses permissions](images/08-role-caissier.png)

Une modification s'applique **immédiatement** à tous les utilisateurs qui ont ce rôle. La liste de ces utilisateurs s'affiche en bas du rôle.

Un rôle peut être **désactivé** : il n'est plus proposé, et ne donne plus ses permissions. Il ne peut être **supprimé** que si aucun utilisateur ne l'a.

## 4. Les paramètres

Le menu **Paramètres** a cinq onglets. Sans le droit de modifier les paramètres, vous pouvez les consulter mais pas les changer.

### Entreprise

- le **logo** : affiché dans le menu, sur les factures, les reçus, les rapports et l'application mobile. Format PNG, JPEG ou WebP, de 500 Ko au maximum ;
- l'**identité de l'entreprise** : nom commercial, raison sociale, NIF, RCCM, téléphone, e-mail et adresse. Ces informations sont imprimées sur les factures et les reçus.

![Paramètres de l'entreprise](images/08-parametres-entreprise.png)

### Factures & numérotation

- **TVA et mentions** : appliquer ou non la TVA, et son taux. Les prix saisis sont alors hors taxe et la TVA est ajoutée sur les factures. Vous réglez aussi le texte imprimé en bas des factures (conditions de paiement, coordonnées bancaires) et en bas des reçus (« Merci de votre visite ! »).
- **Numérotation des documents** : pour chaque type de document (facture, devis, reçu, avoir, bon de commande…), le **préfixe**, le **nombre de chiffres** et la **remise à 1 chaque année**. Un exemple du prochain numéro s'affiche.

Les numéros se suivent **sans trou ni doublon**. Un changement ne touche que les prochains documents : ceux déjà émis gardent leur numéro.

![Factures et numérotation](images/08-parametres-factures.png)

### Règles & seuils

| Réglage | Effet |
|---|---|
| **Plafond de remise par défaut (%)** | Au-delà, la remise doit être autorisée par un responsable (partie 2). |
| **Autoriser le stock négatif** | Désactivé, ce qui est recommandé : on ne peut pas vendre plus que la quantité disponible. |
| **Seuil d'alerte par défaut** | Proposé pour les nouveaux produits. En dessous, le produit passe en « stock faible ». |
| **Seuil de validation des dépenses (GNF)** | Au-delà, une dépense attend la validation d'un responsable (partie 6). |
| **Écart de caisse important (GNF)** | À la clôture, un écart plus grand prévient les administrateurs. |
| **Annulations répétées (par jour)** | À partir de ce nombre de ventes annulées par un même employé dans la journée, les administrateurs sont prévenus. |

Pour les deux derniers réglages, 0 désactive la notification.

![Règles et seuils](images/08-parametres-regles.png)

### Modes de paiement

La liste des modes proposés à l'encaissement, dans l'ordre de la liste : Espèces, Orange Money, MTN MoMo, Virement… Chaque mode a :
- un **nom** ;
- un **type** : espèces, mobile money, virement bancaire, chèque ou autre ;
- l'option **Référence obligatoire** : un numéro de transaction ou de chèque à saisir à chaque paiement, pour contrôle.

Les flèches changent l'ordre. Un mode jamais utilisé peut être **supprimé**. Un mode déjà utilisé se **désactive** seulement, pour garder l'historique.

![Modes de paiement](images/08-parametres-paiements.png)

### Agence & caisses

- **Agence principale** : son nom, son téléphone et son adresse. Cette version gère une seule agence.
- **Caisses** : les points d'encaissement (Caisse 1, Caisse 2…). Vous pouvez en ajouter, les renommer ou les désactiver. Une caisse ne se supprime pas, car elle a un historique de sessions.

![Agence et caisses](images/08-parametres-caisses.png)

### Attribuer une caisse à un employé

Un employé ne peut ouvrir que les caisses qui lui sont **attribuées**. L'Administrateur général peut ouvrir toutes les caisses.

1. Dans **Agence & caisses**, cliquez sur **Employés** sur la ligne de la caisse.
2. Cochez les employés qui pourront l'ouvrir. Une caisse peut avoir plusieurs employés, par exemple l'équipe du matin et celle du soir, et un employé peut avoir plusieurs caisses.
3. Cliquez sur **Enregistrer**.

![Employés d'une caisse](images/08-caisse-employes.png)

Sous chaque caisse, la liste indique **« Employés : … »**, ou « Aucun employé attribué » en orange. L'employé doit aussi avoir la permission **Ouvrir / clôturer une session de caisse**, que donne le rôle Caissier. Un employé qui essaie d'ouvrir une caisse qui ne lui est pas attribuée reçoit le message « La caisse … ne vous est pas attribuée : demandez à l'administrateur ».

## 5. Le journal d'audit

Le **Journal d'audit** enregistre **toutes les opérations importantes** : connexions, ventes, annulations, remises autorisées, ouvertures et clôtures de caisse, mouvements de stock, dépenses, changements de droits, de paramètres, exports… Il ne peut être **ni modifié ni effacé**, par personne, pas même par l'administrateur.

![Journal d'audit](images/08-journal-audit.png)

Vous pouvez :
- **chercher** un numéro de document, un nom ou un motif ;
- filtrer par **période**, par **utilisateur**, par **module** et par **action** ;
- **exporter** le résultat en CSV, avec le droit **Exporter le journal d'audit**.

Cliquez sur une ligne pour voir le détail : qui, quand, depuis quelle adresse IP et quel appareil, et ce qui a changé, **avant** et **après**.

![Détail d'une opération](images/08-audit-detail.png)

> En cas de doute sur une vente annulée, une remise, un écart de caisse ou un changement de prix, le journal d'audit donne la réponse : filtrez sur la période et l'employé concernés.

---

## En résumé

| Je veux… | Je fais… |
|---|---|
| Créer le compte d'un nouvel employé | **Utilisateurs → Nouvel utilisateur**, puis donner le mot de passe provisoire |
| Un employé a oublié son mot de passe | Sa fiche, **Réinitialiser le mot de passe** |
| Un employé quitte l'entreprise | Sa fiche, **Désactiver** (tout de suite), puis **Archiver** |
| Changer ce qu'un poste peut faire | **Rôles**, modifier le rôle |
| Une exception pour une seule personne | Sa fiche, onglet **Permissions** |
| Mettre le logo et le NIF sur les factures | **Paramètres → Entreprise** |
| Changer le format des numéros de facture | **Paramètres → Factures & numérotation** |
| Fixer le plafond de remise ou le seuil des dépenses | **Paramètres → Règles & seuils** |
| Ajouter un mode de paiement | **Paramètres → Modes de paiement** |
| Donner une caisse à un caissier | **Paramètres → Agence & caisses**, bouton **Employés** |
| Savoir qui a fait une opération | **Journal d'audit** |
