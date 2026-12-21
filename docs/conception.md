# Pousse - Document de conception

21 décembre 2026 · Valentin

Version d'origine (avec commentaires) : https://claude.ai/artifact/57DNcUafZUXVmZXHgSwmd7

## Vision et principes

Pousse est un carnet de suivi qui accompagne un enfant de la naissance à l'âge adulte, que la famille installe elle-même et qui ne dépend d'aucun service tiers. Il réunit le sérieux du carnet de santé (croissance, vaccins, rendez-vous) et la chaleur d'un album de famille (photos, souvenirs, premières fois).

**Principes non négociables**

1. **Les données appartiennent à la famille.** Elles vivent sur ses appareils et sur le stockage qu'elle choisit. Le projet n'y a jamais accès.
2. **Chiffré de bout en bout.** Tout ce qui quitte un téléphone est chiffré avant de partir. Un stockage tiers ne voit que des fichiers illisibles.
3. **Local d'abord.** L'app fonctionne entièrement hors ligne. La synchronisation est un plus, jamais une condition.
4. **Pensé pour durer 18 ans et plus.** Format ouvert et documenté, export complet en un clic, code open source sous licence AGPL.
5. **10 secondes pour saisir.** Si ajouter une mesure ou une photo prend plus de temps, le carnet sera abandonné au bout de quelques mois.
6. **Afficher, jamais interpréter.** L'app montre les données et les référentiels officiels. Elle ne pose aucun diagnostic et ne remplace pas un médecin.
7. **Aucune publicité, aucune revente de données.**

**Pour qui**

- Les parents, qui écrivent et voient tout.
- La famille proche (grands-parents, marraine, parrain), qui regarde les photos et la progression, et peut déposer un souvenir.
- Plus tard, l'enfant lui-même, qui récupère son carnet à sa majorité.

## Fonctionnalités

La v1 couvre cinq domaines autour d'une timeline unique par enfant, avec un bouton « + » toujours visible pour saisir en quelques secondes.

| Domaine | Ce que l'app fait | Version |
| --- | --- | --- |
| Timeline | Tous les événements de l'enfant, du plus récent au plus ancien, filtrables par type | v1 |
| Croissance | Taille, poids, périmètre crânien ; courbes de référence ; projection dans le couloir actuel ; âge corrigé pour les prématurés | v1 |
| Santé | Vaccins faits et à venir selon le calendrier officiel, rendez-vous, examens obligatoires, traitements, allergies, documents joints | v1 |
| Souvenirs | Photos, premières fois, notes, dates approximatives acceptées (« vers mars 2027 ») | v1 |
| Rappels | Vaccin ou examen à venir, rendez-vous, notifications locales sans serveur | v1 |
| Fiche d'urgence | PDF généré sur le téléphone : allergies, traitements, groupe sanguin, médecin, contacts ; mention « à jour au » | v1 |
| Export | PDF lisible du carnet complet et archive de données brutes (JSON + fichiers) | v1 |
| Partage famille | Second parent en écriture, famille élargie en lecture seule par lien | v2 |
| Transfert à l'enfant | Remise du carnet à la majorité, avec choix de ce qui reste visible | v3 |

**Saisie rétroactive.** Un parent qui découvre l'app quand l'enfant a 3 ans doit pouvoir cocher en une fois les vaccins déjà faits, entrer plusieurs mesures d'affilée et joindre la photo des pages du carnet papier. Pas d'OCR en v1 : saisie manuelle et photo jointe comme document.

**Plusieurs enfants.** Un profil par enfant, chacun avec son propre carnet chiffré. Un souvenir commun (photo de fratrie) peut être rattaché à plusieurs enfants.

## Architecture technique

L'app est local-first : chaque téléphone porte une base complète et chiffrée, et le stockage de la famille ne sert qu'à faire circuler des fichiers chiffrés entre appareils.

