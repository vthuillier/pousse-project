# Architecture de la v1

21 décembre 2026. La v1 est l'app locale. La synchronisation (début de la v2) est en place avec Google Drive : voir la section « Synchronisation ». Le prototype v0 a été retiré ; ses enseignements sont dans `docs/prototype-v0.md`.

## Pile

Angular 22 (composants standalone, signaux, sans zone.js), Capacitor 9 (Android d'abord), TypeScript strict.

| Besoin | Bibliothèque |
| --- | --- |
| Crypto | `libsodium-wrappers-sumo` (XChaCha20-Poly1305, Argon2id, BLAKE2b) |
| Base locale | `@capacitor-community/sqlite` 9 (SQLCipher sur Android) ; sur le web, `jeep-sqlite` + `sql.js` (développement seulement) |
| Fichiers chiffrés (photos) | `@capacitor/filesystem` |
| Photos | `@capacitor/camera` |
| Biométrie | `@capgo/capacitor-native-biometric` (clé du coffre dans le Keystore) |
| Rappels | `@capacitor/local-notifications` |
| Partage de fichiers | `@capacitor/share` + `@capacitor/filesystem` |
| PDF | `pdf-lib` + `@pdf-lib/fontkit` (polices Nunito/Fredoka embarquées) |
| Icônes | `lucide` via `src/app/shared/icon.ts` |
| Polices | `@fontsource/fredoka`, `@fontsource/nunito` (aucun appel réseau) |
| QR (invitation) | `qrcode`, `barcode-detector` (zxing-wasm local) |

Interdits : SDK d'analytics, de publicité ou de crash reporting ; appel réseau vers un CDN ou un service tiers (polices, wasm, images) ; crypto maison ; donnée médicale inventée.

## Arborescence

```
src/app/
  core/            modèle, contrats, projection, coffre, stockage chiffré, export (propriétaire : cœur)
    model.ts       types du domaine : CONTRAT PARTAGÉ
    services.ts    VaultService, CarnetService : CONTRAT PARTAGÉ
    projection.ts  événements -> vue (corrections, suppressions)
    memory-services.ts  implémentations en mémoire (tests, développement)
  features/
    contracts.ts   ReferentielsService, UpcomingService, RemindersService, PdfService, ExportService : CONTRAT PARTAGÉ
  referentiels/    types.ts (CONTRAT), growth.ts (calculs LMS), service de chargement (propriétaire : référentiels)
  shared/          composants réutilisables (icon.ts)
  pages/<écran>/   un dossier par écran
  sync/            synchro : stockage interchangeable, Google Drive, moteur, service, invitation
referentiels/      fichiers JSON sourcés, copiés dans l'app sous /referentiels/
public/illustrations/  images générées (propriétaire : images)
```

Un fichier marqué CONTRAT PARTAGÉ ne se modifie pas sans accord de l'orchestrateur : signaler le besoin dans le compte rendu.

## Données

- Le carnet est une suite d'événements immuables (`BookEvent`, `core/model.ts`). Modifier = événement `correction` ; supprimer = événement `deletion` + destruction de la clé de l'entrée et des médias.
- La vue (`Entry[]`) est recalculée par `project()` au déverrouillage et après chaque écriture.
- Profil de l'enfant : enregistrement chiffré à part, remplacé à chaque modification.

### Hiérarchie des clés (sur l'appareil)

```
clé du coffre (256 bits, aléatoire)
  enveloppée par : clé de secours (6 mots, Argon2id) et Keystore Android (biométrie)
  └── clé du carnet (une par enfant)
        └── clés de section : health, memories
              └── clé par entrée (événement ou média) : crypto-shredding
```

Chaque enveloppe : XChaCha20-Poly1305, nonce aléatoire de 24 octets, identifiant de l'objet en donnée associée.

### Âges

- Courbes : âge corrigé si `gestationalWeeks < 37`, jusqu'à 24 mois d'âge réel (réglage documenté).
- Vaccins et examens : toujours l'âge réel.

## Règles d'interface

- Français, textes clairs ; afficher, jamais interpréter : aucun message du type « courbe anormale ».
- Mention permanente sur les écrans santé et croissance : « Ces informations ne remplacent pas l'avis d'un professionnel de santé. »
- Projection de croissance : même z-score que la dernière mesure, pointillés, mention « tendance possible d'après les mesures saisies, pas un avis médical ».
- Chaque référentiel affiché indique sa version, sa date et sa source, et « non relu par un professionnel » tant que `status` vaut `transcrit-non-relu`.
- Cibles tactiles ≥ 44 px, contraste ≥ 4,5:1, classes de `src/styles.css`, couleurs par domaine (`design/README.md`).
- Saisie d'une mesure en ~10 secondes : valeurs par défaut « Aujourd'hui » et « Moi », clavier numérique.
- Mouvement (`src/app/shared/motion.ts`, section « Mouvement » de `src/styles.css`) : écran d'ouverture en HTML/CSS dans `src/index.html` ; transitions entre écrans par les View Transitions du routeur, dont le sens (avant, retour, onglet, ouverture du carnet, changement d'enfant) est posé sur `html[data-vt]` ; entrée en cascade avec la classe `rise` ; la pastille de l'enfant (`view-transition-name: child-avatar`) voyage entre l'écran de bienvenue, le menu des enfants et l'en-tête de l'accueil. Tout est coupé si le téléphone demande moins d'animations.

