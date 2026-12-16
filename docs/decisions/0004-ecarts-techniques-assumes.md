# 0004 – Écarts techniques assumés par rapport au cahier des charges

- **Date :** 8 décembre 2026
- **Statut :** Accepté (base de production : remplacé par [0005](0005-base-sur-le-serveur.md))
- **Référence :** Cahier des charges V1.3, sections 2.2 (pile technologique), 2.3 (hébergement) et 8.3 (performances)

## Contexte

Le cahier des charges V1.3 cite trois éléments d'infrastructure que la V1 n'utilise pas :
- une file de tâches **BullMQ + Redis** ;
- un **stockage objet** (S3 ou équivalent) pour les fichiers ;
- un **hébergeur statique** pour le site Web.

Il fixe aussi une hypothèse de dimensionnement : **jusqu'à 30 utilisateurs et 1 000 opérations par jour** (section 8.3).

Le bilan de conformité du 8 décembre 2026 a relevé ces écarts. Les fonctions qui en dépendent sont bien présentes : tâches automatiques, rapports, images, justificatifs, site. Seule la technique employée diffère. Cette note explique pourquoi ces choix sont conservés, et à quel moment il faudra les revoir.

## Décisions

### 1. Pas de BullMQ ni de Redis : tâches automatiques dans l'API, rapports produits à la demande

| Besoin | Réalisation dans la V1 |
|---|---|
| Clôture automatique des caisses (chaque jour à 23 h 55, heure de Conakry) | Minuterie dans l'API, toutes les minutes. Chaque session est verrouillée en base avant d'être clôturée, ce qui empêche toute double clôture. |
| Envoi des notifications push | Minuterie dans l'API, toutes les 30 secondes, plus un envoi immédiat après chaque notification |
| Nettoyage des anciennes notifications | Une fois par jour |
| Alertes de stock, validations, activité inhabituelle | Créées dans la même transaction que l'opération qui les déclenche : pas de file d'attente |
| Rapports PDF et Excel | Produits à la demande, limités à **5 000 lignes** par rapport (au-delà, l'utilisateur est invité à réduire la période) |

**Raisons :**
- Au volume prévu, aucun rapport ne demande un traitement long : quelques centaines d'opérations par jour donnent des rapports de quelques secondes au plus.
- Redis serait un service de plus à héberger, sécuriser, surveiller et payer, sans gain visible pour les utilisateurs.
- Les tâches automatiques ne perdent rien en cas de redémarrage : leur état est en base et elles reprennent au démarrage suivant.

**Condition :** l'API tourne en **une seule instance**, ce que prévoit le guide [serveur.md](../publication/serveur.md).

**À revoir si :**
- l'API doit tourner en plusieurs instances : il faudrait alors empêcher les envois push en double ;
- un rapport courant dépasse environ 10 secondes ;
- le volume dépasse nettement 1 000 opérations par jour.

Dans ces cas, la file de tâches prévue au cahier des charges (BullMQ + Redis) devient la solution.

### 2. Images et justificatifs stockés dans la base de données, pas dans un stockage objet

| Fichier | Limite | Préparation |
|---|---|---|
| Logo de l'entreprise | 500 Ko | PNG, JPEG ou WebP |
| Image d'un produit | 300 Ko | Réduite dans le navigateur avant l'envoi |
| Justificatif d'une dépense (photo ou PDF) | 2 Mo | — |

**Raisons :**
- **Une seule sauvegarde** : les fichiers sont sauvegardés et restaurés avec les données auxquelles ils se rattachent. Il ne peut pas y avoir de produit dont l'image a disparu, ni d'image sans produit.
- **Le serveur ne garde aucun fichier** : il peut être remplacé ou reconstruit sans rien perdre (voir [serveur.md](../publication/serveur.md)).
- **Aucun compte ni service supplémentaire** à ouvrir et à payer au nom de l'entreprise.
- Au volume prévu, l'espace occupé reste faible : quelques centaines de produits à 300 Ko au plus, et des justificatifs facultatifs.

**À revoir si :**
- le volume des fichiers dépasse environ **1 Go** ;
- des fichiers plus lourds sont demandés (vidéos, documents numérisés de plusieurs pages).

Dans ces cas, les fichiers seraient déplacés vers un stockage objet en région Europe. La base ne garderait que leur adresse, et les pages qui affichent les images n'auraient pas à changer.

### 3. Site servi par le serveur de l'API (Caddy), pas par un hébergeur statique

Le site compilé est servi par **Caddy**, sur le même serveur et à la même adresse que l'API (`https://<domaine>` et `https://<domaine>/api/v1`). Ce choix a été validé à l'étape 8a.

**Raisons :**
- **Même adresse pour le site et l'API** : le cookie de session reste limité à ce domaine (`SameSite=Strict`), sans réglages entre domaines (CORS, cookies tiers).
- **HTTPS automatique** et en-têtes de sécurité gérés au même endroit.
- **Un seul fournisseur** à gérer et à payer. Le site ne pèse que quelques Mo, et ses fichiers sont mis en cache longtemps par les navigateurs.

**À revoir si :** les utilisateurs se trouvent loin du serveur et l'affichage du site devient lent. Le site pourrait alors être placé derrière un réseau de diffusion (CDN) sans modifier l'application.

## Conséquences

- L'hébergement se limite à un serveur (API et site) et à une base PostgreSQL managée (Neon). Les sauvegardes de la base couvrent toutes les données, fichiers compris.
- Ces trois écarts ne changent rien aux fonctions décrites dans le cahier des charges. Ils seront présentés au client pendant la recette.
- Les seuils « À revoir si » font partie du suivi après la mise en production. Les journaux de l'API et Sentry permettent de repérer des rapports lents ou une base qui grossit.
