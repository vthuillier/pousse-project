# Pousse

Carnet de suivi d'un enfant, open source, local d'abord et chiffré de bout en bout. Voir `CLAUDE.md` et `docs/conception.md`.

État : app locale v1 (Android), plus la synchronisation et le partage entre parents via Google Drive ou un serveur auto-hébergé (début de la v2).

**Héberger son propre serveur** : [`docs/auto-hebergement.md`](docs/auto-hebergement.md). Avec un agent (Claude Code, Codex…), donnez-lui le lien de ce dépôt et demandez d'installer le serveur Pousse : il suivra [`serveur/INSTALLATION-AGENT.md`](serveur/INSTALLATION-AGENT.md).

Documentation :
- [`docs/architecture-v1.md`](docs/architecture-v1.md) : organisation du code, données, synchronisation, vérifications faites.
- [`docs/format-v1.md`](docs/format-v1.md) : format des événements, de l'export, du chiffrement et du dossier de synchro.
- [`docs/prototype-v0.md`](docs/prototype-v0.md) : ce que le prototype de synchro a appris (`drive.file`, sélecteur, CORS).

## Pile

| Élément | Version | Rôle |
| --- | --- | --- |
| Angular | 22.3 (zoneless, composants standalone) | Interface |
| Capacitor | 9.2 | Empaquetage Android |
| libsodium-wrappers-sumo | 0.8.4 | XChaCha20-Poly1305, Argon2id, BLAKE2b |
| @capacitor-community/sqlite | 9 | Base locale SQLCipher |
| play-services-auth | 22.0.0 | `AuthorizationClient` : jeton `drive.file` et sélecteur Google natif |
| qrcode, barcode-detector + zxing-wasm | 1.5.4, 3.2.6 | QR code d'invitation, sans ML Kit (qui envoie des métriques à Google). Le `.wasm` est servi par l'app |

Pas de plugin de connexion tiers : un plugin Capacitor local (`android/app/src/main/java/org/pousse/app/DriveAuthPlugin.java`) appelle directement l'API Google. Le sélecteur web Google (Picker JS) ne s'affiche plus dans une WebView, d'où le sélecteur natif.

## Préparer l'environnement

1. Node 24 ou plus (testé avec Node 26).
2. Android Studio (2026.1.4 ou plus pour Capacitor 9), SDK Android API 37, deux téléphones réels pour tester le partage.
3. `npm install`

## Configurer Google Cloud (une fois, pour la synchro)

Dans un projet Google Cloud dédié :

1. Activer l'API **Google Drive**.
2. Écran de consentement OAuth : type « Externe », mode Test, ajouter comme utilisateurs de test les comptes Google des testeurs. Déclarer le scope `.../auth/drive.file` (non sensible : pas d'audit).
3. Créer un identifiant OAuth de type **Android** : nom de paquet `org.pousse.app`, empreinte SHA-1 de la clé de debug :
   ```sh
   cd android && ./gradlew signingReport
   ```
   Un identifiant Android par clé de signature (debug, release, signature Play).
4. Aucun identifiant ni clé d'API n'est à copier dans le code : `AuthorizationClient` reconnaît l'app par son nom de paquet et son SHA-1.

Erreur `Developer console is not set up correctly` : SHA-1 ou nom de paquet incorrect (les changements peuvent mettre du temps à se propager).

## Lancer

```sh
npm run build && npx cap sync android
npx cap run android        # ou ouvrir le dossier android/ dans Android Studio
npm test                   # tests unitaires (chiffrement, carnet, synchro entre deux appareils simulés…)
npm start                  # version web de développement (sans synchro : la connexion Google est native)
```

## Tester le partage entre deux parents (deux comptes Google)

Téléphone A (compte A) :

1. Créer le carnet et un enfant, saisir une mesure.
2. Réglages → « Synchroniser et inviter l'autre parent » → « Connecter Google Drive ». Vérifier sur drive.google.com que le dossier `Pousse-Carnet-…` ne contient que des fichiers illisibles.
3. Saisir l'adresse Gmail du compte B → « Partager le dossier ».
4. « Afficher le QR code ».

Téléphone B (compte B) :

5. Créer son propre coffre (Bienvenue → clé de secours), puis sur l'écran du profil : « Rejoindre son carnet ».
6. Scanner le QR code de A.
7. « Continuer avec Google », puis choisir le dossier `Pousse-Carnet-…` dans le sélecteur.
8. Vérifier que l'enfant et la mesure de A apparaissent.

Synchro dans la durée (le point décisif, voir `docs/prototype-v0.md`) :

9. A saisit une nouvelle mesure ; B la voit-il sans repasser par le sélecteur ?
10. B saisit une mesure ; A la voit-il ?
11. A supprime une entrée ; elle disparaît sur B et du dossier Drive.

L'état de la synchro s'affiche sous le prénom, sur l'accueil ; un échec affiche un bandeau. Reporter les résultats dans `docs/prototype-v0.md`.

## Limites connues

- Android uniquement pour la synchro (le plugin de connexion Google n'existe pas encore pour iOS).
- Le QR code contient la clé du carnet et l'identifiant du dossier, sans expiration : il ne se montre qu'en face à face.
- Le profil de l'enfant est remplacé en entier lors de la synchro : le plus récent l'emporte.
- `org.pousse.app` est un identifiant provisoire, à confirmer avec le dépôt du nom.

## Intégration continue

Trois workflows dans `.github/workflows/` :
- `ci.yml` (chaque push et pull request) : vérification des types, tests, build de l'app (aussi sous `/app/`), contrôle du serveur auto-hébergé (shellcheck, Compose, image d'administration) et APK debug en artefact.
- `release.yml` : pousser une étiquette `v*` (`git tag v1.1.0 && git push --tags`) crée la publication GitHub avec l'APK.
- `deploy-web.yml` : déploiement manuel de la version web sur votre serveur (secrets `DEPLOY_*`, voir le fichier).

Les APK de la CI sont signés avec la clé de debug du runner : la connexion Google Drive n'y fonctionne pas (SHA-1 inconnu de Google Cloud). Pour Drive, construisez l'APK sur votre machine ou ajoutez une clé de signature stable.
