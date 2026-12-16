# syntax=docker/dockerfile:1
# =============================================================================
#  Images de mise en ligne (étape 8a) – construites depuis la racine du dépôt.
#  Cibles :
#   - api    : l'API Node, seulement les dépendances de production.
#   - web    : Caddy (HTTPS automatique) qui sert le site compilé et redirige /api vers l'API.
#   - outils : migrations Prisma et création du premier administrateur (usage ponctuel).
#   - sauvegarde : sauvegarde quotidienne de la base, copie extérieure chiffrée, restauration.
#  Utilisation : voir deploy/docker-compose.yml et docs/publication/serveur.md.
# =============================================================================

FROM node:24-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app

# --- Fichiers de dépendances seuls : l'installation reste en cache tant qu'ils ne changent pas.
FROM base AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mobile/package.json apps/mobile/

# --- Compilation : code partagé, client Prisma, API et site.
FROM manifests AS build
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@micka/api..." --filter "@micka/web..."
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/web apps/web
# Seulement pour « prisma generate » : aucune connexion n'est faite à cette étape.
ENV DIRECT_URL=postgresql://build:build@localhost:5432/build
RUN pnpm --filter @micka/shared build \
 && pnpm --filter @micka/api db:generate \
 && pnpm --filter @micka/api build
# Variables lues à la compilation du site (Sentry) : vides = suivi des erreurs désactivé.
ARG VITE_SENTRY_DSN=""
ARG VITE_SENTRY_ENVIRONMENT=""
RUN pnpm --filter @micka/web build

# --- Outils ponctuels (migrations, premier administrateur) : contient Prisma CLI et tsx.
FROM build AS outils
WORKDIR /app/apps/api
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

# --- Dépendances de production de l'API uniquement.
FROM manifests AS api-deps
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "@micka/api..."

# --- Image de l'API.
FROM node:24-slim AS api
ENV NODE_ENV=production \
    PORT=4000
WORKDIR /app
COPY --from=api-deps --chown=node:node /app ./
COPY --from=build --chown=node:node /app/packages/shared/dist packages/shared/dist
COPY --from=build --chown=node:node /app/apps/api/dist apps/api/dist
COPY --chown=node:node apps/api/assets apps/api/assets
USER node
WORKDIR /app/apps/api
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/src/server.js"]

# --- Image du serveur Web (Caddy) avec le site compilé.
FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv

# --- Sauvegardes : pg_dump de la même version que la base (service « db »), rclone pour la copie extérieure.
FROM rclone/rclone:1 AS rclone

FROM postgres:17 AS sauvegarde
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && install -d -o postgres -g postgres -m 700 /sauvegardes
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
COPY --chmod=755 deploy/sauvegarde/sauvegarde.sh /usr/local/bin/sauvegarde
USER postgres
VOLUME /sauvegardes
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 CMD ["sauvegarde", "sante"]
ENTRYPOINT []
CMD ["sauvegarde", "automatique"]
