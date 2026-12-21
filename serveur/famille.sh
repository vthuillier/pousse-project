#!/usr/bin/env bash
# Gère les comptes des familles du serveur Pousse.
#
#   sudo ./famille.sh ajouter martin          crée le compte et affiche ses identifiants
#   sudo ./famille.sh lister                  comptes et place occupée
#   sudo ./famille.sh mot-de-passe martin     nouveau mot de passe (à ressaisir dans l'app)
#   sudo ./famille.sh promouvoir martin       rend cette famille administratrice (invitations depuis l'app)
#   sudo ./famille.sh retirer martin          coupe l'accès ; les fichiers chiffrés restent sur le disque
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=_commun.sh
source ./_commun.sh

[[ -f .env ]] || echouer "Serveur pas encore installé : lancer d'abord ./install.sh"
verifier_docker

redemarrer() {
  docker compose restart webdav >/dev/null
  attendre_serveur "$(adresse_publique)" || echouer "Le serveur ne redémarre pas : docker compose logs webdav"
}

case "${1:-}" in
  ajouter)
    creer_famille "${2:?nom de la famille}"
    redemarrer
    ;;
  lister)
    [[ -s "$FAMILLES" ]] || { echo "Aucune famille."; exit 0; }
    while IFS=: read -r nom _; do
      [[ -z "$nom" ]] && continue
      printf '%-24s %s\n' "$nom" "$(du -sh "donnees/$nom" 2>/dev/null | cut -f1)"
    done <"$FAMILLES"
    ;;
  mot-de-passe)
    nom="${2:?nom de la famille}"
    grep -q "^$nom:" "$FAMILLES" 2>/dev/null || echouer "Famille inconnue : $nom"
    grep -v "^$nom:" "$FAMILLES" >"$FAMILLES.tmp" || true
    mv "$FAMILLES.tmp" "$FAMILLES"
    # creer_famille refuserait un nom existant : on retire la ligne puis on recrée le compte, sans toucher aux données.
    creer_famille "$nom"
    redemarrer
    echo "Sur chaque téléphone : Réglages › Synchronisation › Se reconnecter, avec le nouveau mot de passe."
    ;;
  promouvoir)
    nom="${2:?nom de la famille}"
    docker compose exec -T webdav node /app/admin.mjs promouvoir "$nom"
    ;;
  retirer)
    nom="${2:?nom de la famille}"
    grep -q "^$nom:" "$FAMILLES" 2>/dev/null || echouer "Famille inconnue : $nom"
    grep -v "^$nom:" "$FAMILLES" >"$FAMILLES.tmp" || true
    mv "$FAMILLES.tmp" "$FAMILLES"
    chmod 600 "$FAMILLES"
    ecrire_config
    redemarrer
    dire "Accès coupé pour « $nom »."
    echo "Ses fichiers chiffrés restent dans donnees/$nom (les téléphones gardent aussi leur copie)."
    echo "Pour les effacer définitivement, après accord de la famille : sudo rm -r donnees/$nom"
    ;;
  *)
    sed -n '2,9p' "$0"
    exit 1
    ;;
esac
