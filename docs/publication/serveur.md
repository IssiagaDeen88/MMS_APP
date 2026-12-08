# Mise en ligne du site et de l'API sur un serveur

Ce guide décrit l'installation d'un environnement (**recette** ou **production**) sur un serveur Linux.
Chaque environnement a son propre serveur (ou au moins son propre dossier), son nom de domaine, sa base de données et sa clé secrète.

## Architecture

```
Navigateur / application mobile
        │  HTTPS (443)
        ▼
┌──────────────── Serveur (Docker Compose) ────────────────┐
│  web : Caddy                                              │
│   - certificat HTTPS automatique (Let's Encrypt)          │
│   - sert le site compilé                                  │
│   - /api/v1/*  ──────────────►  api : Node.js (port 4000)    │
└───────────────────────────────────────┬──────────────────┘
                                        │ TLS
                                        ▼
                         Neon (PostgreSQL, région Francfort)
```

- L'API tourne **en permanence** : elle ferme automatiquement les caisses, envoie les notifications et fait le ménage chaque jour. Pas d'hébergement « serverless » ni d'offre qui met le serveur en veille.
- Le site et l'API partagent la **même adresse** (`https://<domaine>` et `https://<domaine>/api/v1`).
- Aucun fichier n'est stocké sur le serveur : tout est dans la base. Seuls les certificats HTTPS sont conservés (volume `caddy_data`).

| Fichier | Rôle |
|---|---|
| `Dockerfile` | Construit les images `api`, `web` (Caddy + site) et `outils` (migrations, premier administrateur) |
| `.dockerignore` | Exclut des images les secrets, `node_modules`, l'application mobile… |
| `deploy/docker-compose.yml` | Lance les services |
| `deploy/Caddyfile` | HTTPS, en-têtes de sécurité, cache du site, redirection de `/api` |
| `deploy/.env.example` | Modèle des réglages (à copier en `deploy/.env` sur le serveur) |

## 1. Ce qu'il faut avant de commencer

Tous les comptes sont ouverts **au nom de l'entreprise** (adresse e-mail de l'entreprise).

- **Serveur** : VPS Linux (Ubuntu 24.04 LTS), 2 processeurs, 4 Go de mémoire, 40 Go de disque, situé en Europe.
- **Base Neon** : offre payante (sauvegardes et restauration à une date donnée), région `eu-central-1` (Francfort). Un projet ou une branche **vide** par environnement.
- **Nom de domaine** : un enregistrement DNS `A` (et `AAAA` si IPv6) vers l'adresse IP du serveur, par exemple `recette.exemple.com` puis `app.exemple.com`.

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
- `JWT_SECRET` est **différente** pour chaque environnement.
- En production, la base est **vide** : ne jamais y lancer `db:seed-demo` (le script refuse d'ailleurs de s'exécuter en production).

## 3. Première installation

Depuis le dossier `deploy/` :

```bash
# 1. Construire les images (quelques minutes la première fois).
docker compose --profile outils build

# 2. Créer les tables (migrations Prisma).
docker compose run --rm outils

# 3. Créer le premier administrateur (questions posées à l'écran, mot de passe masqué).
docker compose run --rm outils pnpm admin:create-first

# 4. Démarrer le site et l'API.
docker compose up -d

# 5. Vérifier.
docker compose ps                          # api : healthy
curl https://recette.exemple.com/api/v1/health
```

Le certificat HTTPS est obtenu automatiquement au premier accès (le domaine doit déjà pointer vers le serveur et les ports 80/443 être ouverts).

## 4. Mettre à jour l'application

```bash
cd ~/micka
git pull
cd deploy
docker compose --profile outils build
docker compose run --rm outils             # nouvelles migrations éventuelles (sans effet s'il n'y en a pas)
docker compose up -d                       # remplace les conteneurs modifiés
docker image prune -f                      # supprime les anciennes images
```

Pendant le remplacement de l'API, le service est coupé quelques secondes. L'application mobile garde ses ventes hors ligne et les envoie ensuite.

> **Recette d'abord.** Une mise à jour est installée et vérifiée en recette avant la production.

## 5. Surveillance et dépannage

| Besoin | Commande |
|---|---|
| État des services | `docker compose ps` |
| Journal de l'API | `docker compose logs -f api` |
| Journal du serveur Web | `docker compose logs -f web` |
| Redémarrer l'API | `docker compose restart api` |
| État de l'API et de la base | `curl https://<domaine>/api/v1/health` |

- Les journaux sont limités à 5 fichiers de 10 Mo par service.
- Les erreurs sont aussi envoyées à Sentry si `SENTRY_DSN` (API) et `VITE_SENTRY_DSN` (site) sont renseignés. Après un changement de `VITE_SENTRY_*`, reconstruire le site : `docker compose build web && docker compose up -d web`.
- Si l'API refuse de démarrer, son journal indique la variable de `deploy/.env` manquante ou invalide (le nom seulement, jamais la valeur).

## 6. Sauvegardes

- **Base de données** : assurées par Neon (restauration à une date et une heure données, selon l'offre). Tester une restauration sur une branche Neon avant la mise en production.
- **Serveur** : rien d'autre à sauvegarder que `deploy/.env` (à garder aussi dans un coffre de mots de passe de l'entreprise). Le serveur peut être reconstruit à partir de ce guide.

## 7. Essai sur un poste de développement

Avec Docker Desktop, depuis `deploy/` : créer un `.env` avec `DOMAIN=localhost`, `WEB_ORIGIN=https://localhost`, une base de **développement**, puis suivre l'étape 3. Le navigateur affiche un avertissement de certificat (certificat local de Caddy) : c'est normal.
