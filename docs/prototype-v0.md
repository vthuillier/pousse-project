# Prototype v0 : synchronisation chiffrée via Google Drive

21 décembre 2026 · **L'écran de test v0 a été retiré de l'app** : la synchro réelle (Réglages → Partage et synchronisation) le remplace, et les tests restants se font avec elle. Ce document garde les enseignements du prototype.

**Version provisoire.** Le code est écrit et compile côté web, mais il n'a pas encore été testé sur des appareils. Les sections « Résultats » sont à remplir après le protocole de test décrit dans [`README.md`](../README.md).

## Ce qui a été construit

- Une app Angular 22 + Capacitor 9 nommée Pousse (Android), avec un seul écran de test (racine du dépôt).
- Connexion Google avec le scope `drive.file` seul, via un plugin Capacitor local qui appelle `AuthorizationClient` (Google Identity Services, `play-services-auth` 22.0.0).
- Clé de carnet aléatoire de 256 bits (`crypto_aead_xchacha20poly1305_ietf_keygen`), stockée localement.
- Création de `Carnet-test/` et `Carnet-test/events/` sur Drive, écriture d'un `manifest.enc` et d'un événement « mesure » chiffré en XChaCha20-Poly1305. La valeur de la mesure est saisie par le testeur ; aucune donnée n'est inventée.
- Partage du dossier en écriture avec le compte Google de l'autre parent, depuis l'app (`permissions.create`).
- Affichage de la clé en QR code ; scan par la caméra avec zxing-wasm.
- Sélecteur Google **natif** (dossier ou fichiers), puis lecture et déchiffrement, avec un journal détaillé de chaque appel Drive.
- Tests unitaires du chiffrement : chiffrer puis déchiffrer, refus d'une mauvaise clé, refus d'un identifiant altéré.

Format d'un fichier dans `events/` :

```json
{ "v": 1, "alg": "xchacha20poly1305-ietf", "id": "<uuid v7>", "nonce": "<base64url>", "ct": "<base64url>" }
```

L'identifiant de l'événement est lié au chiffré comme donnée associée : on ne peut pas faire passer un fichier pour un autre.

## Ce que la documentation a déjà appris (avant tout test)

### Le sélecteur web Google ne fonctionne plus dans une WebView

La page officielle du Google Picker indique pour les applications mobiles : « Can no longer be displayed within an embedded webview ». Le Picker JavaScript est donc exclu dans une app Capacitor. Google propose à la place un sélecteur natif déclenché par `AuthorizationClient` avec des paramètres de ressource (`PICKER_OAUTH_TRIGGER`, `PICKER_ALLOW_FOLDER_SELECTION`, `PICKER_ALLOW_MULTIPLE`…) ; les identifiants choisis reviennent dans `picked_file_ids`.

- Source : https://developers.google.com/workspace/drive/picker/guides/overview et https://developers.google.com/workspace/drive/picker/guides/desktop-mobile-picker
- Conséquence : un petit plugin natif par plateforme (Android fait ; iOS à écrire en v2).
- Incertitude : la valeur attendue pour `PICKER_OAUTH_TRIGGER` n'est pas documentée côté Android ; le prototype envoie `"true"`.

### Risque principal : `drive.file` et un dossier partagé entre deux comptes

La documentation des scopes dit seulement que `drive.file` donne accès aux fichiers « que vous ouvrez avec une app ou que l'utilisateur partage avec une app via le Google Picker ». Rien d'officiel sur les dossiers. Les retours publics récents (fin 2026) concordent :

- choisir un dossier donne accès au dossier, **pas aux fichiers qu'il contient** ;
- l'accès `drive.file` est par utilisateur et par fichier : un fichier écrit par l'app du parent A n'est pas lisible par l'app du parent B tant que B ne l'a pas désigné.

Sources (non officielles) : https://github.com/shitikanth/calibre-cloud/issues/156, https://nango.dev/blog/fix-google-drive-api-404-file-not-found/, https://discuss.google.dev/t/google-drive-sheets-api-with-drive-file-scope-on-shared-folder-files/402266

