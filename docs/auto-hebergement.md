# Héberger son serveur Pousse

Pousse fonctionne sans serveur : chaque téléphone garde le carnet complet. Pour le partager entre les deux parents, l'app a besoin d'un endroit où déposer des fichiers chiffrés. Ce peut être le Google Drive d'un parent, ou **un serveur que la famille héberge elle-même**. Ce guide couvre la deuxième solution.

Ce que voit le serveur : des fichiers aux noms aléatoires, chiffrés sur les téléphones (XChaCha20-Poly1305). Ni prénom, ni date de naissance, ni mesure, ni photo lisible, ni clé. Quelqu'un qui volerait le disque n'obtiendrait rien d'exploitable. Il peut en revanche voir combien de fichiers existent, leur taille et quand ils changent.

> **Avec un agent (Claude Code, Codex…)** : donnez-lui le lien du dépôt et demandez « installe le serveur Pousse sur cette machine ». Il suivra [`serveur/INSTALLATION-AGENT.md`](../serveur/INSTALLATION-AGENT.md), qui reprend ce guide pas à pas, et vous posera seulement les questions nécessaires (domaine, e-mail, nom de famille).

## Ce qu'il faut

- Une machine Linux allumée en permanence : un petit VPS (1 vCPU, 1 Go de RAM suffisent), un Raspberry Pi 4 ou 5, un vieux PC. Debian 12/13 ou Ubuntu 24.04 conseillés.
- De la place disque : compter environ 1 Go par an et par enfant avec des photos régulières.
- **Une adresse HTTPS**, au choix :
  - **un nom de domaine** (ex. `pousse.martin.fr`) qui pointe vers la machine, avec les ports 80 et 443 ouverts depuis internet. Le certificat est obtenu et renouvelé automatiquement (Let's Encrypt) ;
  - **ou Tailscale**, sans aucun port ouvert : les téléphones de la famille rejoignent le même réseau privé Tailscale. Plus fermé, mais chaque téléphone doit avoir l'app Tailscale.
- Un accès administrateur (`sudo`) à la machine.

## Installer

### 1. Installer Docker

Sur Debian ou Ubuntu, avec le dépôt officiel de Docker ([documentation](https://docs.docker.com/engine/install/)) :

```bash
sudo apt update && sudo apt install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
. /etc/os-release
sudo curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$ID $VERSION_CODENAME stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list
sudo apt update && sudo apt install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
sudo docker run --rm hello-world
```

### 2. Préparer l'adresse

**Avec un domaine** : chez votre fournisseur de domaine, créez un enregistrement `A` (et `AAAA` si la machine a une IPv6) qui pointe vers l'adresse publique de la machine. Vérifiez :

```bash
getent hosts pousse.martin.fr     # doit afficher l'adresse de la machine
curl -4 https://api.ipify.org      # adresse publique de la machine
```

Si la machine est chez vous, redirigez les ports 80 et 443 de la box vers elle.

**Avec Tailscale** : installez Tailscale ([tailscale.com/download/linux](https://tailscale.com/download/linux)), lancez `sudo tailscale up`, et activez HTTPS dans la console Tailscale (DNS › HTTPS Certificates).

### 3. Récupérer Pousse et lancer l'installation

```bash
sudo git clone <lien du dépôt Pousse> /opt/pousse
cd /opt/pousse/serveur

# Avec un domaine :
sudo ./install.sh --domaine pousse.martin.fr --email vous@exemple.fr --famille martin

# Avec Tailscale :
sudo ./install.sh --tailscale --famille martin
```

Le script :

1. vérifie Docker, et que le domaine pointe bien vers la machine ;
2. écrit la configuration (`.env` et dossier `etat/` : empreintes de mots de passe, jamais les mots de passe) ;
3. démarre deux services : **Caddy** (HTTPS) et **le serveur Pousse** : un serveur WebDAV ([hacdias/webdav](https://github.com/hacdias/webdav)) plus un petit service d'administration (`serveur/admin/`, Node sans dépendance) dans le même conteneur, non exposé directement ;
4. attend que l'adresse réponde en HTTPS ;
5. **sans `--famille`** : affiche un **code d'installation à usage unique** ; vous créerez le compte administrateur depuis l'app (voir ci-dessous). **Avec `--famille martin`** : crée ce compte avec un mot de passe aléatoire de 32 caractères, l'affiche **une seule fois**, et le déclare administrateur.

### 4. Connecter l'app

**Depuis l'app, sans ligne de commande (recommandé).** Lancez `sudo ./install.sh --domaine … --email …` sans `--famille`. À la fin, le script affiche le code d'installation. Ouvrez `https://votre-domaine/app/` (ou l'app mobile) : à « Où garder le carnet ? », **Mon serveur Pousse** détecte que le serveur est neuf et demande ce code et un nom de compte. Vous devenez **administrateur** ; le mot de passe est généré par le serveur et gardé dans l'app, rien à retenir. Le code ne sert qu'une fois ; avant son utilisation il est aussi dans `etat/code-installation.txt` (lisible seulement par vous).

**Inviter une autre famille** : Réglages › **Mon serveur** (visible seulement pour l'administrateur) › « Créer une invitation ». Elle donne un code à usage unique, valable 7 jours, et un lien direct vers la page de création de compte. Il n'y a **pas d'inscription ouverte** : sans invitation ni code d'installation, personne ne peut créer de compte, et chaque famille n'accède qu'à son dossier chiffré. Depuis cet écran l'administrateur voit les familles et la place qu'elles occupent, génère un nouveau mot de passe ou retire un compte (les fichiers chiffrés restent sur le disque).

**Un serveur déjà installé avant cette fonction** : `sudo ./install.sh` le met à jour (les comptes passent dans `etat/`). Déclarez ensuite l'administrateur : `sudo ./famille.sh promouvoir martin`.

**Avec les identifiants affichés (`--famille`, ou `famille.sh ajouter`).**

Sur le téléphone du premier parent : **Réglages › Synchronisation › Utiliser le serveur de la famille**, puis saisir l'adresse, l'identifiant et le mot de passe affichés. Pour l'autre parent : **Afficher le QR code** et le scanner depuis son téléphone (Réglages › Rejoindre un carnet partagé). Le QR code contient l'adresse, l'identifiant, le mot de passe et la clé du carnet : il ne se montre qu'en face à face.

Effacez ensuite le fichier des identifiants sur le serveur :

```bash
sudo shred -u /opt/pousse/serveur/identifiants-martin.txt
```

**Mot de passe de récupération** : dans l'app, Réglages › Synchronisation › « Mot de passe de récupération ». Choisissez une phrase de passe d'au moins 14 caractères (quatre mots suffisent) : elle verrouille la clé du carnet déposée sur le serveur. Après une réinstallation, « J'ai déjà un carnet sur mon serveur » redemande l'adresse, l'identifiant et le mot de passe du serveur, puis ce mot de passe de récupération : le carnet revient sans les 6 mots. Si le serveur est volé, ce mot de passe est la seule barrière contre une attaque hors ligne : ne le réutilisez nulle part. Oublié, avec les 6 mots perdus : le carnet est perdu.

Un mot de passe du serveur perdu n'est pas grave : `sudo ./famille.sh mot-de-passe martin` en crée un nouveau, à ressaisir dans l'app (l'écran de synchro le demande).

## Version web de l'app

Le même serveur peut servir l'interface de Pousse dans un navigateur : `https://<votre domaine>/app/`. Utile sur un ordinateur ou un téléphone sans l'app. Depuis votre ordinateur (Node.js requis), à la racine du dépôt :

```bash
./serveur/publier-web.sh utilisateur@serveur
```

Le script construit l'app, l'envoie dans `serveur/web/` sur le serveur et lance un petit conteneur nginx servi sous `/app` par Caddy ou Traefik. Relancez-le pour mettre à jour la version web après un `git pull`.

Ce que la version web fait et ne fait pas :

- Elle parle au serveur de la même adresse : pas de CORS à ouvrir. Saisissez l'adresse du serveur, l'identifiant et le mot de passe comme dans l'app.
- Le carnet est chiffré dans le navigateur (IndexedDB). Le navigateur redemande les 6 mots de secours à chaque visite : pas de biométrie.
- Moins protégée que l'app Android : le carnet vit dans le navigateur, que d'autres extensions ou une session partagée peuvent atteindre. À éviter sur un ordinateur qui n'est pas le vôtre.
- Pas de rappels (les notifications locales sont propres à l'app Android), pas de Google Drive. « Ajouter à mon agenda » télécharge un fichier `.ics`.
- Une politique de sécurité (CSP) interdit tout script venu d'ailleurs et tout appel hors du site ; l'adresse `/app` n'est pas indexée.

## Gérer le serveur

| Commande (dans `/opt/pousse/serveur`) | Effet |
| --- | --- |
| `sudo ./famille.sh ajouter dupont` | Compte pour une autre famille, en ligne de commande (sinon : invitation depuis l'app). Chaque famille n'accède qu'à son propre dossier. |
| `sudo ./famille.sh promouvoir martin` | Rend ce compte administrateur du serveur (invitations depuis l'app). |
| `sudo ./famille.sh lister` | Comptes et place occupée. |
| `sudo ./famille.sh mot-de-passe martin` | Nouveau mot de passe. |
| `sudo ./famille.sh retirer martin` | Coupe l'accès. Les fichiers restent sur le disque (et sur les téléphones) ; les effacer est une décision séparée. |
| `sudo ./sauvegarde.sh` | Archive datée dans `sauvegardes/` (14 gardées). |
| `sudo docker compose logs -f` | Journaux en direct. |
| `sudo git pull && sudo ./install.sh` | Mise à jour (garde les comptes et les données). |

## Sécuriser le serveur

Le contenu est chiffré : la sécurité du serveur protège surtout **la disponibilité** (que la synchro continue) et **les métadonnées** (qui synchronise, quand, combien). Ces étapes restent importantes.

### Accès SSH

```bash
# Depuis votre ordinateur : copier votre clé, puis vérifier que la connexion par clé fonctionne.
ssh-copy-id utilisateur@serveur

# Sur le serveur : interdire les mots de passe et la connexion directe de root.
sudo tee /etc/ssh/sshd_config.d/10-pousse.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
EOF
sudo systemctl reload ssh
```

Gardez une session ouverte pendant le test : si la nouvelle connexion échoue, vous pouvez encore corriger.

### Pare-feu

```bash
sudo apt install -y ufw
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp     # inutile en mode Tailscale
sudo ufw allow 443        # tcp et udp (HTTP/3) ; inutile en mode Tailscale
sudo ufw enable
```

Attention : Docker contourne `ufw` pour les ports qu'il publie. Ici, seuls 80 et 443 sont publiés (par Caddy), et le serveur WebDAV n'a aucun port ouvert : c'est voulu. N'ajoutez pas de `ports:` au service `webdav` dans `compose.yml`.

### Mises à jour automatiques

```bash
sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades
```

Pour les images Docker, relancez `sudo git pull && sudo ./install.sh` une fois par mois : les versions sont fixées dans `compose.yml` et avancent avec le dépôt.

### Mots de passe

Le mot de passe de chaque famille compte 32 caractères aléatoires (environ 190 bits) et n'est stocké sur le serveur que sous forme d'empreinte bcrypt. Le deviner par essais successifs est hors de portée ; il n'y a donc pas besoin de fail2ban pour ce service. Ne le remplacez pas par un mot de passe choisi à la main.

### Ce qui est déjà en place

- HTTPS obligatoire (HTTP redirige vers HTTPS), en-tête HSTS, certificat renouvelé automatiquement.
- Le serveur WebDAV tourne sans privilèges : utilisateur non root, système de fichiers en lecture seule, aucune capacité Linux, `no-new-privileges`.
- Chaque famille est enfermée dans son dossier ; un compte sans droit garde l'authentification active même sans famille.
- Pas de liste de fichiers en HTML, pas d'indexation par les moteurs de recherche, taille d'envoi limitée à 64 Mo.
- Seule l'app Pousse (origines `https://localhost` et `capacitor://localhost`) peut appeler le serveur depuis un navigateur (CORS).

### Sauvegardes

Le serveur n'est pas la seule copie : chaque téléphone porte le carnet complet. Une sauvegarde du serveur reste utile si les deux téléphones sont perdus en même temps (et, dans ce cas, il faudra aussi la **clé de secours** imprimée à la création du carnet).

```bash
sudo crontab -e
# Chaque nuit à 3 h 30, vers un disque externe monté sur /mnt/sauvegarde :
30 3 * * * /opt/pousse/serveur/sauvegarde.sh /mnt/sauvegarde >/var/log/pousse-sauvegarde.log 2>&1
```

Les archives sont chiffrées de fait (elles ne contiennent que les fichiers chiffrés des carnets) ; gardez-en une copie hors de la maison.

### Surveiller la place

Quand le disque est plein, l'app affiche « Le disque du serveur est plein » et garde les saisies sur les téléphones : rien n'est perdu, mais rien ne part plus. Vérifiez de temps en temps :

```bash
df -h /opt/pousse
sudo ./famille.sh lister
```

## Ce qui n'est pas couvert

- **Nextcloud et autres serveurs WebDAV** : l'app parle WebDAV standard, mais ces serveurs n'autorisent pas toujours l'origine de l'app (CORS). Non testé à ce jour.
- **iPhone** : l'app iOS n'existe pas encore ; la version web fonctionne dans Safari, avec les limites ci-dessus.
- **Mode Tailscale** : la version web n'y est pas branchée (seulement domaine et Traefik).
- La page web de consultation pour la famille élargie n'est pas encore servie par ce serveur.
