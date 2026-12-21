#!/usr/bin/env node
// Génère les tables LMS de croissance OMS (referentiels/croissance-oms-*.json) depuis les fichiers
// Excel « expanded tables » officiels de l'OMS (who.int). Sans dépendance : lecteur ZIP/XLSX minimal.
//
// Usage : node scripts/referentiels/oms.mjs <dossier-des-xlsx> [dossier-de-sortie]
//   <dossier-des-xlsx> contient std/ et who07/ avec les fichiers listés dans SOURCES (voir `--urls`).
//   Les fichiers téléchargés sont des données non fiables : ils sont seulement lus (jamais exécutés).
//   node scripts/referentiels/oms.mjs --urls   affiche les commandes curl de téléchargement.
//
// Noms produits : croissance-oms-<poids|taille|perimetre-cranien|imc>-<fille|garcon>-<0-5|5-19>.json
//   0-5  : standards de croissance OMS 2006, âge en JOURS (0 à 1856 j)
//   5-19 : référence de croissance OMS 2007, âge en MOIS (61 à 228 ; poids jusqu'à 120)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CDN = 'https://cdn.who.int/media/docs/default-source/child-growth';
const STD_PAGE = 'https://www.who.int/tools/child-growth-standards/standards/';
const REF_PAGE = 'https://www.who.int/tools/growth-reference-data-for-5to19-years/indicators/';

// Indicateurs 0-5 ans (standards 2006) : dossier OMS, préfixe de fichier, mesure.
const STD = [
  { ind: 'weight', nom: 'poids', unit: 'kg', page: 'weight-for-age', dir: 'weight-for-age/expanded-tables', pre: 'wfa', titre: 'Poids pour l’âge' },
  { ind: 'height', nom: 'taille', unit: 'cm', page: 'length-height-for-age', dir: 'length-height-for-age/expandable-tables', pre: 'lhfa', titre: 'Longueur/taille pour l’âge' },
  { ind: 'head', nom: 'perimetre-cranien', unit: 'cm', page: 'head-circumference-for-age', dir: 'head-circumference-for-age/expanded-tables', pre: 'hcfa', titre: 'Périmètre crânien pour l’âge' },
  { ind: 'bmi', nom: 'imc', unit: 'kg/m2', page: 'body-mass-index-for-age', dir: 'body-mass-index-for-age/expanded-tables', pre: 'bfa', titre: 'IMC pour l’âge' },
];
// Indicateurs 5-19 ans (référence 2007).
const REF = [
  { ind: 'height', nom: 'taille', unit: 'cm', page: 'height-for-age', rows: [61, 228], pre: 'hfa', titre: 'Taille pour l’âge (5-19 ans)',
    url: (s) => `${CDN}/growth-reference-5-19-years/height-for-age-(5-19-years)/hfa-${s}-z-who-2007-exp.xlsx` },
  { ind: 'weight', nom: 'poids', unit: 'kg', page: 'weight-for-age-5to10-years', rows: [61, 120], pre: 'wfa', titre: 'Poids pour l’âge (5-10 ans)',
    // Les fichiers de cette page s'appellent « hfa-… » côté OMS mais contiennent bien le poids (vérifié, voir contrôles).
    url: (s) => ({
      girls: `${CDN}/growth-reference-5-19-years/weight-for-age-(5-10-years)/hfa-girls-z-who-2007-exp_7ea58763-36a2-436d-bef0-7fcfbadd2820.xlsx`,
      boys: `${CDN}/growth-reference-5-19-years/weight-for-age-(5-10-years)/hfa-boys-z-who-2007-exp_0ff9c43c-8cc0-4c23-9fc6-81290675e08b.xlsx`,
    })[s] },
  { ind: 'bmi', nom: 'imc', unit: 'kg/m2', page: 'bmi-for-age', rows: [61, 228], pre: 'bmi', titre: 'IMC pour l’âge (5-19 ans)',
    url: (s) => `${CDN}/growth-reference-5-19-years/bmi-for-age-(5-19-years)/bmi-${s}-z-who-2007-exp.xlsx` },
];
const SEXES = [{ en: 'girls', sex: 'female', fr: 'fille' }, { en: 'boys', sex: 'male', fr: 'garcon' }];

