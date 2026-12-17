# Mise en ligne du site et de l'API sur un serveur

Ce guide décrit l'installation d'un environnement (**recette** ou **production**) sur un serveur Linux. Une fois en ligne, le **site s'ouvre dans un navigateur**, sans rien installer. L'**application Android** se prépare ensuite, car elle a besoin de l'adresse de l'API en ligne : [android-apk.md](android-apk.md).

Chaque environnement a son propre serveur (ou au moins son propre dossier), son nom de domaine, sa base de données et sa clé secrète.

## Architecture

```
Navigateur / application mobile
        │  HTTPS (443)
        ▼
┌──────────────── Serveur (Docker Compose) ────────────────┐
│  web : Caddy                                             │
│   - certificat HTTPS automatique (Let's Encrypt)         │
│   - sert le site compilé                                 │
│   - /api/v1/*  ─────────►  api : Node.js (port 4000)     │
│                                    │                     │
│                                    ▼                     │
│  sauvegarde (chaque jour)  ──►  db : PostgreSQL 17       │
└───────┬──────────────────────────────────────────────────┘
        │  copie chiffrée
        ▼
Stockage S3 chez un autre fournisseur
```

- L'API tourne **en permanence** : elle ferme automatiquement les caisses, envoie les notifications et fait le ménage chaque jour. Pas d'hébergement « serverless » ni d'offre qui met le serveur en veille.
- Le site et l'API partagent la **même adresse** (`https://<domaine>` et `https://<domaine>/api/v1`). L'application mobile utilise la même API.
- La base n'est joignable que par l'API et les sauvegardes : aucun port n'est ouvert vers l'extérieur.
- Toutes les données, images et justificatifs compris, sont dans la base (volume `db_data`). Choix expliqué dans la décision [0005](../decisions/0005-base-sur-le-serveur.md).

| Fichier | Rôle |
|---|---|
| `Dockerfile` | Construit les images `api`, `web` (Caddy + site), `outils` (migrations, premier administrateur) et `sauvegarde` |
| `.dockerignore` | Exclut des images les secrets, `node_modules`, l'application mobile… |
| `deploy/docker-compose.yml` | Lance les services |
| `deploy/Caddyfile` | HTTPS, en-têtes de sécurité, cache du site, redirection de `/api` |
| `deploy/sauvegarde/sauvegarde.sh` | Sauvegarde quotidienne, copie extérieure, vérification et restauration |
| `deploy/reinitialiser.sh` | Réinitialisation des données (développeur uniquement) |
| `deploy/.env.example` | Modèle des réglages (à copier en `deploy/.env` sur le serveur) |

## 1. Ce qu'il faut avant de commencer

Tous les comptes sont ouverts **au nom de l'entreprise** (adresse e-mail de l'entreprise).

- **Serveur** : VPS Linux (Ubuntu 24.04 LTS), 2 processeurs, 4 Go de mémoire, 40 Go de disque, situé en Europe.
- **Stockage des sauvegardes** : un espace (« bucket ») **privé** compatible S3, chez un **autre fournisseur** que le serveur, avec une clé d'accès limitée à cet espace (lecture, écriture, suppression).
- **Nom de domaine** : un enregistrement DNS `A` (et `AAAA` si IPv6) vers l'adresse IP du serveur, par exemple `recette.exemple.com` puis `app.exemple.com`. Choisir tout de suite le domaine **définitif** de production : il est inscrit dans l'application Android.

Le serveur, le domaine et le stockage des sauvegardes entraînent des **frais récurrents**, selon les fournisseurs choisis. Noter leurs dates de renouvellement : un domaine expiré coupe le site et l'application.

Avant la mise en production, compléter le contact (e-mail et téléphone) de la page publique `/confidentialite`, dans `apps/web/src/pages/privacy-page.tsx`.

## 2. Préparer le serveur (une seule fois)

```bash
# Mises à jour et pare-feu : seuls SSH, HTTP et HTTPS sont ouverts.
sudo apt update && sudo apt upgrade -y
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp
sudo ufw enable

# Docker (dépôt officiel).
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # puis se déconnecter / reconnecter

# Code de l'application.
git clone https://github.com/IssiagaDeen88/MMS_APP.git micka
cd micka/deploy
cp .env.example .env
chmod 600 .env
nano .env   # remplir toutes les valeurs (voir les commentaires du fichier)
```

