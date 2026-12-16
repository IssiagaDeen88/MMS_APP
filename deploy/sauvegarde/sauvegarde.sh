#!/usr/bin/env bash
# =============================================================================
#  Sauvegardes de la base (service « sauvegarde » de deploy/docker-compose.yml).
#  Mode d'emploi : docs/publication/serveur.md, section 6.
#
#   sauvegarde automatique              une sauvegarde par jour (commande du service)
#   sauvegarde maintenant               une sauvegarde tout de suite
#   sauvegarde liste                    les sauvegardes du serveur et de la copie extérieure
#   sauvegarde verifier [FICHIER]       restaure dans une base d'essai, puis la supprime
#   sauvegarde restaurer FICHIER        remplace la base (API arrêtée, confirmation demandée)
#   sauvegarde sante                    contrôle de santé du conteneur
#
#  Connexion : PGHOST, PGUSER, PGPASSWORD, PGDATABASE (variables standard de PostgreSQL).
# =============================================================================
set -euo pipefail
umask 077

DOSSIER="${SAUVEGARDE_DOSSIER:-/sauvegardes}"
JOURS="${SAUVEGARDE_JOURS:-30}"
HEURE="${SAUVEGARDE_HEURE:-00:15}"
BASE="${PGDATABASE:?PGDATABASE manquant}"
BASE_ESSAI="${BASE}_verification"
MOTIF="${BASE}-*.dump"

info() { echo "$(date -u +%FT%TZ) $*"; }
erreur() { echo "$(date -u +%FT%TZ) ERREUR : $*" >&2; }
sql() { psql -X -q -v ON_ERROR_STOP=1 -At "$@"; }

[[ "$JOURS" =~ ^[1-9][0-9]*$ ]] || { erreur "SAUVEGARDE_JOURS doit être un nombre de jours (au moins 1)."; exit 1; }
[[ "$HEURE" =~ ^([01][0-9]|2[0-3]):[0-5][0-9]$ ]] || { erreur "SAUVEGARDE_HEURE doit être au format HH:MM."; exit 1; }

# --- Copie extérieure : stockage compatible S3, fichiers chiffrés avant l'envoi (rclone crypt). ---
DISTANT=""
if [ -n "${SAUVEGARDE_S3_BUCKET:-}" ]; then
  for v in SAUVEGARDE_S3_ENDPOINT SAUVEGARDE_S3_CLE_ACCES SAUVEGARDE_S3_CLE_SECRETE SAUVEGARDE_MOT_DE_PASSE; do
    [ -n "${!v:-}" ] || { erreur "$v manquant dans deploy/.env (copie extérieure)."; exit 1; }
  done
  export RCLONE_CONFIG="${RCLONE_CONFIG:-/tmp/rclone.conf}"
  [ -e "$RCLONE_CONFIG" ] || : > "$RCLONE_CONFIG"
  export RCLONE_CONFIG_S3_TYPE=s3 RCLONE_CONFIG_S3_PROVIDER=Other RCLONE_CONFIG_S3_NO_CHECK_BUCKET=true
  export RCLONE_CONFIG_S3_ENDPOINT="$SAUVEGARDE_S3_ENDPOINT" RCLONE_CONFIG_S3_REGION="${SAUVEGARDE_S3_REGION:-auto}"
  export RCLONE_CONFIG_S3_ACCESS_KEY_ID="$SAUVEGARDE_S3_CLE_ACCES" RCLONE_CONFIG_S3_SECRET_ACCESS_KEY="$SAUVEGARDE_S3_CLE_SECRETE"
  export RCLONE_CONFIG_CHIFFRE_TYPE=crypt RCLONE_CONFIG_CHIFFRE_REMOTE="s3:$SAUVEGARDE_S3_BUCKET"
  export RCLONE_CONFIG_CHIFFRE_FILENAME_ENCRYPTION=off RCLONE_CONFIG_CHIFFRE_DIRECTORY_NAME_ENCRYPTION=false
  RCLONE_CONFIG_CHIFFRE_PASSWORD="$(printf '%s\n' "$SAUVEGARDE_MOT_DE_PASSE" | rclone obscure -)"
  export RCLONE_CONFIG_CHIFFRE_PASSWORD
  DISTANT="chiffre:"