## Compagnon et grossesse

- Compagnon : un petit kangourou (`src/app/shared/compagnon.ts`, images `public/compagnon/<pose>.webp`). Poses : coucou, endormi, fete, photo, attente, lecture, croissance, calendrier, nuage, partage. Il accueille (écran d'ouverture, mot du jour sur l'accueil, choix de l'enfant), habille les écrans vides et fête les arrivées. Il ne commente jamais une mesure ni une donnée de santé. Images générées en local (Atelier), détourées, puis compressées en WebP.
- Plusieurs enfants : après le déverrouillage, l'écran `choisir` demande lequel ouvrir ; sur l'accueil, un glissement horizontal (événements tactiles) passe d'un enfant à l'autre.
- Bébé attendu : `ChildProfile.expected` (voir `docs/format-v1.md`). L'accueil montre le mois de grossesse et l'avancement jusqu'à la date prévue ; `pages/grossesse` place les étapes du référentiel `suivi-grossesse` sur les dates de la famille (mois civils depuis le début de grossesse) ; `pages/naissance` transforme le carnet en carnet d'enfant. Avant la naissance, croissance, vaccins, examens de l'enfant et fiche d'urgence sont masqués.

## Version web

`ng build --base-href /app/`, servie par nginx sous `/app/` à côté du serveur WebDAV (`serveur/publier-web.sh`). Magasin IndexedDB (`core/store.ts`), 6 mots à chaque visite, sans biométrie ni notifications. La CSP interdit les scripts externes ; les deux scripts en ligne de `index.html` sont autorisés par empreinte, recalculée à chaque publication.

## Rappels et agenda

- `features/reminders.service.ts` : notifications locales pour **tous** les enfants (`UpcomingService.forReminders`), replanifiées à chaque changement ; réglages propres au téléphone (types, délai) dans `pages/rappels`. Texte sans donnée médicale : prénom et moment, jamais l'objet.
- `features/agenda.ts` : « Ajouter à mon agenda » sur un rendez-vous prévu. Android : écran de création d'événement de l'agenda (plugin natif `AgendaPlugin`, sans autorisation) ; ailleurs : fichier `.ics`. La note libre n'est jamais copiée ; l'écran prévient que l'événement n'est plus chiffré.

## Synchronisation

- `sync/storage.ts` : interface `SyncStorage` (lister, lire, écrire, supprimer, quota) et `MemoryStorage` pour les tests. `sync/drive.ts` : Google Drive, scope `drive.file` seul, jeton obtenu par le plugin natif `DriveAuthPlugin` (Android).
- `sync/sync-engine.ts` : publier un carnet, le rejoindre, un cycle de synchro. Indépendant d'Angular, testé avec deux appareils simulés (`sync-engine.spec.ts`).
- Le carnet (`SecureCarnetService`) implémente `SyncBridge` (`sync/bridge.ts`) : la synchro ne manipule que des enregistrements chiffrés, que le carnet vérifie en les ouvrant avant de les garder.
- `sync/sync.service.ts` : cycles automatiques (déverrouillage, 4 s après une saisie, retour dans l'app, retour du réseau), jamais de fenêtre Google sans action de l'utilisateur, état visible sur l'accueil et alerte au-delà de 90 % du stockage.
- Écrans : `pages/synchro` (connexion, état, invitation, arrêt) et `pages/rejoindre` (scan du QR, sélecteur Google).
- Format du dossier : `docs/format-v1.md`, §4.
- `sync/webdav.ts` : serveur auto-hébergé de la famille (WebDAV, authentification Basic, https obligatoire). Identifiants gardés dans l'état de synchro, chiffré dans la base. L'invitation (QR) d'un carnet sur serveur porte l'adresse, l'identifiant et le mot de passe. Serveur et guide : `serveur/`, `docs/auto-hebergement.md`. Test de bout en bout contre un vrai serveur : `sync/webdav.e2e.spec.ts` (ignoré sans `POUSSE_E2E_URL`).
- Limite connue : le profil de l'enfant est remplacé en entier, le plus récent l'emporte. Deux modifications hors ligne de champs différents du profil ne se fusionnent pas.
- Point à valider sur téléphones : avec `drive.file`, le second parent voit-il les fichiers écrits par le premier après avoir désigné le dossier ? (voir `docs/prototype-v0.md`).

## Répartition

| Brique | Fichiers |
| --- | --- |
| Cœur | `src/app/core/**` (sauf contrats), `src/app/features/export.service.ts`, Android natif lié à SQLite et biométrie |
| Référentiels | `referentiels/**`, `src/app/referentiels/**` (sauf `types.ts`), `scripts/referentiels/**` |
| Écrans A | pages `bienvenue`, `cle-secours`, `creer-profil`, `deverrouiller`, `accueil`, `fil`, `ajouter`, `souvenirs`, `entree`, `enfant`, `reglages` ; `src/app/shared/**` (ajouts) |
| Santé | pages `croissance`, `sante`, `urgence` ; `src/app/features/upcoming.service.ts`, `reminders.service.ts`, `pdf.service.ts` |
| Images | `public/illustrations/**`, icône et écran de lancement Android |

Fichiers communs (`app.config.ts`, `app.routes.ts`, `app.ts`, `package.json`, `angular.json`, `styles.css`) : orchestrateur seulement.

## Vérifications du 21 décembre 2026

Sur émulateur Android 17 (API 37, arm64, Google Play), APK de debug, pilotage par les outils de développement du WebView :

| Point | Résultat |
| --- | --- |
| Création du carnet, Argon2id (64 Mio) et coffre | OK. Déverrouillage par les 6 mots en 0,55 s |
| Base SQLCipher | Fichier `databases/pousseSQLite.db` opaque (pas d'en-tête SQLite) |
| Photos (caméra) | Chiffrées dans `files/media/*.orig` et `*.thumb`. La copie JPEG en clair du plugin est effacée juste après lecture |
| Exports PDF et JSON | Écrits dans `cache/exports/`, partagés par la feuille système, puis purgés : avant chaque export, 5 min après et à chaque démarrage |
| Rappels locaux | Planifiés après accord, sans donnée médicale, regroupés par jour. Alarmes inexactes (sinon Android ouvre l'écran « Alarmes et rappels ») |
| Biométrie | Absente sur l'émulateur : l'étape est sautée et les réglages l'indiquent. **Pas testée avec une empreinte réelle** |
| Âge corrigé (né à 32 SA) | Courbes en âge corrigé, vaccins en âge réel |
| Réinstallation de l'APK | Données conservées |

Corrigé pendant ces essais :
- le retour arrière pouvait sortir du document et reverrouiller le carnet. `NavBack` tient désormais sa propre pile ;
- une seconde demande d'autorisation de notification faisait planter le plugin. Une seule demande par session, avec un délai de garde ;
- après un déverrouillage, l'app revient à l'écran demandé.

Reste à vérifier sur un vrai téléphone : biométrie (Keystore), réception effective d'une notification, sélection dans la galerie, temps d'Argon2id sur un appareil d'entrée de gamme.