```mermaid
flowchart LR
  A["Téléphone du parent A<br/>Interface web + Capacitor<br/>Événements en ajout seul<br/>libsodium, SQLCipher"]
  S["Stockage de la famille<br/>Google Drive, WebDAV, dossier<br/>Fichiers chiffrés seulement"]
  B["Téléphone du parent B<br/>Même app, même format<br/>Base reconstruite depuis les fichiers"]
  R["Référentiels JSON<br/>datés et sourcés"]
  F["Famille élargie<br/>Page web statique<br/>clé dans le lien après #"]
  T["Statistiques opt-in<br/>ping anonyme"]
  A <--> S
  S <--> B
  R --> A
  S --> F
  B --> T
```

Les deux parents échangent uniquement des fichiers chiffrés via le stockage ; la famille élargie lit un instantané chiffré dans son navigateur, et seules des statistiques anonymes, en opt-in, partent vers le projet.

| Couche | Choix | Pourquoi |
| --- | --- | --- |
| Interface | Angular ou React, empaqueté avec Capacitor | Une seule base de code pour Android et iOS, stack déjà maîtrisée |
| Desktop (v3) | Tauri | Consultation et import de documents sur ordinateur |
| Base locale | SQLite chiffrée (SQLCipher) | Requêtes rapides, hors ligne |
| Crypto | libsodium | Primitives modernes, auditées, multi-plateforme |
| Stockage de synchro | Interface pluggable (Drive, WebDAV, dossier) | Aucune dépendance à un fournisseur |
| Notifications | Notifications locales | Rappels sans serveur |

**Modèle de données en ajout seul**

Le carnet est une suite d'événements immuables. Chaque événement a un identifiant unique, une date de l'événement (exacte ou approximative), une date de saisie, un auteur, un type et un contenu. Modifier une entrée crée un événement de correction ; supprimer crée un événement de suppression et détruit la clé de l'entrée. La base locale est une vue calculée à partir de ces événements.

**Types d'événements (v1)** : mesure, vaccin, rendez-vous, examen, traitement, allergie, souvenir, photo, document, correction, suppression.

**Format ouvert** : schéma JSON versionné et documenté dans le dépôt, migrations explicites entre versions, pour qu'un autre outil puisse relire un carnet dans 20 ans.

## Chiffrement et gestion des clés

Chaque carnet a sa propre clé aléatoire de 256 bits, qui ne quitte jamais un appareil en clair. Tout repose sur libsodium, une bibliothèque éprouvée disponible sur toutes les plateformes cibles.

| Élément | Choix | Rôle |
| --- | --- | --- |
| Chiffrement des données | XChaCha20-Poly1305 | Chiffre chaque événement et chaque média, avec authentification |
| Dérivation depuis le mot de passe | Argon2id | Protège la clé du carnet sur l'appareil |
| Base locale | SQLite chiffrée (SQLCipher) | Index et affichage hors ligne |
| Verrou de l'app | Biométrie du téléphone | Déverrouillage rapide au quotidien |
| Partage de clé | QR code ou lien à usage unique | Transmet la clé hors du canal de stockage |

**Hiérarchie des clés**

- **Clé du carnet** : une par enfant, partagée entre les parents.
- **Clés de section** : une pour la santé, une pour les souvenirs. La famille élargie reçoit seulement la clé souvenirs, donc elle ne peut pas lire le médical, même si le stockage est compromis.
- **Clé par entrée** : chaque événement a sa propre clé, chiffrée par la clé de section. Supprimer cette clé rend l'entrée illisible pour toujours (crypto-shredding).

**Récupération**

- À la création, l'app affiche une **clé de récupération** à imprimer ou noter. Sans elle et sans autre appareil, les données sont perdues.
- Avec deux parents, chacun détient la clé : perdre un téléphone ne fait rien perdre.
- Plus tard (v3) : récupération sociale par partage de secret de Shamir, la clé découpée entre 3 proches dont 2 suffisent.

**Révocation**

Retirer quelqu'un crée une nouvelle clé de section pour les contenus futurs. Les contenus anciens restent lisibles par qui avait déjà la clé : c'est une limite inhérente à tout système chiffré de bout en bout, à expliquer clairement dans l'app.