fi

# --- Sauvegarde locale : écrite sous un nom provisoire, relue, puis renommée. ---
# Les « return 1 » sont nécessaires : « set -e » est sans effet dans une fonction appelée par un « if ».
creer() {
  local fichier
  fichier="$DOSSIER/${BASE}-$(date -u +%Y-%m-%d_%H%M%S)${1:-}.dump"
  rm -f "${DOSSIER:?}"/*.partiel
  pg_dump --format=custom --no-owner --no-privileges --file="$fichier.partiel" || return 1
  pg_restore --list "$fichier.partiel" > /dev/null || return 1
  mv "$fichier.partiel" "$fichier" || return 1
  date +%s > "$DOSSIER/.derniere-sauvegarde" || return 1
  info "Sauvegarde créée : ${fichier##*/} ($(du -h "$fichier" | cut -f1))"
  # Ménage seulement après une sauvegarde réussie : une panne prolongée n'efface jamais les anciennes.
  find "$DOSSIER" -maxdepth 1 -name "$MOTIF" -mtime "+$JOURS" -delete
}

# Envoie toutes les sauvegardes absentes de la copie extérieure (rattrape aussi une panne réseau).
envoyer() {
  [ -n "$DISTANT" ] || { info "Attention : copie extérieure non configurée, la sauvegarde reste sur ce serveur."; return 0; }
  rclone copy "$DOSSIER" "$DISTANT" --include "/$MOTIF" --max-depth 1 || return 1
  date +%s > "$DOSSIER/.dernier-envoi" || return 1
  info "Copie extérieure à jour."
  rclone delete "$DISTANT" --include "/$MOTIF" --max-depth 1 --min-age "$((JOURS + 1))d" || return 1
}

lire() { cat "$DOSSIER/$1" 2> /dev/null || echo 0; }

automatique() {
  trap 'exit 0' TERM INT
  info "Sauvegarde chaque jour à $HEURE (UTC, heure de Conakry), gardée $JOURS jours."
  local prevue maintenant
  while true; do
    maintenant="$(date +%s)"
    prevue="$(date -u -d "$(date -u +%F) $HEURE" +%s)"
    [ "$maintenant" -ge "$prevue" ] || prevue=$((prevue - 86400))
    # Dernière échéance manquée (serveur arrêté, échec) : rattrapée ici, nouvel essai toutes les 5 minutes.
    if [ "$(lire .derniere-sauvegarde)" -lt "$prevue" ]; then
      if creer; then
        [ -n "$DISTANT" ] || envoyer
      else
        erreur "sauvegarde impossible, nouvel essai dans 5 minutes."
      fi
    fi
    if [ -n "$DISTANT" ] && [ "$(lire .dernier-envoi)" -lt "$(lire .derniere-sauvegarde)" ]; then
      envoyer || erreur "copie extérieure impossible, nouvel essai dans 5 minutes."
    fi
    sleep 300 &
    wait $! || true
  done
}

liste() {
  echo "Sur ce serveur :"
  find "$DOSSIER" -maxdepth 1 -name "$MOTIF" -printf '  %f  %s octets\n' | sort
  if [ -n "$DISTANT" ]; then
    echo "Copie extérieure :"
    rclone lsf "$DISTANT" --include "/$MOTIF" --max-depth 1 --format ps --separator '  ' | sed 's/^/  /; s/$/ octets/' | sort
  else
    echo "Copie extérieure : non configurée"
  fi
}

