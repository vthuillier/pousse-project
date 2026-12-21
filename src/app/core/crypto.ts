// Primitives cryptographiques de Pousse : uniquement libsodium (libsodium-wrappers-sumo).
// Aucune primitive maison : ce fichier assemble des appels libsodium et rien d'autre.
//
// Enveloppe chiffrée (voir docs/format-v1.md) :
//   octet 0        : version de l'enveloppe (1)
//   octets 1..24   : nonce aléatoire (XChaCha20-Poly1305 IETF)
//   octets 25..    : texte chiffré + étiquette d'authentification (16 octets)
// L'identifiant de l'objet chiffré est lié comme donnée associée (AD) : une enveloppe copiée
// sur un autre objet est refusée.
import sodium from 'libsodium-wrappers-sumo';

export const ENVELOPE_VERSION = 1;
export const KEY_BYTES = 32;
export const NONCE_BYTES = 24;
const TAG_BYTES = 16;

/**
 * Paramètres Argon2id pour la clé de secours.
 *
 * Choix : opslimit 3, memlimit 64 Mio. Le mot de passe (6 mots = 66 bits) n'a que peu d'entropie ;
 * le coût d'Argon2id ralentit une attaque hors ligne, mais les 66 bits restent la vraie protection.
 * 64 Mio et 3 passes visent ~0,5-1 s sur un téléphone de milieu de gamme dans une WebView (wasm,
 * plus lent que le natif) sans dépasser la mémoire disponible. Les paramètres sont écrits dans
 * l'enveloppe : on pourra les durcir plus tard sans casser les anciennes clés.
 */
export const ARGON2_OPSLIMIT = 3;
export const ARGON2_MEMLIMIT = 64 * 1024 * 1024;
export const ARGON2_SALT_BYTES = 16;

export interface Argon2Params {
  opslimit: number;
  memlimit: number;
}
export const DEFAULT_ARGON2: Argon2Params = { opslimit: ARGON2_OPSLIMIT, memlimit: ARGON2_MEMLIMIT };

export async function ready(): Promise<typeof sodium> {
  await sodium.ready;
  return sodium;
}

export async function randomKey(): Promise<Uint8Array> {
  const s = await ready();
  return s.crypto_aead_xchacha20poly1305_ietf_keygen();
}

export async function randomBytes(n: number): Promise<Uint8Array> {
  const s = await ready();
  return s.randombytes_buf(n);
}

/** Entier uniforme dans [0, upper[ (sans biais). */
export async function randomInt(upper: number): Promise<number> {
  const s = await ready();
  return s.randombytes_uniform(upper);
}

/** Chiffre `plain` ; `ad` identifie l'objet (donnée associée, authentifiée mais non chiffrée). */
export async function seal(key: Uint8Array, ad: string, plain: Uint8Array): Promise<Uint8Array> {
  const s = await ready();
  checkKey(key);
  const nonce = s.randombytes_buf(NONCE_BYTES);
  const ct = s.crypto_aead_xchacha20poly1305_ietf_encrypt(plain, s.from_string(ad), null, nonce, key);
  const out = new Uint8Array(1 + NONCE_BYTES + ct.length);
  out[0] = ENVELOPE_VERSION;
  out.set(nonce, 1);
  out.set(ct, 1 + NONCE_BYTES);
  return out;
}

/** Déchiffre une enveloppe. Lève une erreur si la clé, l'identifiant ou les octets sont faux. */
export async function open(key: Uint8Array, ad: string, envelope: Uint8Array): Promise<Uint8Array> {
  const s = await ready();
  checkKey(key);
  if (envelope.length < 1 + NONCE_BYTES + TAG_BYTES) throw new Error('Enveloppe trop courte');
  if (envelope[0] !== ENVELOPE_VERSION) throw new Error(`Version d'enveloppe non prise en charge : ${envelope[0]}`);
  const nonce = envelope.subarray(1, 1 + NONCE_BYTES);
  const ct = envelope.subarray(1 + NONCE_BYTES);
  return s.crypto_aead_xchacha20poly1305_ietf_decrypt(null, ct, s.from_string(ad), nonce, key);
}

export async function sealJson(key: Uint8Array, ad: string, value: unknown): Promise<Uint8Array> {
  const s = await ready();
  return seal(key, ad, s.from_string(JSON.stringify(value)));
}

export async function openJson<T>(key: Uint8Array, ad: string, envelope: Uint8Array): Promise<T> {
  const s = await ready();
  return JSON.parse(s.to_string(await open(key, ad, envelope))) as T;
}

/** Dérive une clé de la clé du coffre (BLAKE2b via crypto_kdf). `context` : 8 caractères ASCII. */
export async function deriveSubkey(master: Uint8Array, context: string, id: number): Promise<Uint8Array> {
  const s = await ready();
  if (context.length !== 8) throw new Error('Le contexte de dérivation fait 8 caractères');
  checkKey(master);
  return s.crypto_kdf_derive_from_key(KEY_BYTES, id, context, master);
}

/** Argon2id (crypto_pwhash) : clé de 256 bits à partir d'un mot de passe et d'un sel. */
export async function argon2id(
  password: Uint8Array,
  salt: Uint8Array,
  params: Argon2Params = DEFAULT_ARGON2,
): Promise<Uint8Array> {
  const s = await ready();
  if (salt.length !== s.crypto_pwhash_SALTBYTES) throw new Error('Sel Argon2id invalide');
  return s.crypto_pwhash(KEY_BYTES, password, salt, params.opslimit, params.memlimit, s.crypto_pwhash_ALG_ARGON2ID13);
}

export async function randomSalt(): Promise<Uint8Array> {
  const s = await ready();
  return s.randombytes_buf(s.crypto_pwhash_SALTBYTES);
}

/** Efface une clé en mémoire (au mieux : JavaScript ne garantit pas l'absence de copies). */
export function wipe(...keys: (Uint8Array | null | undefined)[]): void {
  for (const k of keys) k?.fill(0);
}

export async function toBase64(bytes: Uint8Array): Promise<string> {
  const s = await ready();
  return s.to_base64(bytes, s.base64_variants.ORIGINAL);
}

export async function fromBase64(text: string): Promise<Uint8Array> {
  const s = await ready();
  return s.from_base64(text, s.base64_variants.ORIGINAL);
}

export async function utf8(text: string): Promise<Uint8Array> {
  const s = await ready();
  return s.from_string(text);
}

function checkKey(key: Uint8Array): void {
  if (key.length !== KEY_BYTES) throw new Error('Clé de 256 bits attendue');
}
