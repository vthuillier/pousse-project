# Format de données Pousse, version 1

Ce document suffit, avec un outil de cryptographie standard (libsodium) et un éditeur JSON, à relire un carnet Pousse dans 20 ans. Il décrit quatre formats : l'événement, l'archive d'export (lisible sans clé), l'enveloppe chiffrée (pour relire une base ou des fichiers chiffrés avec la clé de secours) et le dossier de synchronisation.

Tous les textes sont en UTF-8. Les dates sont au format ISO 8601. Les identifiants sont des UUID v7.

## 1. Événement

Le carnet est une suite d'événements immuables (ajout seul). Un événement n'est jamais modifié : on ajoute un événement de correction ou de suppression.

```json
{
  "id": "0192f1c2-7b1e-7c3a-9d0e-5a1b2c3d4e5f",
  "schema": 1,
  "childId": "uuid",
  "type": "measure",
  "occurredAt": "2026-12-09",
  "occurredPrecision": "day",
  "recordedAt": "2026-12-09T18:42:00Z",
  "authorId": "uuid",
  "section": "health",
  "payload": {}
}
```

| Champ | Sens |
| --- | --- |
| `id` | UUID v7 ; l'ordre des identifiants suit l'ordre de création |
| `schema` | version du format de l'événement (1) |
| `childId` | enfant concerné |
| `type` | `measure`, `vaccine`, `appointment`, `exam`, `treatment`, `allergy`, `memory`, `photo`, `document`, `correction`, `deletion` |
| `occurredAt` | date vécue : `AAAA-MM-JJ`, `AAAA-MM` ou `AAAA` selon `occurredPrecision` (`day`, `month`, `year`) |
| `recordedAt` | date de saisie, UTC |
| `authorId` | pseudonyme aléatoire de l'appareil qui a saisi |
| `section` | `health` ou `memories` (la famille élargie ne reçoit que `memories`) |
| `payload` | contenu, selon `type` |

Contenus (`payload`) par type : `measure` (`weightKg`, `heightCm`, `headCircumferenceCm`, `measuredBy`, `note`), `vaccine` (`name`, `stepId`, `productName`, `batchNumber`, `administeredBy`, `note`), `appointment` (`title`, `dateTime`, `professional`, `place`, `reminderMinutesBefore`, `status`, `note`), `exam` (`title`, `examId`, `professional`, `note`, `mediaIds`), `treatment` (`name`, `dosage`, `startDate`, `endDate`, `note`), `allergy` (`substance`, `reaction`, `note`), `memory` (`title`, `text`, `firstTime`, `mediaIds`), `photo` (`mediaIds`, `caption`), `document` (`title`, `kind`, `mediaIds`, `note`). Les définitions exactes sont dans `src/app/core/model.ts`. Les champs absents sont facultatifs.

### Calcul de la vue

Pour relire le carnet, trier les événements par `recordedAt` puis `id`, puis :

1. un événement de contenu crée une entrée ;
2. `correction` (`payload` : `{ "targetId", "payload", "occurredAt"?, "occurredPrecision"? }`) remplace le contenu de l'entrée cible par `payload` (et sa date si elle est fournie) ; une correction dont la cible n'existe pas est ignorée ;
3. `deletion` (`payload` : `{ "targetId" }`) retire l'entrée cible.

Implémentation de référence : `src/app/core/projection.ts`. Pour l'affichage, trier les entrées de la plus récente à la plus ancienne (`occurredAt`, puis `recordedAt`).

Un événement dont la clé a été détruite (suppression) n'existe plus : la cible d'une suppression ou d'une correction peut donc être absente du fichier, c'est normal.

## 2. Archive d'export (JSON, non chiffrée)

Produite par « Exporter » : un fichier par enfant, `*.json`. **Elle contient les données en clair** : la partager ou la stocker, c'est renoncer au chiffrement.

```json
{
  "format": "pousse-export",
  "formatVersion": 1,
  "eventSchema": 1,
  "exportedAt": "2026-12-21T10:00:00.000Z",
  "app": { "name": "Pousse", "version": "1.0.0" },
  "child": { "id": "uuid", "firstName": "…", "birthDate": "AAAA-MM-JJ", "sex": "female|male", "gestationalWeeks": 40, "…": "voir ChildProfile dans model.ts" },
  "events": [ { "…": "événements du §1, du plus ancien au plus récent" } ],
  "media": [
    { "id": "uuid", "mime": "image/jpeg", "width": 2048, "height": 1536, "createdAt": "…", "section": "memories", "dataBase64": "…" }
  ],
  "missingMediaIds": []
}
```

