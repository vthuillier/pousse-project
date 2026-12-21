#!/usr/bin/env bash
# Sauvegarde des fichiers chiffrés des familles et de la configuration du serveur.
#
#   sudo ./sauvegarde.sh                       archive datée dans sauvegardes/ (garde les 14 dernières)
#   sudo ./sauvegarde.sh /mnt/disque-externe   archive dans un autre dossier
#
# Les carnets restent chiffrés dans l'archive : sans les téléphones (ou la clé de secours), elle est illisible.
# familles.conf et .env n'y contiennent que des empreintes de mots de passe, jamais les mots de passe.
# À planifier chaque nuit, par exemple (crontab -e, en root) :
#   30 3 * * * /chemin/vers/serveur/sauvegarde.sh >/var/log/pousse-sauvegarde.log 2>&1
set -euo pipefail
cd "$(dirname "$0")"
DEST="${1:-$PWD/sauvegardes}"
mkdir -p "$DEST"
chmod 700 "$DEST"
FICHIER="$DEST/pousse-$(date +%Y%m%d-%H%M%S).tar.gz"
tar -czf "$FICHIER" --exclude='donnees/.verrouille' donnees familles.conf .env config.yml 2>/dev/null || tar -czf "$FICHIER" donnees .env config.yml
chmod 600 "$FICHIER"
ls -1t "$DEST"/pousse-*.tar.gz | tail -n +15 | xargs -r rm --
echo "Sauvegarde : $FICHIER ($(du -h "$FICHIER" | cut -f1))"