Points importants dans `deploy/.env` :
- `DOMAIN` et `WEB_ORIGIN` désignent la même adresse (`recette.exemple.com` et `https://recette.exemple.com`).
- `JWT_SECRET`, `DB_PASSWORD` et `SAUVEGARDE_MOT_DE_PASSE` sont **différents** pour chaque environnement.
- `DB_PASSWORD` ne contient que des lettres et des chiffres, et se choisit avant la première installation.
- En production, la base est **vide** : ne jamais y lancer `db:seed-demo` (le script refuse d'ailleurs de s'exécuter en production).

## 3. Première installation

Vérifier d'abord que le domaine pointe vers le serveur : `getent hosts <domaine>` doit afficher son adresse IP. Sinon, attendre : Let's Encrypt limite le nombre d'essais de certificat.

Depuis le dossier `deploy/` :

```bash
# 1. Construire les images (quelques minutes la première fois).
docker compose --profile outils build

# 2. Démarrer la base et créer les tables (migrations Prisma).
docker compose run --rm outils

# 3. Créer le premier administrateur (questions posées à l'écran, mot de passe masqué).
docker compose run --rm outils pnpm admin:create-first

# 4. Démarrer le site, l'API et les sauvegardes.
docker compose up -d

# 5. Vérifier.
docker compose ps                          # db, api et sauvegarde : healthy
curl https://<domaine>/api/v1/health       # "status":"ok","database":"ok"

# 6. Première sauvegarde, copie extérieure et essai de restauration.
docker compose exec sauvegarde sauvegarde maintenant
docker compose exec sauvegarde sauvegarde verifier
```

Le certificat HTTPS est obtenu automatiquement au premier accès (le domaine doit déjà pointer vers le serveur et les ports 80/443 être ouverts). En cas d'échec, la raison est dans `docker compose logs web`.

Ouvrir enfin `https://<domaine>` dans un navigateur et se connecter avec le premier administrateur. Il crée les comptes des employés (**Utilisateurs & permissions → Utilisateurs**) et leur donne l'adresse du site.

## 4. Mettre à jour l'application

Comparer d'abord `deploy/.env.example` avec `deploy/.env` : une nouvelle version peut demander un nouveau réglage.

```bash
cd ~/micka
git pull
cd deploy
docker compose --profile outils build
docker compose exec sauvegarde sauvegarde maintenant   # sauvegarde avant toute modification
docker compose run --rm outils             # nouvelles migrations éventuelles (sans effet s'il n'y en a pas)
docker compose up -d                       # remplace les conteneurs modifiés
docker compose ps                          # db, api et sauvegarde : healthy
docker image prune -f                      # supprime les anciennes images
```

Pendant le remplacement de l'API, le service est coupé quelques secondes. L'application mobile garde ses ventes hors ligne et les envoie ensuite.

Le site est à jour dès que la page est rechargée. L'application Android, elle, demande un nouvel APK quand son propre code change : [android-apk.md](android-apk.md#6-distribuer-une-mise-à-jour).

> **Recette d'abord.** Une mise à jour est installée et vérifiée en recette avant la production.

## 5. Surveillance et dépannage

| Besoin | Commande |
|---|---|
| État des services | `docker compose ps` |
| Journal de l'API | `docker compose logs -f api` |
| Journal du serveur Web | `docker compose logs -f web` |
| Journal des sauvegardes | `docker compose logs sauvegarde` |
| Redémarrer l'API | `docker compose restart api` |
| État de l'API et de la base | `curl https://<domaine>/api/v1/health` |

- Les journaux sont limités à 5 fichiers de 10 Mo par service.
- Les erreurs sont aussi envoyées à Sentry si `SENTRY_DSN` (API) et `VITE_SENTRY_DSN` (site) sont renseignés. Après un changement de `VITE_SENTRY_*`, reconstruire le site : `docker compose build web && docker compose up -d web`.
- Si l'API refuse de démarrer, son journal indique la variable de `deploy/.env` manquante ou invalide (le nom seulement, jamais la valeur).

## 6. Sauvegardes

> **Ne jamais lancer `docker compose down -v` en production** : l'option `-v` supprime la base **et** les sauvegardes du serveur.

Le service `sauvegarde` copie toute la base chaque jour à 00 h 15 (après la clôture automatique des caisses de 23 h 55) :
1. la sauvegarde est créée et relue sur le serveur ;
2. elle est **chiffrée**, puis envoyée vers le stockage extérieur ;
3. les sauvegardes de plus de 30 jours sont supprimées, seulement après une sauvegarde réussie.

Après un échec ou un arrêt du serveur, un nouvel essai a lieu toutes les 5 minutes. En cas de perte totale du serveur, on perd au plus ce qui a été saisi depuis la dernière sauvegarde, soit **une journée**.