Si les tests le confirment, le parent B ne verrait jamais les événements écrits par A après le sélecteur, ce qui rend la synchro par Drive avec `drive.file` seul **inutilisable telle que prévue**. Les étapes 8 à 12 du protocole servent exactement à trancher ce point.

### Autres points

- **Scan de QR code** : ML Kit est écarté. Ses conditions prévoient l'envoi à Google de métriques d'usage, sans option pour le désactiver, ce qui contredit le principe 7. Le prototype utilise zxing-wasm, avec le `.wasm` embarqué dans l'app (par défaut, la bibliothèque le télécharge depuis un CDN).
- **Caméra dans la WebView** : Capacitor relaie lui-même la demande de permission ; seule la permission `CAMERA` du manifeste est nécessaire.
- **libsodium** : `crypto_pwhash` (Argon2id) n'existe que dans la version « sumo » de `libsodium-wrappers`. Le prototype l'utilise déjà. Bundle initial d'environ 900 ko, dont environ 560 ko pour libsodium sumo (Wasm inclus).
- **Plugin de connexion** : `@codetrix-studio/capacitor-google-auth` est abandonné. `@capgo/capacitor-social-login` fonctionne, mais embarque d'autres fournisseurs (le SDK Facebook doit être exclu explicitement) ; un plugin local de ~150 lignes suffit et n'ajoute aucune dépendance.
- **CORS** : les appels Drive REST se font par `fetch` depuis `https://localhost`. Repli prévu si bloqué : `CapacitorHttp` (requêtes natives).

## Résultats des tests sur appareils

À remplir. Pour chaque ligne : OK, KO (avec le message d'erreur du journal) ou non testé.

| Étape | Résultat | Remarque |
| --- | --- | --- |
| Connexion Google, jeton `drive.file` seul | OK | Appareil A (vrai téléphone Android), 21/12. Scope renvoyé : `drive.file` uniquement |
| Création de `Carnet-test/` et écriture chiffrée | OK | Appareil A : dossier, `events/`, `manifest.enc` et un événement de 599 octets |
| Fichier illisible vu depuis drive.google.com | | |
| Partage du dossier depuis l'app | | |
| QR code affiché puis scanné | | |
| B lit sans sélecteur (attendu : 404) | | |
| Sélecteur natif : choix d'un dossier | | |
| B lit le contenu après choix du dossier | | |
| Sélecteur natif : choix de fichiers | à refaire | Appareil A : le sélecteur s'ouvre ; code 16 « Cancelled by user » = annulation volontaire du testeur. À refaire après écriture |
| B lit un fichier désigné | | |
| B voit une mesure écrite plus tard par A | | |
| A voit une mesure écrite par B | | |
| Appels Drive depuis la WebView (CORS) | OK | `fetch` direct depuis la WebView, sans repli `CapacitorHttp` |
| Quota lisible | OK | 4929 Mo utilisés sur 16106 Mo |

## Ce qui a bloqué

À remplir après les tests.

## Ce que ça change pour la v2

À confirmer par les tests. Si `drive.file` ne donne pas accès aux fichiers écrits par l'autre parent, les options sont :

1. **Un compte Google par carnet** plutôt qu'un compte par parent : simple, mais les deux parents partagent un mot de passe ; contraire à l'esprit « propriétaires à égalité ».
2. **Scope `drive` ou `drive.readonly`** : scopes restreints, qui imposent une vérification Google et une évaluation de sécurité (CASA), à renouveler. Lourd pour un projet porté par une personne, et l'app verrait tout le Drive.
3. **Désigner chaque nouveau fichier via le sélecteur** : inutilisable au quotidien.
4. **Faire passer Drive au second plan** : WebDAV (Nextcloud, NAS) et dossier local synchronisé (Syncthing) n'ont pas ce problème. Drive resterait possible pour un parent seul (sauvegarde) ou avec un compte partagé.
5. **Un seul fichier par carnet, réécrit** : désigné une fois via le sélecteur ; mais cela contredit le modèle en ajout seul et l'absence de conflit.

Le sélecteur web étant exclu, la page de la famille élargie (lecture dans un navigateur) ne peut de toute façon pas s'appuyer sur Drive : il faudra l'héberger ailleurs, ce qui rejoint la question CORS déjà ouverte.