**Suppression réelle**

Supprimer une entrée détruit sa clé et efface son fichier sur le stockage de synchronisation, pas seulement dans l'affichage.

## Synchronisation et partage

La synchronisation passe par un stockage que la famille possède déjà, sans serveur à installer. Comme tout est chiffré avant l'envoi, ce stockage ne voit rien et peut être changé à tout moment.

**Couche de stockage interchangeable**

Une interface unique avec quatre opérations (lister, lire, écrire, supprimer) et plusieurs implémentations :

| Stockage | Version | Remarque |
| --- | --- | --- |
| Google Drive | v2 | Scope `drive.file` : l'app ne voit que les fichiers qu'elle crée ou qu'on lui désigne |
| Dossier local ou NAS | v2 | Pour Syncthing, Nextcloud client, clé USB |
| WebDAV (Nextcloud, NAS) | v2 | Pour les familles auto-hébergées |
| iCloud Drive | v3 | Pour les familles tout Apple |
| Relais géré | Plus tard | Offre payante optionnelle, sous réserve du cadre juridique |

**Format dans le dossier de synchro**

```
Carnet-<id>/
  manifest.enc        version du format, identifiant du carnet
  events/             un fichier chiffré par événement, jamais modifié
  media/              photos et documents chiffrés, miniature + original
  keys/               clés de section chiffrées pour chaque membre
```

Chaque changement crée un nouveau fichier. Deux parents qui écrivent hors ligne en même temps ne se marchent donc jamais dessus.

**Inviter le second parent (Google Drive)**

1. Le parent A partage le dossier du carnet avec le compte Google du parent B, depuis l'app.
2. A affiche un QR code qui contient la clé du carnet ; B le scanne en face à face (ou reçoit un lien à usage unique).
3. B connecte son compte Google et désigne le dossier partagé via le sélecteur de fichiers Google.
4. L'app de B télécharge les fichiers, les déchiffre et construit sa base locale.

**Famille élargie**

Pas de compte, pas d'installation. L'app produit un instantané chiffré en lecture seule, lu par une page web statique open source. La clé est dans le fragment de l'URL (après le `#`), jamais envoyé au serveur. Un lien de dépôt permet à un proche d'ajouter une photo ou un souvenir. Point à valider : Google Drive sert mal les fichiers à une page web (CORS), l'instantané devra peut-être être hébergé ailleurs.

**Séparation des parents**

- Les deux parents sont propriétaires à égalité dans l'app ; aucun ne peut effacer l'historique de l'autre.
- Règle absolue : **l'app n'efface jamais de données sur l'appareil d'un autre membre.**
- Quand un parent retire l'autre du dossier, l'app propose de lui laisser les données existantes (comportement par défaut).
- Le parent retiré voit « Synchronisation arrêtée » et peut continuer avec sa copie dans un nouveau stockage.

**Stockage plein**

L'app affiche la place utilisée et alerte avant que le stockage soit plein. Une synchro qui échoue sans prévenir ferait croire aux parents qu'ils sont sauvegardés. Option « photos compressées » pour économiser la place.

## Référentiels médicaux

Aucune API publique ne fournit le calendrier vaccinal ou les courbes de croissance en données structurées. Le dépôt contient donc un dossier `referentiels/` de fichiers JSON datés et sourcés, mis à jour indépendamment du code, que n'importe quel contributeur peut corriger.

| Référentiel | Source | Fréquence de mise à jour | Point d'attention |
| --- | --- | --- | --- |
| Calendrier vaccinal | Ministère de la Santé, tableaux synoptiques du PDF annuel | Annuelle, avec des actualisations en cours d'année | Transcription manuelle, à faire relire |
| Courbes de croissance (v1) | OMS, tables publiées | Rare | Utilisables tout de suite |
| Courbes françaises | AFPA-Inserm/CRESS-CompuGroup Medical 2018 (carnet de santé) | Rare | Partenariat avec une entreprise privée : licence à vérifier avant intégration |
| Examens obligatoires de l'enfant | Carnet de santé | Rare | Base des rappels d'examens |
| Format vaccin | Volet de contenu « Carnet de vaccination » de l'ANS | Rare | S'y aligner garde la compatibilité avec l'écosystème officiel |

