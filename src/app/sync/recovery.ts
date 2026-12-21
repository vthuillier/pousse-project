// Récupération par mot de passe : la clé du carnet est verrouillée par un mot de passe choisi par le parent
// (Argon2id, calculé sur le téléphone) puis déposée sur le serveur de la famille. Réinstaller l'app et se
// connecter avec ce mot de passe suffit alors pour retrouver le carnet. Le serveur ne voit jamais le mot de
// passe : il ne garde qu'une enveloppe chiffrée (XChaCha20-Poly1305). Sans le mot de passe ni les 6 mots, elle est inutilisable.
import { WebDavClient, WebDavError, WebDavStorage } from './webdav';
import { ARGON2_MEMLIMIT, ARGON2_OPSLIMIT, argon2id, fromBase64, open, randomSalt, seal, toBase64, utf8, wipe } from '../core/crypto';

export const RECOVERY_FILE = 'recovery.enc';
const AD = (childId: string) => `pousse-recovery:${childId}`;

/** Longueur minimale : le mot de passe est la seule protection si le serveur est volé (devinable hors ligne). */
export const MIN_PASSPHRASE = 14;

export function passphraseProblem(p: string): string | null {
  if (p.length < MIN_PASSPHRASE) return `Au moins ${MIN_PASSPHRASE} caractères : une phrase de passe courte, comme quatre mots, est plus sûre qu'un mot compliqué.`;
  if (new Set(p.toLowerCase()).size < 6) return 'Ce mot de passe est trop répétitif.';
  return null;
}

interface Stored {
  v: 1;
  childId: string;
  salt: string;
  ops: number;
  mem: number;
  /** Enveloppe de la clé du carnet, en base64. */
  key: string;
}

/** Octets à déposer sur le serveur. Sel nouveau à chaque fois : changer de mot de passe change tout. */
export async function sealRecovery(passphrase: string, childId: string, carnetKey: Uint8Array): Promise<Uint8Array> {
  const salt = await randomSalt();
  const wrapKey = await argon2id(await utf8(passphrase.normalize('NFKC')), salt);
  try {
    const stored: Stored = {
      v: 1,
      childId,
      salt: await toBase64(salt),
      ops: ARGON2_OPSLIMIT,
      mem: ARGON2_MEMLIMIT,
      key: await toBase64(await seal(wrapKey, AD(childId), carnetKey)),
    };
    return await utf8(JSON.stringify(stored));
  } finally {
    wipe(wrapKey);
  }
}

export class WrongPassphraseError extends Error {
  constructor() {
    super('Mot de passe de récupération incorrect.');
  }
}

/** Ouvre une enveloppe : renvoie l'identifiant de l'enfant et la clé du carnet. */
export async function openRecovery(passphrase: string, bytes: Uint8Array): Promise<{ childId: string; carnetKey: Uint8Array }> {
  let stored: Stored;
  try {
    stored = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('Fichier de récupération illisible.');
  }
  if (stored.v !== 1 || !stored.childId || !stored.salt || !stored.key) throw new Error('Fichier de récupération illisible.');
  // Bornes : un fichier modifié ne doit pas pouvoir demander des gigaoctets de mémoire au téléphone.
  if (!(stored.ops >= 1 && stored.ops <= 10) || !(stored.mem >= 8 * 1024 * 1024 && stored.mem <= 256 * 1024 * 1024)) throw new Error('Fichier de récupération illisible.');
  const wrapKey = await argon2id(await utf8(passphrase.normalize('NFKC')), await fromBase64(stored.salt), { opslimit: stored.ops, memlimit: stored.mem });
  try {
    const carnetKey = await open(wrapKey, AD(stored.childId), await fromBase64(stored.key));
    return { childId: stored.childId, carnetKey };
  } catch {
    throw new WrongPassphraseError();
  } finally {
    wipe(wrapKey);
  }
}

export interface FoundCarnet {
  childId: string;
  /** Nom du dossier du carnet sur le serveur. */
  folder: string;
  carnetKey: Uint8Array;
}

/**
 * Cherche sur le serveur les carnets du compte et ouvre leur enveloppe de récupération avec le mot de passe.
 * Ne touche à rien sur ce téléphone : à appeler AVANT de créer un coffre.
 */
export async function findRecoverable(client: WebDavClient, passphrase: string): Promise<FoundCarnet[]> {
  const entries = (await client.propfind([])) ?? [];
  const folders = entries.filter((e) => e.collection && e.name.startsWith('Pousse-Carnet-'));
  const found: FoundCarnet[] = [];
  let withFile = 0;
  let wrong = false;
  for (const f of folders) {
    let bytes: Uint8Array;
    try {
      bytes = await new WebDavStorage(client, f.name).read({ name: RECOVERY_FILE, ref: RECOVERY_FILE });
    } catch (e) {
      if (e instanceof WebDavError && e.status === 404) continue; // carnet sans mot de passe de récupération
      throw e;
    }
    withFile++;
    try {
      found.push({ ...(await openRecovery(passphrase, bytes)), folder: f.name });
    } catch (e) {
      if (e instanceof WrongPassphraseError) wrong = true;
      else throw e;
    }
  }
  if (found.length === 0 && wrong) throw new WrongPassphraseError();
  if (found.length === 0 && withFile === 0) throw new NoRecoveryError(folders.length);
  return found;
}

export class NoRecoveryError extends Error {
  constructor(readonly carnets: number) {
    super(
      carnets === 0
        ? 'Aucun carnet sur ce serveur pour cet identifiant.'
        : 'Les carnets de ce serveur n’ont pas de mot de passe de récupération. Il se définit depuis un téléphone qui a déjà le carnet (Réglages › Synchronisation).',
    );
  }
}
