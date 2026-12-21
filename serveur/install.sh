#!/usr/bin/env bash
# Installe le serveur Pousse auto-hébergé (WebDAV + HTTPS) et crée le compte d'une première famille.
#
#   sudo ./install.sh --domaine pousse.exemple.fr --email moi@exemple.fr --famille martin
#   sudo ./install.sh --tailscale --famille martin        # sans port ouvert, via Tailscale
#   ./install.sh --traefik docker_default --certresolver myresolver --domaine pousse.exemple.fr --famille martin
#                                                         # derrière un Traefik déjà en place
#
# Sans option, les questions sont posées. Relancer le script sur un serveur déjà installé ne change rien
# aux comptes existants : il met seulement à jour et redémarre les services.
# Guide complet : docs/auto-hebergement.md. Pour un agent (Claude, Codex…) : serveur/INSTALLATION-AGENT.md.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=_commun.sh
source ./_commun.sh

DOMAINE="" EMAIL="" FAMILLE="" MODE="domaine" OUI=0 RESEAU="" RESOLVEUR="" ENTREE="https"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domaine) DOMAINE="${2:-}"; shift 2 ;;
    --email) EMAIL="${2:-}"; shift 2 ;;
    --famille) FAMILLE="${2:-}"; shift 2 ;;
    --tailscale) MODE="tailscale"; shift ;;
    --traefik) MODE="traefik"; RESEAU="${2:-}"; shift 2 ;;
    --certresolver) RESOLVEUR="${2:-}"; shift 2 ;;
    --entree) ENTREE="${2:-}"; shift 2 ;;
    --oui|-y) OUI=1; shift ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echouer "Option inconnue : $1 (voir --help)" ;;
  esac
done

demander() { # demander VAR "question"
  local __v="$1" q="$2" r
  [[ -n "${!__v}" ]] && return 0
  [[ $OUI -eq 1 || ! -t 0 ]] && echouer "Valeur manquante : $q (option --${__v,,})."
  read -r -p "$q " r
  printf -v "$__v" '%s' "$r"
}

verifier_docker
mkdir -p donnees tmp
chmod 700 donnees

if [[ -f .env ]]; then
  dire "Serveur déjà configuré (.env présent) : mise à jour et redémarrage."
  # shellcheck disable=SC1091
  MODE="$(grep '^POUSSE_MODE=' .env | cut -d= -f2-)"