Chaque fichier porte sa version, sa date et son lien source ; l'app affiche quelle version elle utilise.

**Règle : afficher sans interpréter**

- L'app trace les mesures sur les courbes de référence et indique les vaccins prévus. Elle n'émet aucune alerte médicale (« courbe anormale, consultez »), pour rester un outil d'information et ne pas risquer d'être considérée comme un dispositif médical.
- Mention permanente : « Ces informations ne remplacent pas l'avis d'un professionnel de santé. »

**Projection de croissance par couloir**

La croissance n'est pas linéaire (rapide la première année, puis plus lente, puis pic à la puberté). La projection prolonge donc le couloir actuel de l'enfant : l'app calcule son z-score sur la courbe de référence et trace la courbe de référence de même z-score. Affichage en pointillé, avec la mention « tendance possible d'après les mesures saisies, pas un avis médical ».

**Prématurés et cas particuliers**

- À la création du profil : terme de naissance en semaines (40 = à terme).
- Avant 37 semaines, l'app calcule un **âge corrigé** (âge réel moins les semaines d'avance) pour les courbes, en général jusqu'à 2 ans, plus pour les grands prématurés.
- Les **vaccins suivent l'âge réel**, pas l'âge corrigé : à vérifier dans le calendrier officiel lors de la transcription.
- Jumeaux : deux profils, rien de spécial. Courbes spécifiques (trisomie 21 par exemple) : plus tard.

**Relecture médicale**

Avant la sortie publique, faire relire les référentiels et les règles d'affichage par un pédiatre ou une infirmière puéricultrice.

## Cadre juridique

Tant que les données restent chez les familles, le projet n'héberge rien et la plupart des obligations ne le concernent pas. Le relais payant est la seule partie qui demande une validation juridique avant lancement. Ce qui suit n'est pas un avis juridique.

| Sujet | Situation | Action |
| --- | --- | --- |
| Certification HDS | Peut s'appliquer à un service qui conserve des données de santé pour des particuliers, même chiffrées ; aucun texte trouvé qui exempte le chiffrement de bout en bout. Sanction : 45 k€ d'amende et 3 ans d'emprisonnement | Avis écrit de l'ANS, de la CNIL ou d'un avocat avant tout relais payant |
| RGPD | Le projet ne traite aucune donnée personnelle en mode auto-hébergé ; les statistiques restent anonymes et en opt-in | Politique de confidentialité claire, format du ping publié |
| Dispositif médical | Risque si l'app interprète les données ou alerte | Règle « afficher sans interpréter » |
| Licence | AGPL v3 : les forks et services dérivés restent ouverts | Fichier LICENSE dès le premier commit |
| Marque | Le code est libre, le nom et le logo peuvent être protégés | Dépôt du nom à l'INPI avant la sortie sur les stores |
| Autorité parentale | Les deux parents ont en principe les mêmes droits sur les informations de l'enfant | Propriété égale des deux parents dans l'app |
| Stores | Déclarations spécifiques possibles pour les apps de santé ; règles d'achat intégré pour les dons | Vérifier les règles Google Play et App Store avant publication |