- `events` contient aussi les corrections et les suppressions : appliquer le calcul du §1 pour obtenir la vue.
- **Bébé attendu** : `child.expected = { "pregnancyStart": "AAAA-MM-JJ", "dueDate": "AAAA-MM-JJ", "sexKnown": true|false }`. Tant que ce champ existe, l'enfant n'est pas né : `birthDate` vaut la date prévue d'accouchement, `gestationalWeeks` vaut 40 sans signification, et `sex` n'a de sens que si `sexKnown` est vrai. Les deux dates sont celles données par le médecin ou la sage-femme ; l'app ne les calcule pas. À la naissance, le champ disparaît et `birthDate`, `sex`, `gestationalWeeks` prennent leurs vraies valeurs.
- Les étapes du suivi de grossesse marquées faites sont des événements `exam` dont `payload.examId` est l'identifiant d'étape du référentiel `suivi-grossesse` (`g01-…` à `g08-…`).
- `media[].dataBase64` : octets du fichier (base64 standard), l'original recompressé (JPEG, 2048 px au plus). Les `mediaIds` des événements renvoient à `media[].id`.
- `missingMediaIds` : médias cités mais introuvables (détruits ou absents).

Versionnement : `formatVersion` change quand la structure de l'archive change de façon incompatible ; les ajouts de champs facultatifs ne changent pas la version. Un lecteur doit ignorer les champs inconnus. `eventSchema` est la version des événements contenus.

### Récupération par mot de passe (serveur auto-hébergé)

`<carnet>/recovery.enc`, JSON : `{ "v": 1, "childId", "salt", "ops", "mem", "key" }`. `key` est l'enveloppe (§3, donnée associée `pousse-recovery:<childId>`) de la clé du carnet, chiffrée par une clé Argon2id (`ops`, `mem`, `salt`) dérivée du mot de passe de récupération normalisé NFKC. Un lecteur refuse `mem` hors de 8 à 256 Mo et `ops` hors de 1 à 10.

## 3. Enveloppe chiffrée

Tout ce qui est chiffré sur l'appareil utilise la même enveloppe binaire (XChaCha20-Poly1305 IETF de libsodium) :

```
octet 0        version de l'enveloppe (1)
octets 1..24   nonce aléatoire de 24 octets
octets 25..    texte chiffré suivi de l'étiquette d'authentification (16 octets)
```

La donnée associée (AD, authentifiée mais non stockée) est une chaîne UTF-8 qui identifie l'objet ; déchiffrer avec un autre identifiant échoue. Dans la base, les enveloppes sont encodées en base64 standard.

### Hiérarchie des clés

```
clé du coffre (256 bits aléatoires, jamais stockée en clair)
  ├── enveloppe « clé de secours » : 6 mots -> Argon2id -> enveloppe
  └── clé du carnet (une par enfant)           AD = "carnet:<childId>"
        ├── profil de l'enfant (JSON)          AD = "profile:<childId>"
        └── clés de section                    AD = "section:<childId>:health" ou ":memories"
              ├── clé d'entrée (par événement) AD = "entry-key:<eventId>"
              │     └── événement (JSON)       AD = "event:<eventId>"
              └── clé de média                 AD = "media-key:<mediaId>"
                    ├── métadonnées (JSON)     AD = "media-meta:<mediaId>"
                    └── fichier                AD = "media-file:<mediaId>:thumb" ou ":original"
```

Chaque clé fait 32 octets. Une clé enveloppée est chiffrée par la clé du niveau au-dessus.

**Suppression (crypto-shredding)** : supprimer une entrée détruit sa clé d'entrée et celles de ses corrections, ainsi que les clés et fichiers de ses médias. Les octets chiffrés restants sont illisibles.

### Clé de secours

