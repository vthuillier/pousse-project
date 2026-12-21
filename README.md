# Pousse

Carnet de suivi d'un enfant, open source, local d'abord et chiffré de bout en bout. Voir `CLAUDE.md` et `docs/conception.md`.

Le code actuel est le **prototype v0** (synchro chiffrée via Google Drive).

Prototype qui valide la synchronisation chiffrée entre deux appareils Android via Google Drive, avec le scope `drive.file` seul. 

Compte rendu : [`docs/prototype-v0.md`](docs/prototype-v0.md).

## Pile

| Élément | Version | Rôle |
| --- | --- | --- |
| Angular | 22.3 (zoneless, composants standalone) | Écran de test |
| Capacitor | 9.2 | Empaquetage Android |
| libsodium-wrappers-sumo | 0.8.4 (libsodium 1.0.22) | XChaCha20-Poly1305 ; sumo pour disposer d'Argon2id en v1 |
| play-services-auth | 22.0.0 | `AuthorizationClient` : jeton `drive.file` et sélecteur Google natif |
| qrcode | 1.5.4 | Affichage du QR code |
| barcode-detector (ponyfill) + zxing-wasm | 3.2.6 | Scan du QR code, sans ML Kit (qui envoie des métriques à Google). Le `.wasm` est servi par l'app |

Pas de plugin de connexion tiers : un plugin Capacitor local de ~150 lignes (`android/app/src/main/java/org/pousse/app/DriveAuthPlugin.java`) appelle directement l'API Google. Le sélecteur web Google (Picker JS) ne s'affiche plus dans une WebView, d'où le sélecteur natif.

## Fichiers

- `src/app/crypto.ts` : chiffrement des événements (enveloppe JSON versionnée, identifiant de l'événement en donnée associée).
- `src/app/drive.ts` : client Drive REST v3 (`fetch` + jeton Bearer).
- `src/app/events.ts` : format d'un événement (voir `CLAUDE.md`).
- `src/app/drive-auth.ts` : pont vers le plugin natif.
- `src/app/qr-scanner.ts` : scan par la caméra de la WebView.
- `src/app/app.*` : l'écran de test unique, avec un journal copiable.

## Préparer l'environnement

1. Node 24 ou plus (testé avec Node 26).
2. Android Studio (2026.1.4 ou plus pour Capacitor 9), SDK Android API 37, un émulateur avec Google Play ou, mieux, deux téléphones réels.
3. `npm install`

## Configurer Google Cloud (une fois)

Dans un projet Google Cloud dédié :

1. Activer l'API **Google Drive**.
2. Écran de consentement OAuth : type « Externe », mode Test, ajouter comme utilisateurs de test les deux comptes Google des testeurs. Déclarer le scope `.../auth/drive.file` (non sensible : pas d'audit).
3. Créer un identifiant OAuth de type **Android** : nom de paquet `org.pousse.app`, empreinte SHA-1 de la clé de debug :
   ```sh
   cd android && ./gradlew signingReport
   ```
   Un identifiant Android par clé de signature (debug, release, signature Play).
4. Aucun identifiant ni clé d'API n'est à copier dans le code : `AuthorizationClient` reconnaît l'app par son nom de paquet et son SHA-1.

Les changements de configuration peuvent mettre du temps à se propager. Erreur `Developer console is not set up correctly` : SHA-1 ou nom de paquet incorrect.

## Lancer

```sh
npm run build && npx cap sync android
npx cap run android        # ou ouvrir le dossier android/ dans Android Studio
npm test                   # tests du chiffrement
```

## Protocole de test (deux comptes Google différents)

Appareil A (compte A) :

1. Se connecter à Google.
2. Générer une nouvelle clé.
3. Saisir une mesure, puis « Écrire l'événement chiffré sur Drive ». Vérifier sur drive.google.com que `Carnet-test/events/` contient un fichier illisible.
4. Partager le dossier avec le compte B.
5. Afficher la clé en QR code.

Appareil B (compte B) :

6. Scanner le QR code (ou coller son contenu pour un test sur émulateur).
7. Se connecter à Google.
8. « Lire et déchiffrer » **avant** le sélecteur : mesure ce que `drive.file` permet sans désignation (attendu : HTTP 404).
9. « Choisir le dossier partagé », puis « Lire et déchiffrer ».
10. Si l'événement reste invisible : « Choisir des fichiers », désigner le fichier dans `events/`, puis relire.

Puis, pour la synchro dans la durée :

11. A écrit une seconde mesure ; B relit sans repasser par le sélecteur.
12. B écrit une mesure dans le dossier partagé ; A relit.

Copier le journal à chaque étape et reporter les résultats dans `docs/prototype-v0.md`.

## Limites assumées du prototype

- La clé du carnet est stockée en clair dans les préférences de l'app. En v1 : Argon2id, Keystore Android, verrou biométrique.
- Chiffrement direct avec la clé du carnet : pas encore de clés de section ni de clé par entrée.
- Le QR code contient la clé et l'identifiant du dossier, sans expiration.
- `org.pousse.app` est un identifiant provisoire, à confirmer avec le dépôt du nom.
- Android uniquement ; pas de version iOS ni web du plugin.