else
  if [[ "$MODE" == "domaine" ]]; then
    demander DOMAINE "Nom de domaine du serveur (ex. pousse.exemple.fr) :"
    [[ "$DOMAINE" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ || "$DOMAINE" == "localhost" ]] || echouer "Domaine invalide : $DOMAINE"
    demander EMAIL "Adresse e-mail pour le certificat HTTPS (avis d'expiration de Let's Encrypt) :"
    IP_DNS="$(getent hosts "$DOMAINE" 2>/dev/null | awk '{print $1; exit}' || true)"
    IP_ICI="$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || true)"
    if [[ -n "$IP_ICI" && "$IP_DNS" != "$IP_ICI" && "$DOMAINE" != "localhost" ]]; then
      avertir "$DOMAINE pointe vers « ${IP_DNS:-rien} », ce serveur sort avec l'adresse $IP_ICI. Le certificat HTTPS échouera tant que le DNS n'est pas corrigé."
    fi
    printf 'POUSSE_MODE=domaine\nPOUSSE_DOMAINE=%s\nACME_EMAIL=%s\n' "$DOMAINE" "$EMAIL" >.env
  elif [[ "$MODE" == "traefik" ]]; then
    demander DOMAINE "Nom de domaine du serveur (ex. pousse.exemple.fr) :"
    [[ "$DOMAINE" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || echouer "Domaine invalide : $DOMAINE"
    [[ -n "$RESEAU" ]] || echouer "Réseau Docker de Traefik manquant (--traefik <réseau>)."
    [[ -n "$RESOLVEUR" ]] || echouer "Résolveur de certificats Traefik manquant (--certresolver <nom>)."
    docker network inspect "$RESEAU" >/dev/null 2>&1 || echouer "Réseau Docker introuvable : $RESEAU"
    printf 'POUSSE_MODE=traefik\nPOUSSE_DOMAINE=%s\nTRAEFIK_RESEAU=%s\nTRAEFIK_CERTRESOLVER=%s\nTRAEFIK_ENTREE=%s\nCOMPOSE_FILE=compose.yml:compose.traefik.yml\n' \
      "$DOMAINE" "$RESEAU" "$RESOLVEUR" "$ENTREE" >.env
  else
    command -v tailscale >/dev/null 2>&1 || echouer "Tailscale n'est pas installé (https://tailscale.com/download/linux)."
    NOM_TS="$(tailscale status --json 2>/dev/null | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))' 2>/dev/null || true)"
    [[ -n "$NOM_TS" ]] || echouer "Tailscale n'est pas connecté (lancer « tailscale up »)."
    printf 'POUSSE_MODE=tailscale\nPOUSSE_DOMAINE=tailscale.invalid\nPOUSSE_ADRESSE=https://%s\nCOMPOSE_FILE=compose.yml:compose.tailscale.yml\n' "$NOM_TS" >.env
  fi
  chmod 600 .env
fi

# Utilisateur du conteneur : celui qui lance le script (même sous sudo).
sed -i.bak '/^POUSSE_UID=/d;/^POUSSE_GID=/d' .env && rm -f .env.bak
printf 'POUSSE_UID=%s\nPOUSSE_GID=%s\n' "$(uid_service)" "$(gid_service)" >>.env
[[ -f "$CONFIG_YML" ]] || ecrire_config
appartenance

dire "Démarrage des services…"
docker compose pull --quiet --ignore-buildable 2>/dev/null || true
docker compose up -d --build --remove-orphans

if [[ "$MODE" == "tailscale" ]]; then
  tailscale serve --bg --https=443 http://127.0.0.1:6065 >/dev/null
  # Non testé sur un vrai tailnet : le chemin d'administration est conservé dans l'adresse cible.
  tailscale serve --bg --https=443 --set-path /__admin__ http://127.0.0.1:6066/__admin__ >/dev/null || avertir "Chemin d'administration non configuré sur Tailscale (création de comptes depuis l'app indisponible)."
fi

ADRESSE="$(adresse_publique)"
dire "Vérification de $ADRESSE …"
if ! attendre_serveur "$ADRESSE"; then
  docker compose logs --tail 30 >&2 || true
  echouer "Le serveur ne répond pas sur $ADRESSE. Vérifier le DNS, les ports 80 et 443 ouverts, puis « docker compose logs »."
fi
dire "Le serveur répond."
if [[ "$MODE" == "traefik" ]] && ! curl -fsS -o /dev/null --max-time 10 "$ADRESSE/__webdav__/health" 2>/dev/null; then
  avertir "Le serveur répond derrière Traefik, mais pas encore depuis internet avec un certificat valide (DNS de ${ADRESSE#https://} à créer, ou certificat en cours d'obtention)."
fi

if [[ -z "$FAMILLE" && ! -s "$FAMILLES" ]]; then
  demander FAMILLE "Nom du compte de la famille (minuscules, ex. martin) :"
fi
if [[ -n "$FAMILLE" ]]; then
  creer_famille "$FAMILLE"
  docker compose restart webdav >/dev/null
  attendre_serveur "$ADRESSE" || echouer "Le serveur ne redémarre pas : docker compose logs webdav"
  # Ce premier compte est l'administrateur du serveur (invitations, autres familles depuis l'app).
  docker compose exec -T webdav node /app/admin.mjs promouvoir "$FAMILLE" >/dev/null
fi

echo
dire "Installation terminée."
if [[ -z "$FAMILLE" ]] && [[ -s "$ETAT/code-installation.txt" ]] && grep -q "^Code" "$ETAT/code-installation.txt"; then
  echo
  dire "Compte administrateur : à créer depuis l'app."
  echo "Ouvrir $ADRESSE/app/ (ou l'app mobile), choisir « Mon serveur », puis saisir ce code d'installation (usage unique) :"
  cat "$ETAT/code-installation.txt"
  echo "Tant que ce code n'est pas utilisé, il est aussi dans $ETAT/code-installation.txt (lisible seulement par vous)."
fi
echo "Autres familles : sudo ./famille.sh ajouter <nom>    Sauvegarde : sudo ./sauvegarde.sh"
echo "Sécuriser la machine : docs/auto-hebergement.md, partie « Sécuriser le serveur »."
