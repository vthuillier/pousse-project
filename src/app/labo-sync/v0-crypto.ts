// Chiffrement des événements du prototype v0.
// Uniquement des primitives libsodium : aucune crypto maison.
//
// Simplification v0 : l'événement est chiffré directement avec la clé du carnet.
// La hiérarchie complète (clés de section, clé par entrée) arrive en v1/v2.
import sodium from 'libsodium-wrappers-sumo';

export const ENVELOPE_VERSION = 1;
export const ENVELOPE_ALG = 'xchacha20poly1305-ietf';

/** Fichier chiffré tel qu'écrit dans `events/` sur le stockage de synchro. */
export interface Envelope {
  v: number;
  alg: string;
  /** Identifiant de l'événement, lié au chiffré comme donnée associée. */
  id: string;
  nonce: string; // base64url
  ct: string; // base64url
}

export async function ready(): Promise<typeof sodium> {
  await sodium.ready;
  return sodium;
}

/** Clé aléatoire de 256 bits pour un carnet. */
export async function generateBookKey(): Promise<Uint8Array> {
  const s = await ready();
  return s.crypto_aead_xchacha20poly1305_ietf_keygen();
}

export async function keyToString(key: Uint8Array): Promise<string> {
  const s = await ready();
  return s.to_base64(key, s.base64_variants.URLSAFE_NO_PADDING);
}

export async function keyFromString(text: string): Promise<Uint8Array> {
  const s = await ready();
  const key = s.from_base64(text.trim(), s.base64_variants.URLSAFE_NO_PADDING);
  if (key.length !== s.crypto_aead_xchacha20poly1305_ietf_KEYBYTES) {
    throw new Error('Clé de carnet invalide (longueur)');
  }
  return key;
}

export async function encryptEvent(key: Uint8Array, id: string, event: unknown): Promise<Envelope> {
  const s = await ready();
  const nonce = s.randombytes_buf(s.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const plaintext = s.from_string(JSON.stringify(event));
  const ct = s.crypto_aead_xchacha20poly1305_ietf_encrypt(plaintext, s.from_string(id), null, nonce, key);
  const b64 = (b: Uint8Array) => s.to_base64(b, s.base64_variants.URLSAFE_NO_PADDING);
  return { v: ENVELOPE_VERSION, alg: ENVELOPE_ALG, id, nonce: b64(nonce), ct: b64(ct) };
}

export async function decryptEvent<T = unknown>(key: Uint8Array, env: Envelope): Promise<T> {
  const s = await ready();
  if (env.v !== ENVELOPE_VERSION || env.alg !== ENVELOPE_ALG) {
    throw new Error(`Format d'enveloppe non pris en charge : v${env.v} ${env.alg}`);
  }
  const fromB64 = (t: string) => s.from_base64(t, s.base64_variants.URLSAFE_NO_PADDING);
  // Lève une exception si la clé est fausse ou si le fichier a été altéré.
  const plain = s.crypto_aead_xchacha20poly1305_ietf_decrypt(
    null,
    fromB64(env.ct),
    s.from_string(env.id),
    fromB64(env.nonce),
    key,
  );
  return JSON.parse(s.to_string(plain)) as T;
}
