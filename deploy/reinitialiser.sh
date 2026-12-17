#!/usr/bin/env bash
# =============================================================================
#  Réinitialisation des données de l'entreprise, depuis le serveur uniquement.
#  Mode d'emploi : docs/publication/serveur.md, section 7.
#
#   ./reinitialiser.sh                                   questions posées à l'écran
#   ./reinitialiser.sh --garder-fiches                   opérations seulement
#   ./reinitialiser.sh --effacer produits,clients        opérations et ces fiches
#   ./reinitialiser.sh --tout                            toute la base, comptes compris
#
#  Déroulement : arrêt de l'API, sauvegarde, confirmation, effacement, redémarrage de l'API.
#  Si la sauvegarde échoue, rien n'est effacé.
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")"

echo "Avant de continuer : chaque téléphone doit avoir envoyé ses ventes hors ligne."
echo "Une vente envoyée après la réinitialisation apparaîtrait dans les nouvelles données."
echo

# L'API est redémarrée dans tous les cas : réussite, refus ou erreur.
trap 'echo "Redémarrage de l'\''API…"; docker compose up -d --wait api' EXIT
docker compose stop api

docker compose exec -T sauvegarde sauvegarde maintenant
NOM="$(docker compose exec -T sauvegarde sh -c 'ls /sauvegardes' | grep '\.dump$' | sort | tail -n 1)"
[ -n "$NOM" ] || { echo "Sauvegarde introuvable : rien n'a été effacé." >&2; exit 1; }

docker compose run --rm -e SAUVEGARDE_AVANT="$NOM" outils pnpm donnees:reinitialiser "$@"

# Réinitialisation totale : plus aucun compte, le premier administrateur est à recréer.
if [ "$(docker compose exec -T db psql -U micka -d micka -Atc 'SELECT count(*) FROM companies')" = 0 ]; then
  docker compose run --rm outils pnpm admin:create-first ||
    echo "Administrateur non créé. À refaire : docker compose run --rm outils pnpm admin:create-first" >&2
fi

echo "Pour revenir en arrière : sauvegarde $NOM (section 6 du guide)."
