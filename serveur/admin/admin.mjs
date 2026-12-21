// Service d'administration du serveur Pousse. Sans dépendance : Node seul.
//
// - lance le serveur WebDAV (hacdias/webdav) et le relance quand les comptes changent ;
// - GET  /__admin__/etat                     : le serveur est-il déjà initialisé ?
// - POST /__admin__/amorcer                  : crée le premier administrateur (code d'installation à usage unique) ;
// - POST /__admin__/inscription              : crée un compte famille (code d'invitation à usage unique) ;
// - GET  /__admin__/moi                      : qui suis-je, suis-je administrateur ? (identifiants WebDAV)
// - administrateur : familles, invitations, retrait, nouveau mot de passe.
//
// Rien n'est lisible ici : le serveur ne garde que des fichiers chiffrés sur les téléphones. Ce service ne gère que les
// comptes (empreintes bcrypt dans familles.conf, comme famille.sh).
import { spawn, execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, readdirSync, statSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

const ETAT = process.env.POUSSE_ETAT ?? '/etat';
const FAMILLES = join(ETAT, 'familles.conf');
const ADMIN = join(ETAT, 'admin.json');
const CODE_FICHIER = join(ETAT, 'code-installation.txt');
const CONFIG = process.env.POUSSE_CONFIG ?? join(ETAT, 'config.yml');
const ENTETE = process.env.POUSSE_ENTETE ?? '/etc/pousse/config-entete.yml';
const DONNEES = process.env.POUSSE_DONNEES ?? '/data';
const PORT_ADMIN = Number(process.env.POUSSE_PORT_ADMIN ?? 6066);
const WEBDAV = 'http://127.0.0.1:6065';
const ORIGINES = ['https://localhost', 'capacitor://localhost'];
const NOM = /^[a-z0-9][a-z0-9-]{1,30}$/;
const MAX_FAMILLES = 50;
const VALIDITE_INVITATION = 7 * 24 * 3600 * 1000;

const sha = (s) => createHash('sha256').update(s).digest();
const egal = (a, b) => a.length === b.length && timingSafeEqual(a, b);

function code(groupes, taille) {
  // Alphabet sans caractères ambigus (0/O, 1/I/L) : le code se dicte et se recopie.
  const alpha = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const octets = randomBytes(groupes * taille);
  let s = '';
  for (let i = 0; i < octets.length; i++) {
    if (i && i % taille === 0) s += '-';
    s += alpha[octets[i] % alpha.length];
  }
  return s;
}
const normaliser = (c) => String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const empreinte = (c) => sha(normaliser(c)).toString('hex');

// --- état persistant -------------------------------------------------------------------------------------------------
function lireAdmin() {
  try {
    const j = JSON.parse(readFileSync(ADMIN, 'utf8'));
    return { admins: j.admins ?? [], codeHash: j.codeHash ?? null, invitations: j.invitations ?? [] };
  } catch {
    return { admins: [], codeHash: null, invitations: [] };
  }
}
function ecrireAdmin(e) {
  const tmp = ADMIN + '.tmp';
  writeFileSync(tmp, JSON.stringify(e, null, 2), { mode: 0o600 });
  renameSync(tmp, ADMIN);
}
function lireFamilles() {
  if (!existsSync(FAMILLES)) return [];
  return readFileSync(FAMILLES, 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const i = l.indexOf(':');
      return { nom: l.slice(0, i), hash: l.slice(i + 1) };
    });
}
function ecrireFamilles(liste) {
  writeFileSync(FAMILLES, liste.map((f) => `${f.nom}:${f.hash}\n`).join(''), { mode: 0o600 });
  chmodSync(FAMILLES, 0o600);
}

function bcrypt(mdp) {
  return new Promise((ok, ko) => {
    const p = execFile('webdav', ['bcrypt', '--cost', '12'], { timeout: 20000 }, (e, out) => (e ? ko(e) : ok(out.trim())));
    p.stdin.end(mdp + '\n');
  });
}
const motDePasse = () => {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  while (s.length < 32) {
    const b = randomBytes(64);
    for (const o of b) if (o < 248 && s.length < 32) s += alpha[o % 62];
  }
  return s;
};

