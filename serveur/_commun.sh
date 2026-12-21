# Fonctions partagées par install.sh et famille.sh. Ne pas lancer directement.
# shellcheck shell=bash

IMAGE_WEBDAV="ghcr.io/hacdias/webdav:v6.0.0"
ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FAMILLES="$ICI/familles.conf"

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
  tmp="$(mktemp "$ICI/.config.XXXXXX")"
  {
    cat <<'YAML'
# Généré par install.sh et famille.sh : ne pas modifier à la main (modifier familles.conf via ./famille.sh).
address: 0.0.0.0
port: 6065
prefix: /
behind_proxy: true
directory: /data
# Par défaut, aucun droit : chaque famille n'a accès qu'à son propre dossier.
permissions: none
listing:
  enabled: false
log:
  format: console
  colors: false
  outputs:
    - stderr
# L'app Pousse (Android : https://localhost, iOS : capacitor://localhost) parle au serveur depuis sa WebView.
cors:
  enabled: true
  credentials: false
  allowed_origins:
    - https://localhost
    - capacitor://localhost
  allowed_headers:
    - Authorization
    - Content-Type
    - Depth
    - Destination
    - Overwrite
  allowed_methods:
    - GET
    - HEAD
    - PUT
    - DELETE
    - MKCOL
    - PROPFIND
    - OPTIONS
  exposed_headers:
    - ETag
users:
YAML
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
  mv "$tmp" "$ICI/config.yml"
  # Le conteneur tourne sous l'utilisateur 1000 : il doit pouvoir lire la configuration et écrire les données.
  chown 1000:1000 "$ICI/config.yml" "$ICI/donnees" "$ICI/tmp" 2>/dev/null || chmod 644 "$ICI/config.yml"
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
  chown 1000:1000 "$ICI/donnees/$nom" 2>/dev/null || true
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
