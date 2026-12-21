# Référentiels médicaux

Aucune API publique ne fournit le calendrier vaccinal ou les courbes de croissance en données structurées. Ce dossier contient donc des fichiers JSON transcrits à la main, datés et sourcés. Ils sont mis à jour indépendamment du code.

**Règle absolue : aucune valeur ne doit être inventée.** Chaque fichier doit être transcrit depuis sa source officielle puis relu par un professionnel de santé avant la sortie publique.

## Fichiers et état

Tous les fichiers sont au statut `transcrit-non-relu` : **aucun n'a été relu par un professionnel de santé** (`reviewedBy: null`). Chaque `meta.notes` donne l'URL exacte du fichier source, la date de téléchargement et son empreinte sha256.

| Fichier | Source transcrite | État |
| --- | --- | --- |
| `croissance-oms-<poids\|taille\|perimetre-cranien\|imc>-<fille\|garcon>-0-5.json` (8 fichiers) | OMS, standards de croissance de l'enfant 2006, tables « expanded » par jour (0 à 1856 j), z-scores, fichiers Excel de who.int (cdn.who.int) | Transcrit, non relu |
| `croissance-oms-<taille\|imc>-<fille\|garcon>-5-19.json` (4 fichiers, 61 à 228 mois) et `croissance-oms-poids-<fille\|garcon>-5-19.json` (2 fichiers, 61 à 120 mois) | OMS, référence de croissance 2007 (5-19 ans), tables « expanded » par mois | Transcrit, non relu |
| `calendrier-vaccinal-2026.json` | Ministère de la Santé, « Calendrier des vaccinations et recommandations vaccinales 2026 », juillet 2026, tableau 4.1 et chapitres 2.x. Lu depuis une copie du PDF (sante.gouv.fr renvoie 404 le 2026-12-21) : authenticité à confirmer ; étapes du nourrisson recoupées avec vaccination-info-service.fr (mise à jour 03.05.2026), sans écart | Transcrit, non relu |
| `examens-obligatoires.json` | Service-Public.fr, fiche F35490 « Visites médicales de l'enfant : examens obligatoires » (vérifiée le 29 juillet 2026) ; liste des 20 examens et mois exacts confirmés le 2026-12-21 par ameli.fr ; Légifrance (arrêté) inaccessible, non lu | Transcrit, non relu |
| `suivi-grossesse.json` | Service-Public.fr, fiche F963 « Grossesse : examens médicaux » (vérifiée le 16 mars 2026) ; moment conseillé de l'entretien prénatal précoce : ameli.fr (2 juin 2026). Écart sur le mois de la 2e échographie signalé dans `meta.notes` | Transcrit, non relu |
| `croissance-afpa-2018-*.json` | Courbes AFPA-Inserm/CRESS-CompuGroup Medical 2018 | Bloqué : licence à vérifier |

Aucun fichier n'est prévu pour le périmètre crânien après 5 ans : l'OMS ne publie pas de table 5-19 ans pour cet indicateur.

## Format

Les fichiers suivent les types de `src/app/referentiels/types.ts` : `{ meta, ... }` avec `meta = { id, version, publishedAt, transcribedAt, reviewedBy, status, source: { title, publisher, url }, notes }`.

- Courbes : `{ meta, indicator, sex, ageUnit, unit, rows: [{ "age", "L", "M", "S" }] }`. `ageUnit` vaut `day` (standards 0-5 ans, âge en jours) ou `month` (référence 5-19 ans, âge en mois OMS, 1 mois = 30,4375 j). Unités : kg, cm, kg/m2.
- Vaccins : `{ meta, steps: [{ id, ageLabel, ageMonths, vaccines: [{ name, mandatory, note }] }] }`.
- Examens : `{ meta, exams: [{ id, label, ageLabel, ageDays, window, certificate }] }`.
- Grossesse : `{ meta, steps: [{ id, label, fromMonth, toMonth, whenLabel, details, mandatory }] }`, mois de grossesse 1 à 9 comptés depuis la date de début de grossesse.

Le z-score se calcule par la méthode LMS (`src/app/referentiels/growth.ts`). Au-delà de ±3 SD, l'ajustement OMS est appliqué pour le poids et l'IMC seulement (comme dans le code officiel du package R `anthro`).

## Régénérer

Les fichiers sources téléchargés sont des données non fiables : les mettre dans un dossier vide, hors du dépôt, et ne jamais les exécuter (les scripts ne font que les lire).

```bash
# 1. Courbes OMS : afficher les commandes de téléchargement, les lancer avec DIR=<dossier vide>, puis générer
node scripts/referentiels/oms.mjs --urls
DIR=/chemin/vers/sources-oms   # contient std/ et who07/ après téléchargement
node scripts/referentiels/oms.mjs "$DIR"
# 2. Calendrier vaccinal et examens obligatoires (données saisies dans le script, avec leurs sources)
node scripts/referentiels/calendriers.mjs
node scripts/referentiels/grossesse.mjs
# 3. Tests
npx ng test --watch=false --include='src/app/referentiels/**/*.spec.ts'
```

Si un fichier source change (nouvelle version OMS, nouveau calendrier), le sha256 inscrit dans `meta.notes` change : c'est le signal pour relire.