Sources : [ANS, atelier HDS SantExpo 2026](https://esante.gouv.fr/sites/default/files/media/document/Atelier%20-%20SantExpo%20-%20Certification%20HDS%2020260520.pdf), [ANS, champ d'application HDS](https://esante.gouv.fr/faq/quel-est-le-champ-dapplication-de-la-legislation-relative-lhebergement-de-donnees-de-sante-caractere-personnel).

## Statistiques et modèle économique

L'app se vend à prix unique sur les stores, le code reste libre, et aucune donnée de l'enfant ne sort jamais pour des statistiques.

**Statistiques anonymes**

1. **Stores d'abord** : Play Console et App Store Connect donnent installations, appareils actifs, désinstallations et pays sans une ligne de code.
2. **Ping minimal en opt-in** : case « Aider le projet avec des statistiques anonymes » au premier lancement, décochée par défaut.
3. **Contenu du ping**, une fois par semaine, sans identifiant persistant : version de l'app, plateforme, nombre d'enfants arrondi, type de stockage utilisé.
4. **Réception** sur un serveur du projet (Umami ou Plausible auto-hébergé, ou un endpoint qui incrémente des compteurs) sans journaliser les adresses IP.
5. **Transparence** : le format exact du ping est documenté dans le dépôt.

**Revenus**

| Source | Modèle | Quand |
| --- | --- | --- |
| App sur les stores | Achat unique, ordre de grandeur 10 à 20 €, toutes fonctions incluses | v1 |
| Bouton « Soutenir » | Dons via Liberapay, GitHub Sponsors ou Ko-fi, depuis le site du projet | v1 |
| Relais géré | Abonnement léger pour les familles qui ne veulent rien configurer | Après validation juridique |
| Version majeure | Mise à jour payante tous les quelques années, en option | Plus tard |

Pas de publicité : elle contredit la promesse de confidentialité, rapporte très peu sur une app ouverte quelques fois par mois, et se retire en un fork.

**À savoir**

- N'importe qui peut compiler l'app gratuitement ; très peu de parents le feront. La marque déposée empêche une republication sous le même nom.
- Les stores prélèvent leur commission sur la vente.
- Les dons reçus sur la micro-entreprise sont des recettes à déclarer, pas des dons défiscalisables.

## Roadmap et risques

La v1 doit être utile sur un seul téléphone, sans synchro ; le partage arrive en v2, une fois l'usage réel prouvé. Premier pas avant tout : un prototype de deux jours qui crée un dossier sur Drive, écrit un événement chiffré et le relit depuis un second appareil.

| Version | Contenu | Condition pour passer à la suite |
| --- | --- | --- |
| v0 | Prototype de synchro chiffrée via Google Drive | Prototype validé |
| v1, app locale | Saisie, timeline, photos ; courbes OMS, âge corrigé ; vaccins, rendez-vous, rappels ; chiffrement, clé de secours ; fiche d'urgence, export PDF ; vente sur les stores | Relecture médicale avant sortie |
| v2, synchro et partage | Couche de stockage pluggable ; Google Drive, WebDAV, dossier ; invitation par QR code ; clés par section, rôles ; liens famille en lecture seule ; stats anonymes opt-in | |
| v3, durabilité | Révocation, rotation des clés ; transfert à l'enfant majeur ; récupération sociale Shamir ; iCloud, version desktop Tauri ; courbes françaises si licence ; relais géré payant | Avis juridique avant relais payant |

**Risques ouverts**

| Risque | Impact | Parade |
| --- | --- | --- |
| Les parents abandonnent la saisie après quelques mois | Le carnet perd son intérêt | Saisie en 10 secondes, rappels utiles, contributions de la famille |
| Permissions Google Drive (scope `drive.file`, sélecteur, partage) plus contraignantes que prévu | Synchro v2 à revoir | Prototype de deux jours avant de s'engager |
| Page web famille bloquée par CORS sur Drive | Liens famille à héberger ailleurs | Prévoir un hébergement statique alternatif |
| Perte de la clé de récupération | Perte définitive des données | Deux parents détenteurs, rappel annuel, Shamir en v3 |
| Référentiel médical faux ou périmé | Information trompeuse | Fichiers datés et sourcés, relecture par un professionnel |
| Licence des courbes françaises | Courbes indisponibles | Courbes OMS en v1 |
| Maintenance à long terme par une seule personne | Projet abandonné | Format documenté, dépôt ouvert aux contributeurs |

**Décisions encore ouvertes**

- [ ] Angular ou React pour l'interface
- [ ] Vérifier que « Pousse » est libre (INPI classes 9 et 42, stores, domaines) puis déposer la marque
- [ ] Prix de vente exact
- [ ] Hébergement de la page web famille