Six mots de la liste BIP39 française (2048 mots, `src/app/core/wordlist-fr.ts`, source : https://github.com/bitcoin/bips/blob/master/bip-0039/french.txt). Chaque mot correspond à son indice (0 à 2047). Les mots saisis sont normalisés : minuscules, sans accents, sans espaces (donc « Zénith » = « zenith »).

1. Mot de passe = les 6 indices, chacun sur 2 octets big-endian (12 octets).
2. Clé = `crypto_pwhash` (Argon2id 1.3, `crypto_pwhash_ALG_ARGON2ID13`), 32 octets, avec le sel, `opslimit` et `memlimit` stockés dans l'enveloppe JSON.
3. La clé du coffre est déchiffrée avec cette clé ; AD = `vault:recovery:v1`.

Enveloppe stockée (Preferences) :

```json
{ "v": 1, "kdf": "argon2id13", "opslimit": 3, "memlimit": 67108864, "salt": "base64 (16 octets)", "wrapped": "base64 (enveloppe)" }
```

6 mots représentent 66 bits d'entropie : la clé de secours doit être gardée comme un secret (papier, coffre).

### Base locale

Base SQLite (SQLCipher sur Android) `pousse`, version de schéma dans `meta.schema_version` (voir `src/app/core/schema.ts`). Tables : `meta`, `children` (clés enveloppées + profil chiffré), `events` (`data` chiffré, `wrapped_key`), `media`. Les médias sont des fichiers `media/<id>.thumb` et `media/<id>.orig` (enveloppes binaires) dans le dossier de données de l'app. Le secret SQLCipher est dérivé de la clé du coffre (`crypto_kdf`, contexte `dbsecret`, identifiant 1) puis encodé en base64.

### Versionnement et durabilité

- Les versions (`schema`, `formatVersion`, version d'enveloppe, `schema_version`) ne sont jamais réutilisées pour un autre sens. Une nouvelle version d'enveloppe reste lisible par un lecteur qui connaît toutes les versions précédentes.
- Les algorithmes sont standard (XChaCha20-Poly1305, Argon2id, BLAKE2b) et disponibles dans toute bibliothèque libsodium (C, JavaScript, Python avec PyNaCl, Rust, Go, etc.).
- L'archive JSON du §2 est le moyen le plus simple de conserver un carnet : elle se lit avec n'importe quel éditeur de texte.

## 4. Dossier de synchronisation

Un dossier par enfant dans le stockage de la famille (Google Drive aujourd'hui). Il ne contient que des données chiffrées ; avec la clé du carnet, il suffit à reconstruire tout le carnet. Implémentation de référence : `src/app/sync/`.

```
Pousse-Carnet-<8 derniers caractères hexadécimaux de l'id de l'enfant>/
  manifest.enc            enveloppe (§3), clé du carnet, AD = "sync-manifest:<childId>"
  keys/sections.json      { "v": 1, "health": "<base64>", "memories": "<base64>" }
  profile/<uuid v7>.json  { "v": 1, "data": "<base64>" }
  events/<eventId>.json   { "v": 1, "id", "section", "data": "<base64>", "wrappedKey": "<base64>" }
  media/<id>.meta.json    { "v": 1, "id", "section", "meta": "<base64>", "wrappedKey": "<base64>" }
  media/<id>.orig         enveloppe binaire de l'original
  media/<id>.thumb        enveloppe binaire de la miniature (images seulement)
```

- `manifest.enc` déchiffré : `{ "format": "pousse-sync", "version": 1, "childId", "createdAt" }`. Il sert à vérifier qu'une clé correspond bien au dossier.
- `keys/sections.json` : les clés de section enveloppées par la clé du carnet (AD du §3). Les noms de fichiers et le champ `section` sont les seules informations en clair.
- `profile/` : chaque modification du profil crée un fichier (enveloppe du profil, AD `profile:<childId>`). Le plus récent l'emporte ; les plus anciens sont effacés.
- `events/` : un fichier par événement, écrit une fois et jamais modifié. `data` et `wrappedKey` sont les mêmes enveloppes que dans la base locale (§3).
- `media/` : un média est complet quand `.meta.json` et `.orig` sont présents ; un appareil envoie les fichiers d'abord et les métadonnées en dernier.
- **Suppression** : l'événement `deletion` est envoyé, puis les fichiers de l'entrée, de ses corrections et de ses médias sont effacés du dossier. Un appareil qui reçoit la suppression détruit aussi ses propres clés et fichiers (crypto-shredding), et n'importe jamais une entrée dont la suppression est connue.

### Invitation

La clé du carnet passe d'un téléphone à l'autre par un QR code montré en face à face, jamais par le stockage :

```
pousse-invite:1:<base64url de { "p": "gdrive", "c": "<childId>", "f": "<identifiant du dossier>", "k": "<clé du carnet, base64>" }>
```

L'appareil qui rejoint enveloppe la clé reçue avec sa propre clé de coffre, vérifie le manifeste, reprend les clés de section et le profil, puis télécharge le reste.