async function ecrireConfig(liste) {
  let t = readFileSync(ENTETE, 'utf8');
  if (!t.endsWith('\n')) t += '\n';
  if (liste.length === 0) {
    // Sans aucun compte, WebDAV désactiverait l'authentification : on garde un compte verrouillé.
    mkdirSync(join(DONNEES, '.verrouille'), { recursive: true });
    t += `  - username: verrouille\n    password: "{bcrypt}${await bcrypt(motDePasse())}"\n    directory: /data/.verrouille\n    permissions: none\n`;
  }
  for (const f of liste) t += `  - username: ${f.nom}\n    password: "{bcrypt}${f.hash}"\n    directory: /data/${f.nom}\n    permissions: CRUD\n`;
  writeFileSync(CONFIG, t, { mode: 0o600 });
  chmodSync(CONFIG, 0o600);
}

// --- supervision de WebDAV -------------------------------------------------------------------------------------------
let enfant = null;
let arret = false;
let voulu = false; // redémarrage demandé par appliquer() : pas de relance différée
function lancer() {
  enfant = spawn('webdav', ['-c', CONFIG], { stdio: 'inherit' });
  enfant.on('exit', (c) => {
    enfant = null;
    if (arret || voulu) return;
    console.error(`WebDAV arrêté (code ${c}), relance dans 2 s.`);
    setTimeout(lancer, 2000);
  });
}
async function pret(ms = 15000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    try {
      const r = await fetch(`${WEBDAV}/__webdav__/health`, { signal: AbortSignal.timeout(2000) });
      if (r.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}
async function appliquer(liste) {
  ecrireFamilles(liste);
  await ecrireConfig(liste);
  for (const f of liste) mkdirSync(join(DONNEES, f.nom), { recursive: true });
  voulu = true;
  try {
    if (enfant) {
      const fini = new Promise((r) => enfant.once('exit', r));
      enfant.kill('SIGTERM');
      await fini;
    }
    lancer();
  } finally {
    voulu = false;
  }
  if (!(await pret())) throw new Error('WebDAV ne redémarre pas');
}

// --- limiteur : pas de force brute sur les codes et les mots de passe ------------------------------------------------
const essais = new Map();
function ip(req) {
  const xff = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return xff.length ? xff[xff.length - 1] : req.socket.remoteAddress ?? '?';
}
function bloque(cle) {
  const e = essais.get(cle);
  return !!e && e.n >= 8 && Date.now() - e.t < 15 * 60 * 1000;
}
function rate(cle) {
  const e = essais.get(cle);
  if (!e || Date.now() - e.t > 15 * 60 * 1000) essais.set(cle, { n: 1, t: Date.now() });
  else e.n += 1;
}

// --- HTTP ------------------------------------------------------------------------------------------------------------
class Erreur extends Error {
  constructor(statut, message) {
    super(message);
    this.statut = statut;
  }
}
const admins = () => lireAdmin().admins;

async function identifier(req) {
  const h = String(req.headers.authorization ?? '');
  if (!h.startsWith('Basic ')) throw new Erreur(401, 'Identifiants requis.');
  const cle = 'auth:' + ip(req);
  if (bloque(cle)) throw new Erreur(429, 'Trop d’essais. Réessayez dans quelques minutes.');
  const nom = Buffer.from(h.slice(6), 'base64').toString('utf8').split(':')[0];
  // On demande à WebDAV lui-même : l'identité est valide si le serveur accepte ces identifiants.
  const r = await fetch(`${WEBDAV}/`, { method: 'PROPFIND', headers: { authorization: h, depth: '0' }, signal: AbortSignal.timeout(5000) });
  if (r.status === 401 || r.status === 403) {
    rate(cle);
    throw new Erreur(401, 'Identifiant ou mot de passe refusé.');
  }
  return nom;
}
async function exigerAdmin(req) {
  const nom = await identifier(req);
  if (!admins().includes(nom)) throw new Erreur(403, 'Réservé à l’administrateur du serveur.');
  return nom;
}

async function creerCompte(nom) {
  if (!NOM.test(nom ?? '')) throw new Erreur(400, 'Nom invalide : minuscules, chiffres et tirets, 2 à 31 caractères.');
  const liste = lireFamilles();
  if (liste.some((f) => f.nom === nom) || nom === 'verrouille') throw new Erreur(409, 'Ce nom est déjà pris.');
  if (liste.length >= MAX_FAMILLES) throw new Erreur(409, 'Le serveur a atteint sa limite de comptes.');
  const mdp = motDePasse();
  liste.push({ nom, hash: await bcrypt(mdp) });
  await appliquer(liste);
  return mdp;
}

function taille(dossier, profondeur = 0) {
  let t = 0;
  try {
    for (const e of readdirSync(dossier, { withFileTypes: true })) {
      const p = join(dossier, e.name);
      t += e.isDirectory() && profondeur < 6 ? taille(p, profondeur + 1) : e.isFile() ? statSync(p).size : 0;
    }
  } catch {}
  return t;
}

async function corps(req) {
  let s = '';
  for await (const c of req) {
    s += c;
    if (s.length > 4096) throw new Erreur(413, 'Requête trop grande.');
  }
  try {
    return s ? JSON.parse(s) : {};
  } catch {
    throw new Erreur(400, 'JSON invalide.');
  }
}

async function route(req, url) {
  const m = req.method;
  const p = url.pathname.replace(/^\/__admin__/, '') || '/';

  if (m === 'GET' && p === '/etat') return { version: 1, initialise: admins().length > 0 };

  if (m === 'POST' && p === '/amorcer') {
    const cle = 'code:' + ip(req);
    if (bloque(cle)) throw new Erreur(429, 'Trop d’essais. Réessayez dans quelques minutes.');
    const e = lireAdmin();
    if (e.admins.length > 0) throw new Erreur(409, 'Ce serveur a déjà un administrateur.');
    const b = await corps(req);
    if (!e.codeHash || !egal(Buffer.from(empreinte(b.code), 'hex'), Buffer.from(e.codeHash, 'hex'))) {
      rate(cle);
      throw new Erreur(403, 'Code d’installation incorrect.');
    }
    const mdp = await creerCompte(b.nom);
    ecrireAdmin({ ...lireAdmin(), admins: [b.nom], codeHash: null });
    try { writeFileSync(CODE_FICHIER, 'Utilisé : ce code ne sert plus.\n'); } catch {}
    return { nom: b.nom, motDePasse: mdp };
  }

  if (m === 'POST' && p === '/inscription') {
    const cle = 'code:' + ip(req);
    if (bloque(cle)) throw new Erreur(429, 'Trop d’essais. Réessayez dans quelques minutes.');
    const b = await corps(req);
    const e = lireAdmin();
    const h = empreinte(b.invitation);
    const i = e.invitations.findIndex((x) => egal(Buffer.from(x.hash, 'hex'), Buffer.from(h, 'hex')) && x.expire > Date.now());
    if (i < 0) {
      rate(cle);
      throw new Erreur(403, 'Invitation invalide ou expirée.');
    }
    const mdp = await creerCompte(b.nom);
    const f = lireAdmin();
    f.invitations = f.invitations.filter((x) => x.hash !== e.invitations[i].hash);
    ecrireAdmin(f);
    return { nom: b.nom, motDePasse: mdp };
  }

  if (m === 'GET' && p === '/moi') {
    const nom = await identifier(req);
    return { nom, admin: admins().includes(nom) };
  }

  if (m === 'GET' && p === '/familles') {
    await exigerAdmin(req);
    const a = admins();
    return lireFamilles().map((f) => ({ nom: f.nom, admin: a.includes(f.nom), octets: taille(join(DONNEES, f.nom)) }));
  }
  if (m === 'POST' && p === '/invitations') {
    await exigerAdmin(req);
    const e = lireAdmin();
    e.invitations = e.invitations.filter((x) => x.expire > Date.now()).slice(-19);
    const c = code(4, 4);
    const expire = Date.now() + VALIDITE_INVITATION;
    e.invitations.push({ hash: empreinte(c), expire });
    ecrireAdmin(e);
    return { code: c, expire };
  }
  if (m === 'GET' && p === '/invitations') {
    await exigerAdmin(req);
    return lireAdmin().invitations.filter((x) => x.expire > Date.now()).map((x) => ({ id: x.hash.slice(0, 12), expire: x.expire }));
  }
  let r;
  if (m === 'DELETE' && (r = p.match(/^\/invitations\/([0-9a-f]{12})$/))) {
    await exigerAdmin(req);
    const e = lireAdmin();
    e.invitations = e.invitations.filter((x) => !x.hash.startsWith(r[1]));
    ecrireAdmin(e);
    return { ok: true };
  }
  if (m === 'DELETE' && (r = p.match(/^\/familles\/([a-z0-9-]{2,31})$/))) {
    const moi = await exigerAdmin(req);
    if (r[1] === moi || admins().includes(r[1])) throw new Erreur(400, 'Un administrateur ne peut pas être retiré ici.');
    const liste = lireFamilles();
    if (!liste.some((f) => f.nom === r[1])) throw new Erreur(404, 'Famille inconnue.');
    await appliquer(liste.filter((f) => f.nom !== r[1]));
    return { ok: true }; // les fichiers chiffrés restent sur le disque
  }
  if (m === 'POST' && (r = p.match(/^\/familles\/([a-z0-9-]{2,31})\/mot-de-passe$/))) {
    await exigerAdmin(req);
    const liste = lireFamilles();
    const f = liste.find((x) => x.nom === r[1]);
    if (!f) throw new Erreur(404, 'Famille inconnue.');
    const mdp = motDePasse();
    f.hash = await bcrypt(mdp);
    await appliquer(liste);
    return { nom: f.nom, motDePasse: mdp };
  }
  throw new Erreur(404, 'Inconnu.');
}

const serveur = createServer(async (req, res) => {
  const origine = req.headers.origin;
  const entetes = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
  if (origine && ORIGINES.includes(origine)) {
    entetes['access-control-allow-origin'] = origine;
    entetes['vary'] = 'Origin';
    entetes['access-control-allow-headers'] = 'Authorization, Content-Type';
    entetes['access-control-allow-methods'] = 'GET, POST, DELETE, OPTIONS';
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, entetes);
    return res.end();
  }
  try {
    const url = new URL(req.url, 'http://x');
    const out = await route(req, url);
    res.writeHead(200, entetes);
    res.end(JSON.stringify(out));
  } catch (e) {
    const statut = e instanceof Erreur ? e.statut : 500;
    if (!(e instanceof Erreur)) console.error(e);
    res.writeHead(statut, entetes);
    res.end(JSON.stringify({ erreur: e instanceof Erreur ? e.message : 'Erreur du serveur.' }));
  }
});

// --- démarrage -------------------------------------------------------------------------------------------------------
async function demarrer() {
  mkdirSync(ETAT, { recursive: true });
  const e = lireAdmin();
  if (e.admins.length === 0 && !e.codeHash) {
    const c = code(4, 4);
    ecrireAdmin({ ...e, codeHash: empreinte(c) });
    writeFileSync(CODE_FICHIER, `Code d'installation : ${c}\nÀ saisir dans Pousse (Choisir le stockage › Mon serveur) pour créer le compte administrateur.\n`, { mode: 0o600 });
    try { chmodSync(CODE_FICHIER, 0o600); } catch {}
    console.log(`Code d'installation généré : ${CODE_FICHIER}`);
  }
  if (!existsSync(CONFIG) || readFileSync(CONFIG, 'utf8').length < 10) await ecrireConfig(lireFamilles());
  lancer();
  serveur.listen(PORT_ADMIN, '0.0.0.0');
}

const arreter = () => {
  arret = true;
  enfant?.kill('SIGTERM');
  serveur.close();
  setTimeout(() => process.exit(0), 500);
};
process.on('SIGTERM', arreter);
process.on('SIGINT', arreter);

if (process.argv[2] === 'promouvoir') {
  // Usage : docker compose exec webdav node /app/admin.mjs promouvoir <nom> (famille.sh promouvoir)
  const nom = process.argv[3];
  if (!lireFamilles().some((f) => f.nom === nom)) {
    console.error('Famille inconnue : ' + nom);
    process.exit(1);
  }
  const e = lireAdmin();
  ecrireAdmin({ ...e, admins: [...new Set([...e.admins, nom])], codeHash: null });
  console.log(nom + ' est administrateur du serveur.');
  process.exit(0);
} else {
  await demarrer();
}