# Chemin local d'une sauvegarde ; si elle n'est plus sur le serveur, elle est reprise de la copie extérieure.
obtenir() {
  local nom="$1"
  [[ "$nom" == "$BASE"-*.dump && "$nom" != */* ]] || { erreur "nom de sauvegarde invalide : $nom (voir « sauvegarde liste »)."; return 1; }
  if [ ! -f "$DOSSIER/$nom" ]; then
    [ -n "$DISTANT" ] || { erreur "sauvegarde introuvable : $nom"; return 1; }
    rclone copyto "$DISTANT$nom" "$DOSSIER/$nom" >&2 || { erreur "sauvegarde introuvable : $nom"; return 1; }
    info "Sauvegarde reprise de la copie extérieure : $nom" >&2
  fi
  echo "$DOSSIER/$nom"
}

# charger FICHIER BASE : base recréée vide, puis remplie ; toute erreur arrête l'opération.
charger() {
  sql -d postgres -c "DROP DATABASE IF EXISTS \"$2\"" -c "CREATE DATABASE \"$2\" TEMPLATE template0"
  pg_restore --exit-on-error --no-owner --no-privileges --dbname="$2" "$1"
}

resume() {
  sql -d "$1" -F ' : ' -c "SELECT 'Utilisateurs', count(*) FROM users
    UNION ALL SELECT 'Ventes', count(*) FROM sales
    UNION ALL SELECT 'Mouvements d''argent', count(*) FROM money_movements" | sed 's/^/  /'
}

verifier() {
  local nom="${1:-}" fichier
  [ -n "$nom" ] || nom="$(find "$DOSSIER" -maxdepth 1 -name "$MOTIF" -printf '%f\n' | sort | tail -n 1)"
  [ -n "$nom" ] || { erreur "aucune sauvegarde sur ce serveur."; exit 1; }
  fichier="$(obtenir "$nom")"
  trap 'sql -d postgres -c "DROP DATABASE IF EXISTS \"$BASE_ESSAI\"" || true' EXIT
  charger "$fichier" "$BASE_ESSAI"
  echo "Contenu de $nom :"
  resume "$BASE_ESSAI"
  info "Sauvegarde restaurable : $nom"
}

restaurer() {
  local nom="${1:-}" fichier ancienne reponse=""
  [ -n "$nom" ] || { erreur "indiquez la sauvegarde à restaurer (voir « sauvegarde liste »)."; exit 1; }
  if [ "$(sql -d postgres -c "SELECT count(*) FROM pg_stat_activity WHERE datname = '$BASE' AND backend_type = 'client backend'")" != 0 ]; then
    erreur "la base est utilisée. Arrêtez d'abord l'API : docker compose stop api"
    exit 1
  fi
  fichier="$(obtenir "$nom")"
  echo "La base « $BASE » va être remplacée par la sauvegarde $nom."
  echo "Tout ce qui a été saisi depuis cette sauvegarde ne sera plus visible dans l'application."
  read -r -p "Tapez RESTAURER pour continuer : " reponse || true
  [ "$reponse" = "RESTAURER" ] || { echo "Abandon : rien n'a été modifié."; exit 1; }

  creer "-avant-restauration"
  charger "$fichier" "${BASE}_restauration"
  # L'ancienne base n'est pas supprimée : elle est renommée, pour pouvoir revenir en arrière.
  ancienne="${BASE}_ancienne_$(date -u +%Y%m%d%H%M%S)"
  sql -d postgres --single-transaction \
    -c "ALTER DATABASE \"$BASE\" RENAME TO \"$ancienne\"" \
    -c "ALTER DATABASE \"${BASE}_restauration\" RENAME TO \"$BASE\""
  resume "$BASE"
  info "Base restaurée. L'ancienne base est conservée sous le nom $ancienne."
  echo "Redémarrez l'API : docker compose up -d"
}

# En bonne santé : dernière sauvegarde (et dernier envoi, si configuré) de moins de 26 heures.
sante() {
  local limite=$(($(date +%s) - 26 * 3600))
  [ "$(lire .derniere-sauvegarde)" -ge "$limite" ] || { echo "pas de sauvegarde récente"; exit 1; }
  [ -z "$DISTANT" ] || [ "$(lire .dernier-envoi)" -ge "$limite" ] || { echo "pas de copie extérieure récente"; exit 1; }
}

case "${1:-}" in
  automatique) automatique ;;
  maintenant) creer && envoyer ;;
  liste) liste ;;
  verifier) verifier "${2:-}" ;;
  restaurer) restaurer "${2:-}" ;;
  sante) sante ;;
  *) echo "Utilisation : sauvegarde automatique | maintenant | liste | verifier [FICHIER] | restaurer FICHIER | sante" >&2; exit 2 ;;
esac
