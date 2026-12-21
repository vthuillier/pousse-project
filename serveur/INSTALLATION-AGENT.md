# Installer un serveur Pousse : instructions pour un agent (Claude Code, Codex…)

Tu installes le serveur de synchronisation auto-hébergé de Pousse sur la machine Linux où tu t'exécutes. Guide humain complet : `docs/auto-hebergement.md`. Suis ces étapes dans l'ordre et arrête-toi en cas d'échec.

1. **Demande à la personne** (une seule fois, ensemble) : mode « domaine » ou « Tailscale » ; si domaine, le nom de domaine et une adresse e-mail pour Let's Encrypt ; un nom de compte pour la famille (minuscules, chiffres, tirets).
2. **Vérifie** : `uname -s` vaut Linux ; `sudo -n true` ou demande l'accès administrateur. Si `docker compose version` échoue, installe Docker avec les commandes de `docs/auto-hebergement.md` § « Installer Docker », après accord.
3. **Domaine** : vérifie que `getent hosts <domaine>` renvoie l'adresse publique de la machine (`curl -4 https://api.ipify.org`). Sinon, explique quel enregistrement DNS créer et attends la confirmation.
4. **Dépôt** : clone le dépôt dans `/opt/pousse` (ou utilise la copie présente), puis `cd /opt/pousse/serveur`.
5. **Installe** : `sudo ./install.sh --domaine <domaine> --email <email> --famille <nom> --oui` (ou `sudo ./install.sh --tailscale --famille <nom> --oui`).
6. **Contrôle** : `curl -fsS https://<domaine>/__webdav__/health` répond 200 ; `curl -s -o /dev/null -w '%{http_code}' -X PROPFIND https://<domaine>/` répond 401.
7. **Remets les identifiants** affichés par le script directement à la personne, une seule fois, sans les écrire ailleurs (ni fichier, ni dépôt, ni message). Dis-lui de les saisir dans l'app (Réglages › Synchronisation › Utiliser le serveur de la famille), puis d'effacer `identifiants-<nom>.txt` avec `shred -u`.
8. **Propose la sécurisation** de `docs/auto-hebergement.md` § « Sécuriser le serveur » (SSH par clé, ufw, mises à jour, sauvegarde nocturne) et applique chaque point seulement après accord : une erreur de configuration SSH peut couper l'accès à la machine.

Règles : ne jamais publier de port pour le service `webdav` ; ne jamais remplacer le mot de passe aléatoire ; ne jamais effacer `donnees/` ; ne jamais envoyer de donnée ou d'identifiant à un service tiers.
