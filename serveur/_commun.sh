# Fonctions partagées par install.sh et famille.sh. Ne pas lancer directement.
# shellcheck shell=bash

IMAGE_WEBDAV="ghcr.io/hacdias/webdav:v6.0.0"
ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ETAT="$ICI/etat"
FAMILLES="$ETAT/familles.conf"
CONFIG_YML="$ETAT/config.yml"
# Anciennes installations : familles.conf et config.yml étaient à la racine du dossier.
if [[ -d "$ICI" && ! -f "$FAMILLES" && -f "$ICI/familles.conf" ]]; then
  mkdir -p "$ETAT" && mv "$ICI/familles.conf" "$FAMILLES" && { [[ -f "$ICI/config.yml" ]] && mv "$ICI/config.yml" "$CONFIG_YML"; } || true
fi

dire() { printf '\033[1m%s\033[0m\n' "$*"; }
avertir() { printf '\033[33mAttention : %s\033[0m\n' "$*" >&2; }
echouer() { printf '\033[31mErreur : %s\033[0m\n' "$*" >&2; exit 1; }

verifier_docker() {
  command -v docker >/dev/null 2>&1 || echouer "Docker n'est pas installé. Voir docs/auto-hebergement.md, étape « Installer Docker »."
  docker compose version >/dev/null 2>&1 || echouer "Le plugin « docker compose » manque. Voir docs/auto-hebergement.md."
  docker info >/dev/null 2>&1 || echouer "Docker ne répond pas (service arrêté, ou utilisateur hors du groupe docker : relancer avec sudo)."
}

nom_valide() { [[ "$1" =~ ^[a-z0-9][a-z0-9-]{1,30}$ ]]; }

# Mot de passe aléatoire de 32 caractères (environ 190 bits) : inutile de le retenir, il part dans le QR code.
nouveau_mot_de_passe() {
  # Sans tube vers head : avec « set -o pipefail », la fermeture du tube ferait échouer le script.
  local s=""
  while [[ ${#s} -lt 32 ]]; do s+="$(LC_ALL=C tr -dc 'A-Za-z0-9' < <(head -c 600 /dev/urandom))"; done
  printf '%s' "${s:0:32}"
}

hacher() {
  printf '%s\n' "$1" | docker run --rm -i "$IMAGE_WEBDAV" bcrypt --cost 12
}

# Réécrit config.yml à partir de familles.conf (une ligne « nom:hash » par famille).
ecrire_config() {
  local tmp
  mkdir -p "$ETAT"
  tmp="$(mktemp "$ETAT/.config.XXXXXX")"
  {
    cat "$ICI/config-entete.yml"
    local n=0 nom hash
    if [[ -f "$FAMILLES" ]]; then
      while IFS=: read -r nom hash; do
        [[ -z "$nom" || "$nom" == \#* ]] && continue
        printf '  - username: %s\n    password: "{bcrypt}%s"\n    directory: /data/%s\n    permissions: CRUD\n' "$nom" "$hash" "$nom"
        n=$((n + 1))
      done <"$FAMILLES"
    fi
    # Sans aucun compte, le serveur WebDAV désactiverait l'authentification : on garde un compte verrouillé.
    if [[ $n -eq 0 ]]; then
      printf '  - username: verrouille\n    password: "{bcrypt}%s"\n    directory: /data/.verrouille\n    permissions: none\n' "$(hacher "$(nouveau_mot_de_passe)")"
      mkdir -p "$ICI/donnees/.verrouille"
    fi
  } >"$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$CONFIG_YML"
  # Le conteneur tourne sous l'utilisateur POUSSE_UID : il doit lire et écrire l'état et les données.
  appartenance

}

# Utilisateur sous lequel tourne le conteneur : celui qui a lancé le script (même sous sudo), sinon 1000.
uid_service() { printf '%s' "${SUDO_UID:-$(id -u)}"; }
gid_service() { printf '%s' "${SUDO_GID:-$(id -g)}"; }
appartenance() {
  local u g
  u="$(uid_service)"; g="$(gid_service)"
  mkdir -p "$ICI/donnees" "$ICI/tmp" "$ETAT"
  chown -R "$u:$g" "$ETAT" "$ICI/donnees" "$ICI/tmp" 2>/dev/null || chmod -R go+rwX "$ETAT" "$ICI/donnees" "$ICI/tmp"
}

adresse_publique() {
  if grep -q '^POUSSE_MODE=tailscale' "$ICI/.env" 2>/dev/null; then
    grep '^POUSSE_ADRESSE=' "$ICI/.env" | cut -d= -f2-
  else
    printf 'https://%s' "$(grep '^POUSSE_DOMAINE=' "$ICI/.env" | cut -d= -f2-)"
  fi
}

# Crée le compte d'une famille et affiche ses identifiants (une seule fois).
creer_famille() {
  local nom="$1" mdp hash
  nom_valide "$nom" || echouer "Nom de famille invalide : « $nom » (minuscules, chiffres et tirets, 2 à 31 caractères)."
  if [[ -f "$FAMILLES" ]] && grep -q "^$nom:" "$FAMILLES"; then echouer "La famille « $nom » existe déjà."; fi
  mdp="$(nouveau_mot_de_passe)"
  hash="$(hacher "$mdp")"
  [[ "$hash" == \$2* ]] || echouer "Impossible de calculer l'empreinte du mot de passe."
  touch "$FAMILLES" && chmod 600 "$FAMILLES"
  printf '%s:%s\n' "$nom" "$hash" >>"$FAMILLES"
  mkdir -p "$ICI/donnees/$nom"
  ecrire_config
  local fichier="$ICI/identifiants-$nom.txt"
  (umask 077 && printf 'Adresse du serveur : %s\nIdentifiant : %s\nMot de passe : %s\n' "$(adresse_publique)" "$nom" "$mdp" >"$fichier")
  echo
  dire "Compte créé pour la famille « $nom »."
  echo "À saisir dans Pousse (Réglages › Synchronisation › Utiliser le serveur de la famille) :"
  cat "$fichier"
  echo
  echo "Ces identifiants sont aussi dans $fichier (lisible seulement par son propriétaire)."
  echo "Une fois saisis dans l'app, effacez ce fichier : shred -u \"$fichier\""
}

attendre_serveur() {
  local url="$1" i opts=()
  # Essai local seulement : Caddy signe « localhost » avec sa propre autorité, inconnue de curl.
  [[ "$url" == https://localhost* ]] && opts=(-k)
  # Derrière Traefik : on teste en local, avant même que le DNS et le certificat public existent.
  if grep -q '^POUSSE_MODE=traefik' "$ICI/.env" 2>/dev/null; then
    opts=(-k --resolve "${url#https://}:443:127.0.0.1")
  fi
  for i in $(seq 1 60); do
    if curl -fsS "${opts[@]}" -o /dev/null --max-time 5 "$url/__webdav__/health" 2>/dev/null; then return 0; fi
    sleep 3
  done
  return 1
}