/** Liste de tous les fichiers sources : { rel, url, kind, def, sx }. */
function sources() {
  const out = [];
  for (const d of STD) for (const sx of SEXES)
    out.push({ rel: `std/${d.pre}-${sx.en}.xlsx`, url: `${CDN}/child-growth-standards/indicators/${d.dir}/${d.pre}-${sx.en}-zscore-expanded-tables.xlsx`, kind: '0-5', def: d, sx });
  for (const d of REF) for (const sx of SEXES)
    out.push({ rel: `who07/${d.pre}-${sx.en}.xlsx`, url: d.url(sx.en), kind: '5-19', def: d, sx });
  return out;
}

// ---------- Lecteur ZIP minimal (méthodes 0 et 8) ----------
function lireZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('ZIP invalide');
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map();
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('ZIP : répertoire central corrompu');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    const dataStart = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const raw = buf.subarray(dataStart, dataStart + csize);
    files.set(name, () => (method === 0 ? raw : method === 8 ? inflateRawSync(raw) : (() => { throw new Error('méthode ZIP ' + method); })()));
    p += 46 + nlen + elen + clen;
  }
  return files;
}
const decoder = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Lit la première feuille d'un .xlsx : renvoie un tableau de lignes (tableaux de cellules). */
function lireXlsx(buf) {
  const z = lireZip(buf);
  const feuilles = [...z.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k));
  if (feuilles.length !== 1) throw new Error(`feuilles attendues : 1, trouvées : ${feuilles.length}`);
  const ss = [];
  if (z.has('xl/sharedStrings.xml'))
    for (const m of z.get('xl/sharedStrings.xml')().toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g))
      ss.push(decoder([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  const xml = z.get(feuilles[0])().toString('utf8');
  const lignes = [];
  for (const r of xml.matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)) {
    const ligne = [];
    for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const col = [...c[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const v = /<v>([\s\S]*?)<\/v>/.exec(c[3] ?? '');
      if (!v) continue;
      ligne[col] = /t="s"/.test(c[2]) ? ss[Number(v[1])] : /t="str"/.test(c[2]) ? decoder(v[1]) : Number(v[1]);
    }
    lignes.push(ligne);
  }
  return lignes;
}

const propre = (x) => Number(Number(x).toPrecision(12)); // supprime le bruit binaire d'Excel (0.38090000000000002)

function tableDepuis(lignes, fichier) {
  const [ent, ...corps] = lignes;
  const idx = {};
  ent.forEach((h, i) => { idx[String(h).trim()] = i; });
  const colAge = 'Day' in idx ? 'Day' : 'Month' in idx ? 'Month' : null;
  for (const k of [colAge, 'L', 'M', 'S']) if (!k || !(k in idx)) throw new Error(`${fichier} : colonne ${k} absente (en-tête : ${ent})`);
  const rows = corps.filter((l) => typeof l[idx[colAge]] === 'number').map((l) => ({
    age: l[idx[colAge]], L: propre(l[idx.L]), M: propre(l[idx.M]), S: propre(l[idx.S]),
  }));
  rows.forEach((r, i) => {
    if (![r.L, r.M, r.S].every(Number.isFinite) || r.M <= 0 || r.S <= 0) throw new Error(`${fichier} : ligne invalide ${JSON.stringify(r)}`);
    if (i > 0 && r.age !== rows[i - 1].age + 1) throw new Error(`${fichier} : âge non contigu à ${r.age}`);
  });
  return { unite: colAge === 'Day' ? 'day' : 'month', rows };
}

const jour = new Date().toISOString().slice(0, 10);

function main() {
  const args = process.argv.slice(2);
  const racine = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  if (args[0] === '--urls') {
    for (const s of sources()) console.log(`mkdir -p "$DIR/${s.rel.split('/')[0]}" && curl -sSL -A "Mozilla/5.0" -o "$DIR/${s.rel}" "${s.url}"`);
    return;
  }
  if (!args[0]) { console.error('Usage : node oms.mjs <dossier-des-xlsx> [dossier-de-sortie]'); process.exit(1); }
  const entree = args[0];
  const sortie = args[1] ?? join(racine, 'referentiels');
  mkdirSync(sortie, { recursive: true });
  const dateTelechargement = process.env.OMS_DATE ?? jour;
  for (const s of sources()) {
    const buf = readFileSync(join(entree, s.rel));
    const sha = createHash('sha256').update(buf).digest('hex');
    const { unite, rows } = tableDepuis(lireXlsx(buf), s.rel);
    const std = s.kind === '0-5';
    const attendu = std ? ['day', 0, 1856] : ['month', s.def.rows[0], s.def.rows[1]];
    if (unite !== attendu[0] || rows[0].age !== attendu[1] || rows.at(-1).age !== attendu[2])
      throw new Error(`${s.rel} : plage inattendue (${unite} ${rows[0].age}-${rows.at(-1).age}, attendu ${attendu})`);
    const nom = `croissance-oms-${s.def.nom}-${s.sx.fr}-${s.kind}`;
    const sexeFr = s.sx.sex === 'female' ? 'filles' : 'garçons';
    const notes = [
      `Transcrit par scripts/referentiels/oms.mjs depuis le fichier Excel officiel « expanded tables » (colonnes ${std ? 'Day' : 'Month'}, L, M, S) téléchargé le ${dateTelechargement}.`,
      `Fichier source : ${s.url}`,
      `sha256 du fichier source : ${sha}`,
      std
        ? 'Standards de croissance de l’enfant OMS 2006 : âge en jours de 0 à 1856 (≈ 61 mois), sans arrondi ni lissage ajouté.'
        : 'Référence de croissance OMS 2007 (5-19 ans) : âge en mois révolus, sans arrondi ni lissage ajouté.',
      s.def.ind === 'height' && std
        ? 'Longueur (couché) avant 2 ans, taille (debout) ensuite : l’OMS prévoit un saut d’environ 0,7 cm à 731 jours, repris tel quel.'
        : null,
      'Le z-score se calcule par la méthode LMS ; ajustement au-delà de ±3 SD prévu par l’OMS pour le poids, l’IMC et le périmètre crânien (voir growth.ts). Non relu par un professionnel de santé.',
    ].filter(Boolean).join('\n');
    const meta = {
      id: nom,
      version: std ? 'OMS 2006 (tables expanded par jour)' : 'OMS 2007 (tables expanded par mois)',
      publishedAt: null,
      transcribedAt: dateTelechargement,
      reviewedBy: null,
      status: 'transcrit-non-relu',
      source: {
        title: `${std ? 'Child growth standards' : 'Growth reference data for 5-19 years'} — ${s.def.titre}, ${sexeFr}, z-scores (expanded tables)`,
        publisher: 'Organisation mondiale de la santé (OMS)',
        url: (std ? STD_PAGE : REF_PAGE) + s.def.page,
      },
      notes,
    };
    const lignes = rows.map((r) => `    {"age":${r.age},"L":${r.L},"M":${r.M},"S":${r.S}}`).join(',\n');
    const json = `{\n  "meta": ${JSON.stringify(meta, null, 2).replace(/\n/g, '\n  ')},\n  "indicator": "${s.def.ind}",\n  "sex": "${s.sx.sex}",\n  "ageUnit": "${unite}",\n  "unit": "${s.def.unit}",\n  "rows": [\n${lignes}\n  ]\n}\n`;
    JSON.parse(json); // garde-fou
    writeFileSync(join(sortie, nom + '.json'), json);
    console.log(`${nom}.json  ${rows.length} lignes  ${rows[0].age}→${rows.at(-1).age}  sha256 ${sha.slice(0, 12)}…`);
  }
}
main();
