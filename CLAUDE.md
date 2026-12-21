# Pousse

Pousse est une application mobile open source qui sert de carnet de suivi d'un enfant, de la naissance à l'âge adulte : croissance, vaccins, rendez-vous médicaux, souvenirs et photos, partagés avec la famille. Les familles l'installent elles-mêmes, sans dépendre d'un service tiers. Tout est chiffré de bout en bout.

Documents de référence dans ce dépôt :
- `docs/conception.md` : le document de conception complet (à lire avant toute décision d'architecture).
- `design/README.md` : les maquettes, le code couleur, la typographie et la liste des écrans.
- `referentiels/README.md` : le format des fichiers de référence médicaux.
- `prompts/demarrage.md` : la première tâche à réaliser.

## Principes non négociables

1. Les données appartiennent à la famille. Le projet n'y a jamais accès.
2. Tout ce qui quitte un appareil est chiffré avant de partir. Un stockage tiers ne voit que des fichiers illisibles.
3. Local d'abord : l'app fonctionne entièrement hors ligne. La synchronisation est un plus, jamais une condition.
4. Pensé pour durer 18 ans et plus : format ouvert, documenté et versionné, export complet.
5. Saisir une mesure ou une photo doit prendre environ 10 secondes.
6. Afficher, jamais interpréter : l'app montre les données et les référentiels officiels, sans diagnostic ni alerte médicale.
7. Aucune publicité, aucun SDK de tracking ou d'analytics tiers, aucune revente de données.

## Stack

| Couche | Choix |
| --- | --- |
| Interface | Angular ou React (décision ouverte, demander à Valentin), empaqueté avec Capacitor pour Android et iOS |
| Langage | TypeScript |
| Base locale | SQLite chiffrée (SQLCipher) |
| Cryptographie | libsodium uniquement (XChaCha20-Poly1305, Argon2id). Jamais de crypto maison |
| Notifications | Notifications locales (pas de serveur de push) |
| Desktop (v3) | Tauri |
| Licence | AGPL v3 |

Vérifier la documentation à jour de chaque bibliothèque (Capacitor, plugins SQLite, libsodium-wrappers, Google Drive API) avant de l'utiliser.

## Architecture

- Chaque appareil porte une base complète et chiffrée. Le stockage de la famille ne sert qu'à faire circuler des fichiers chiffrés.
- Modèle en **ajout seul** : le carnet est une suite d'événements immuables. Modifier crée un événement de correction, supprimer crée un événement de suppression et détruit la clé de l'entrée. La base locale est une vue calculée.
- Couche de stockage interchangeable : une interface avec `list`, `read`, `write`, `delete`, et des implémentations Google Drive (scope `drive.file`), dossier local, WebDAV, puis iCloud.

Format d'un événement (à préciser dans un schéma JSON versionné) :

```json
{
  "id": "uuid-v7",
  "schema": 1,
  "childId": "uuid",
  "type": "measure | vaccine | appointment | exam | treatment | allergy | memory | photo | document | correction | deletion",
  "occurredAt": "2026-12-09",
  "occurredPrecision": "day | month | year",
  "recordedAt": "2026-12-09T18:42:00Z",
  "authorId": "uuid",
  "section": "health | memories",
  "payload": {}
}
```

Dossier de synchronisation :

```
Carnet-<id>/
  manifest.enc   version du format, identifiant du carnet
  events/        un fichier chiffré par événement, jamais modifié
  media/         photos et documents chiffrés, miniature + original
  keys/          clés de section chiffrées pour chaque membre
```

## Chiffrement

- Une clé aléatoire de 256 bits par carnet, protégée sur l'appareil par Argon2id et le verrou biométrique.
- Clés de section : `health` et `memories`. La famille élargie ne reçoit que `memories`.
- Une clé par entrée, chiffrée par la clé de section. Supprimer cette clé rend l'entrée illisible (crypto-shredding), et le fichier est aussi effacé du stockage de synchro.
- Clé de récupération affichée à la création, à imprimer.
- Partage de la clé par QR code ou lien à usage unique, jamais par le stockage en clair.
- Exception décidée par Valentin (21 déc. 2026) : avec le serveur auto-hébergé, la clé du carnet peut être déposée sur le serveur **verrouillée par un mot de passe de récupération** (Argon2id sur l'appareil, XChaCha20-Poly1305, fichier `recovery.enc`, 14 caractères au moins). Le mot de passe ne quitte jamais l'appareil ; le serveur ne garde qu'une enveloppe chiffrée. Jamais pour Google Drive.
- Comptes du serveur auto-hébergé : pas d'inscription ouverte. Le premier administrateur se crée avec un code d'installation à usage unique ; les autres familles arrivent par invitation à usage unique créée par l'administrateur (service `serveur/admin/`). Le serveur ne voit que des noms de compte et la place occupée.

## Règles produit à respecter dans le code

- L'app n'efface jamais de données sur l'appareil d'un autre membre. Retirer un parent coupe seulement la synchro.
- Les deux parents sont propriétaires à égalité.
- Prématurés : âge corrigé pour les courbes de croissance (jusqu'à 2 ans environ), âge réel pour les vaccins.
- Projection de croissance : prolonger le couloir actuel (z-score sur la courbe de référence), jamais une extrapolation linéaire. Toujours accompagnée de la mention « tendance possible d'après les mesures saisies, pas un avis médical ».
- Toute donnée médicale de référence vient de `referentiels/`, avec sa version, sa date et sa source affichées dans l'app.
- Alerter quand le stockage de synchro est presque plein ; ne jamais échouer en silence.
- Statistiques : opt-in, décochées par défaut, ping hebdomadaire sans identifiant (version, plateforme, nombre d'enfants arrondi, type de stockage). Aucune donnée de l'enfant.
- La fiche d'urgence PDF est générée sur l'appareil ; avertir qu'une fois partagée elle n'est plus chiffrée.

## Ce qu'il ne faut jamais faire

- Inventer des données médicales (calendrier vaccinal, courbes, seuils). Si un référentiel manque, laisser un TODO et le signaler.
- Envoyer une donnée de l'enfant en clair, ou vers un serveur du projet.
- Ajouter un SDK tiers de publicité, d'analytics ou de crash reporting qui envoie des données.
- Écrire sa propre primitive cryptographique.

## Interface

- Interface en français, textes externalisés pour permettre d'autres langues.
- Suivre le code couleur et la typographie de `design/README.md` et `design/tokens.json`.
- Cibles tactiles d'au moins 44 px, contraste d'au moins 4,5:1 pour le texte.

## Roadmap

1. **v0, prototype de synchro (2 jours)** : voir `prompts/demarrage.md`.
2. **v1, app locale** : profil, timeline, saisie rapide, courbes OMS, vaccins, rendez-vous, rappels, chiffrement, clé de secours, fiche d'urgence, export PDF et JSON.
3. **v2, synchro et partage** : stockage pluggable, invitation par QR code, clés par section, liens famille en lecture seule, statistiques opt-in.
4. **v3, durabilité** : révocation et rotation des clés, transfert à l'enfant majeur, récupération sociale (Shamir), iCloud, desktop Tauri.

## Décisions encore ouvertes

- Angular ou React pour l'interface.
- Vérifier que le nom « Pousse » est libre (INPI classes 9 et 42, stores, domaines) avant de déposer la marque.
- Hébergement de la page web de consultation pour la famille élargie (Google Drive sert mal les fichiers aux pages web à cause de CORS).
- Licence des courbes françaises AFPA-Inserm 2018 : en attendant, courbes OMS uniquement.
