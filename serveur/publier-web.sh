#!/usr/bin/env bash
# Publie la version web de Pousse sur un serveur installé avec install.sh : https://<domaine>/app/
# À lancer depuis votre ordinateur, à la racine du dépôt (Node.js requis pour construire l'app) :
#
#   ./serveur/publier-web.sh utilisateur@serveur [/chemin/vers/serveur]     (défaut : ~/pousse/serveur)
#
# La version web ne voit passer aucune donnée de carnet : elle est servie en fichiers statiques, le carnet
# reste chiffré dans le navigateur et parle au serveur WebDAV de la même adresse (pas de CORS à ouvrir).
set -euo pipefail
cd "$(dirname "$0")/.."
HOTE="${1:?usage : publier-web.sh utilisateur@serveur [chemin]}"
DIST="${2:-pousse/serveur}"
SORTIE="$(mktemp -d)"
trap 'rm -rf "$SORTIE"' EXIT

echo "Construction de l'app (base /app/)…"
npx ng build --base-href /app/ --output-path "$SORTIE/dist" >/dev/null

echo "Empreintes des scripts de la page (CSP)…"
EMPREINTES="$(python3 -I - "$SORTIE/dist/browser/index.html" <<'PY'
import base64, hashlib, re, sys
html = open(sys.argv[1], encoding="utf-8").read()
print(" ".join(f"'sha256-{base64.b64encode(hashlib.sha256(m.group(1).encode()).digest()).decode()}'" for m in re.finditer(r"<script>(.*?)</script>", html, re.S)))
PY
)"
[[ -n "$EMPREINTES" ]] || { echo "Aucun script en ligne trouvé : vérifier le build." >&2; exit 1; }
sed "s|__EMPREINTES__|$EMPREINTES|" serveur/nginx-entetes.inc.modele >"$SORTIE/nginx-entetes.inc"
cp serveur/nginx-web.conf.modele "$SORTIE/nginx-web.conf"

echo "Envoi vers $HOTE:$DIST …"
ssh "$HOTE" "mkdir -p $DIST/web"
rsync -a --delete "$SORTIE/dist/browser/" "$HOTE:$DIST/web/"
rsync -a "$SORTIE/nginx-web.conf" "$SORTIE/nginx-entetes.inc" serveur/compose.web.yml serveur/compose.web.traefik.yml "$HOTE:$DIST/"

ssh "$HOTE" "cd $DIST && bash -s" <<'DISTANT'
set -euo pipefail
[[ -f .env ]] || { echo "Serveur non installé (pas de .env)." >&2; exit 1; }
if ! grep -q 'compose.web.yml' .env; then
  if grep -q '^COMPOSE_FILE=' .env; then
    EXTRA=":compose.web.yml"
    grep -q '^POUSSE_MODE=traefik' .env && EXTRA=":compose.web.yml:compose.web.traefik.yml"
    sed -i "s|^COMPOSE_FILE=.*|&$EXTRA|" .env
  else
    printf 'COMPOSE_FILE=compose.yml:compose.web.yml\n' >>.env
  fi
fi
docker compose up -d --force-recreate web
DISTANT
DOMAINE="$(ssh "$HOTE" "cd $DIST && sed -n 's/^POUSSE_DOMAINE=//p' .env")"
echo "Version web publiée : https://$DOMAINE/app/"
