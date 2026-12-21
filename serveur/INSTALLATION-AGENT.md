# Installer un serveur Pousse : instructions pour un agent (Claude Code, Codex…)

Tu installes le serveur de synchronisation auto-hébergé de Pousse sur la machine Linux où tu t'exécutes. Guide humain complet : `docs/auto-hebergement.md`. Suis ces étapes dans l'ordre et arrête-toi en cas d'échec.

1. **Demande à la personne** (une seule fois, ensemble) : mode « domaine » ou « Tailscale » ; si domaine, le nom de domaine et une adresse e-mail pour Let's Encrypt ; le choix entre créer le compte administrateur **depuis l'app** avec un code d'installation (recommandé, sans `--famille`) ou en ligne de commande (un nom de compte : minuscules, chiffres, tirets).
2. **Vérifie** : `uname -s` vaut Linux ; `sudo -n true` ou demande l'accès administrateur. Si `docker compose version` échoue, installe Docker avec les commandes de `docs/auto-hebergement.md` § « Installer Docker », après accord.
3. **Domaine** : vérifie que `getent hosts <domaine>` renvoie l'adresse publique de la machine (`curl -4 https://api.ipify.org`). Sinon, explique quel enregistrement DNS créer et attends la confirmation.
4. **Dépôt** : clone le dépôt dans `/opt/pousse` (ou utilise la copie présente), puis `cd /opt/pousse/serveur`.
5. **Installe** : `sudo ./install.sh --domaine <domaine> --email <email> --oui` (ou `sudo ./install.sh --tailscale --oui`) ; ajoute `--famille <nom>` seulement si la personne préfère un compte créé en ligne de commande.
6. **Contrôle** : `curl -fsS https://<domaine>/__webdav__/health` répond 200 ; `curl -s https://<domaine>/__admin__/etat` répond `{"version":1,"initialise":…}` ; `curl -s -o /dev/null -w '%{http_code}' -X PROPFIND https://<domaine>/` répond 401.
7. **Remets le code d'installation** (sans `--famille`) ou **les identifiants** (avec `--famille`) affichés par le script directement à la personne, une seule fois, sans les écrire ailleurs (ni fichier, ni dépôt, ni message). Avec le code : elle ouvre `https://<domaine>/app/`, choisit « Mon serveur Pousse » et saisit le code et un nom de compte ; elle devient administrateur. Avec des identifiants : elle les saisit dans l'app, puis efface `identifiants-<nom>.txt` avec `shred -u`.
8. **Propose la sécurisation** de `docs/auto-hebergement.md` § « Sécuriser le serveur » (SSH par clé, ufw, mises à jour, sauvegarde nocturne) et applique chaque point seulement après accord : une erreur de configuration SSH peut couper l'accès à la machine.

Règles : ne jamais publier les ports 6065 et 6066 du service `webdav` (sauf `127.0.0.1` en mode Tailscale) ; ne jamais ouvrir d'inscription publique ; ne jamais remplacer le mot de passe aléatoire ; ne jamais effacer `donnees/` ; ne jamais envoyer de donnée ou d'identifiant à un service tiers.
