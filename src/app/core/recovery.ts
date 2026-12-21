// Clé de secours : 6 mots de la liste BIP39 française (66 bits), étirés par Argon2id.
// L'indice des mots (11 bits chacun) est le « mot de passe » d'Argon2id, pas l'orthographe :
// la saisie tolère casse, accents et espaces.
import { argon2id, Argon2Params, DEFAULT_ARGON2, open, randomInt, randomSalt, seal, toBase64, fromBase64 } from './crypto';
import { WORDLIST_FR } from './wordlist-fr';

export const RECOVERY_WORD_COUNT = 6;
const AD_RECOVERY = 'vault:recovery:v1';

/** Minuscules, sans accents, sans espaces superflus. */
export function normalizeWord(word: string): string {
  return word
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

let indexByNormalized: Map<string, number> | null = null;
function index(): Map<string, number> {
  if (!indexByNormalized) {
    indexByNormalized = new Map();
    WORDLIST_FR.forEach((w, i) => indexByNormalized!.set(normalizeWord(w), i));
  }
  return indexByNormalized;
}

/** Tire 6 mots au hasard (libsodium randombytes_uniform, sans biais). */
export async function generateRecoveryWords(): Promise<string[]> {
  const words: string[] = [];
  for (let i = 0; i < RECOVERY_WORD_COUNT; i++) words.push(WORDLIST_FR[await randomInt(WORDLIST_FR.length)]);
  return words;
}

/** Sépare une saisie libre (« Jardin  pomme… ») en mots. */
export function splitWords(input: string): string[] {
  return input.split(/[\s,;.\-]+/).filter(Boolean);
}

/** Indices des mots ; lève une erreur lisible si un mot est inconnu ou si le nombre est faux. */
export function wordsToIndices(words: string[]): number[] {
  const list = words.flatMap((w) => splitWords(w));
  if (list.length !== RECOVERY_WORD_COUNT) {
    throw new Error(`La clé de secours compte ${RECOVERY_WORD_COUNT} mots`);
  }
  return list.map((w) => {
    const i = index().get(normalizeWord(w));
    if (i === undefined) throw new Error(`Mot inconnu : « ${w} »`);
    return i;
  });
}

/** Mot de passe d'Argon2id : les 6 indices sur 2 octets chacun (big-endian). */
export function indicesToPassword(indices: number[]): Uint8Array {
  const out = new Uint8Array(indices.length * 2);
  indices.forEach((v, i) => {
    out[2 * i] = v >> 8;
    out[2 * i + 1] = v & 0xff;
  });
  return out;
}

/** Enveloppe de la clé du coffre protégée par la clé de secours (stockée en JSON). */
export interface RecoveryEnvelope {
  v: 1;
  kdf: 'argon2id13';
  opslimit: number;
  memlimit: number;
  salt: string;
  /** Clé du coffre chiffrée (base64). */
  wrapped: string;
}

export async function wrapWithRecovery(
  vaultKey: Uint8Array,
  words: string[],
  params: Argon2Params = DEFAULT_ARGON2,
): Promise<RecoveryEnvelope> {
  const salt = await randomSalt();
  const kek = await argon2id(indicesToPassword(wordsToIndices(words)), salt, params);
  try {
    const wrapped = await seal(kek, AD_RECOVERY, vaultKey);
    return {
      v: 1,
      kdf: 'argon2id13',
      opslimit: params.opslimit,
      memlimit: params.memlimit,
      salt: await toBase64(salt),
      wrapped: await toBase64(wrapped),
    };
  } finally {
    kek.fill(0);
  }
}

/** Retrouve la clé du coffre. Lève « Clé de secours incorrecte » si les mots sont faux. */
export async function unwrapWithRecovery(env: RecoveryEnvelope, words: string[]): Promise<Uint8Array> {
  const indices = wordsToIndices(words); // erreurs de saisie : message précis
  if (env.v !== 1 || env.kdf !== 'argon2id13') throw new Error('Format de clé de secours non pris en charge');
  const kek = await argon2id(indicesToPassword(indices), await fromBase64(env.salt), {
    opslimit: env.opslimit,
    memlimit: env.memlimit,
  });
  try {
    return await open(kek, AD_RECOVERY, await fromBase64(env.wrapped));
  } catch {
    throw new Error('Clé de secours incorrecte');
  } finally {
    kek.fill(0);
  }
}