**À garder hors du serveur**, dans le coffre de mots de passe de l'entreprise : une copie de `deploy/.env`. Sans `SAUVEGARDE_MOT_DE_PASSE`, les copies extérieures sont définitivement illisibles.

| Besoin | Commande |
|---|---|
| Sauvegarder maintenant | `docker compose exec sauvegarde sauvegarde maintenant` |
| Voir les sauvegardes | `docker compose exec sauvegarde sauvegarde liste` |
| Vérifier la dernière (sans toucher à la base) | `docker compose exec sauvegarde sauvegarde verifier` |

**Contrôles.** Aucune alerte n'est envoyée en cas d'échec :
- **chaque semaine**, `docker compose ps` doit indiquer `sauvegarde : healthy` (dernière sauvegarde et dernier envoi de moins de 26 heures) ;
- **avant l'ouverture, puis chaque mois**, lancer `sauvegarde verifier` : la sauvegarde est restaurée dans une base d'essai, son contenu est compté, puis la base d'essai est supprimée.

### Restaurer une sauvegarde

```bash
docker compose stop api
docker compose exec sauvegarde sauvegarde liste
docker compose exec sauvegarde sauvegarde restaurer micka-AAAA-MM-JJ_HHMMSS.dump
docker compose run --rm outils             # migrations plus récentes que la sauvegarde, s'il y en a
docker compose up -d
```

Une confirmation est demandée. La base actuelle est d'abord sauvegardée, puis **renommée** (`micka_ancienne_…`), jamais supprimée. Une fois le résultat contrôlé, libérer la place :

```bash
docker compose exec db psql -U micka -d postgres -c 'DROP DATABASE "micka_ancienne_AAAAMMJJHHMMSS"'
```

### Serveur perdu

Préparer un nouveau serveur (section 2) avec le `deploy/.env` gardé dans le coffre, construire les images, lancer `docker compose up -d db sauvegarde`, puis suivre « Restaurer une sauvegarde » : le fichier est repris de la copie extérieure. Faire enfin pointer le domaine vers le nouveau serveur.

## 7. Réinitialiser les données

> **Réservé au développeur**, avec l'**accord écrit** de l'entreprise. L'application n'a volontairement aucun bouton pour cela.

Avant : chaque téléphone ouvre l'application avec Internet et envoie ses ventes hors ligne. Une vente envoyée après la réinitialisation apparaîtrait dans les nouvelles données.

```bash
cd ~/micka/deploy
./reinitialiser.sh
```

Le script arrête l'API, fait une sauvegarde (copie extérieure comprise), pose les questions, demande de taper le nom de l'entreprise, efface, puis redémarre l'API. Si la sauvegarde échoue ou si le nom est faux, rien n'est effacé.

| Commande | Effacé | Conservé |
|---|---|---|
| `./reinitialiser.sh --garder-fiches` | Ventes, devis, prestations, achats, stock, caisse, trésorerie, dépenses, soldes, notifications, journal d'audit | Entreprise, réglages, utilisateurs, rôles, caisses, catégories, produits, services, clients, fournisseurs |
| `./reinitialiser.sh --effacer produits,clients` | Les opérations, et les fiches citées (`produits`, `services`, `clients`, `fournisseurs`) | Le reste |
| `./reinitialiser.sh --tout` | Toute la base | Rien : le script demande de recréer le premier administrateur |

Ensuite :
- tous les utilisateurs se reconnectent ;
- les factures et autres documents repartent du numéro 1 ;
- l'administrateur saisit les soldes de départ de la trésorerie, le stock de départ et les dettes éventuelles des clients et fournisseurs ;
- le journal d'audit contient une ligne « Réinitialisation des données », avec le nom de la sauvegarde (sauf avec `--tout`).

**Garder la sauvegarde.** Elle contient les seules traces des anciennes données et serait supprimée après 30 jours. La copier hors du dossier des sauvegardes si l'entreprise doit les conserver :

```bash
docker compose cp sauvegarde:/sauvegardes/micka-AAAA-MM-JJ_HHMMSS.dump ~/
```

Ce fichier n'est pas chiffré : le ranger en lieu sûr. Pour revenir en arrière, voir « Restaurer une sauvegarde » (section 6).

## 8. Essai sur un poste de développement

Avec Docker Desktop, depuis `deploy/` : créer un `.env` avec `DOMAIN=localhost`, `WEB_ORIGIN=https://localhost`, un `DB_PASSWORD` et un `JWT_SECRET` d'essai, puis suivre l'étape 3. Le navigateur affiche un avertissement de certificat (certificat local de Caddy) : c'est normal.
