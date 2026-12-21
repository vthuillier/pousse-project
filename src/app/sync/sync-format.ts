// Format du dossier de synchro d'un carnet (voir docs/format-v1.md, §4).
//
//   Pousse-Carnet-<8 derniers caractères de l'id>/
//     manifest.enc            enveloppe binaire, clé du carnet, AD "sync-manifest:<childId>"
//     keys/sections.json      clés de section enveloppées par la clé du carnet
//     profile/<uuid v7>.json  profil de l'enfant chiffré ; le plus récent l'emporte
//     events/<eventId>.json   un fichier par événement, jamais modifié
//     media/<id>.meta.json    métadonnées chiffrées et clé du média enveloppée
//     media/<id>.orig         original chiffré (enveloppe binaire)
//     media/<id>.thumb        miniature chiffrée (images seulement)
import type { EventRecord, MediaRecord } from '../core/keyring';
import { fromBase64, open, seal, toBase64 } from '../core/crypto';
import type { Section } from '../core/model';

export const SYNC_FORMAT = 'pousse-sync';
export const SYNC_VERSION = 1;

export const folderName = (childId: string) => `Pousse-Carnet-${childId.replaceAll('-', '').slice(-8)}`;
export const MANIFEST = 'manifest.enc';
export const SECTIONS = 'sections.json';
export const eventFile = (id: string) => `${id}.json`;
export const mediaMetaFile = (id: string) => `${id}.meta.json`;
export const mediaDataFile = (id: string, variant: 'thumb' | 'original') => `${id}.${variant === 'thumb' ? 'thumb' : 'orig'}`;

/** Identifiant contenu dans un nom de fichier, ou null si le nom ne suit pas le format. */
export function idOf(name: string, suffix: string): string | null {
  if (!name.endsWith(suffix)) return null;
  const id = name.slice(0, -suffix.length);
  return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
export const jsonBytes = (v: unknown) => enc.encode(JSON.stringify(v));
export const parseJson = <T>(b: Uint8Array): T => JSON.parse(dec.decode(b)) as T;

// --- Manifeste -------------------------------------------------------------------

export interface SyncManifest {
  format: typeof SYNC_FORMAT;
  version: number;
  childId: string;
  createdAt: string;
}

const adManifest = (childId: string) => `sync-manifest:${childId}`;

export function sealManifest(carnetKey: Uint8Array, m: SyncManifest): Promise<Uint8Array> {
  return seal(carnetKey, adManifest(m.childId), jsonBytes(m));
}

/** Ouvre le manifeste : échoue si la clé ne correspond pas à ce carnet. */
export async function openManifest(carnetKey: Uint8Array, childId: string, data: Uint8Array): Promise<SyncManifest> {
  const m = parseJson<SyncManifest>(await open(carnetKey, adManifest(childId), data));
  if (m.format !== SYNC_FORMAT || m.childId !== childId) throw new Error('Ce dossier ne correspond pas à ce carnet');
  if (m.version > SYNC_VERSION) throw new Error('Ce carnet a été créé par une version plus récente de Pousse. Mettez l’app à jour.');
  return m;
}

// --- Fichiers JSON (leur contenu est déjà chiffré) ----------------------------------

export interface SectionsFile {
  v: 1;
  health: string;
  memories: string;
}

export interface ProfileFile {
  v: 1;
  data: string;
}

export interface EventFile {
  v: 1;
  id: string;
  section: Section;
  data: string;
  wrappedKey: string;
}

export interface MediaMetaFile {
  v: 1;
  id: string;
  section: Section;
  meta: string;
  wrappedKey: string;
}

export const toEventFile = (r: EventRecord): EventFile => ({ v: 1, id: r.id, section: r.section, data: r.data!, wrappedKey: r.wrappedKey! });
export const fromEventFile = (f: EventFile, childId: string): EventRecord => ({
  id: f.id,
  childId,
  section: f.section,
  data: f.data,
  wrappedKey: f.wrappedKey,
});
export const toMediaMetaFile = (r: MediaRecord): MediaMetaFile => ({ v: 1, id: r.id, section: r.section, meta: r.meta!, wrappedKey: r.wrappedKey! });
export const fromMediaMetaFile = (f: MediaMetaFile, childId: string): MediaRecord => ({
  id: f.id,
  childId,
  section: f.section,
  meta: f.meta,
  wrappedKey: f.wrappedKey,
});

// --- Invitation (QR code) ------------------------------------------------------------
// Contient la clé du carnet : ne se montre qu'en face à face, jamais par le stockage.

export type ProviderId = 'gdrive' | 'webdav';

export interface Invitation {
  provider: ProviderId;
  childId: string;
  /** Référence du dossier du carnet dans le stockage (identifiant Drive, ou nom du dossier sur le serveur). */
  folder: string;
  carnetKey: Uint8Array;
  /** Serveur auto-hébergé : adresse et identifiant du compte de la famille. */
  server?: { url: string; username: string; password: string };
}

const INVITE_PREFIX = 'pousse-invite:1:';

export async function encodeInvitation(i: Invitation): Promise<string> {
  const body: Record<string, string> = { p: i.provider, c: i.childId, f: i.folder, k: await toBase64(i.carnetKey) };
  if (i.server) Object.assign(body, { s: i.server.url, u: i.server.username, w: i.server.password });
  const json = new TextEncoder().encode(JSON.stringify(body));
  let bin = '';
  for (const b of json) bin += String.fromCharCode(b);
  return INVITE_PREFIX + btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export async function decodeInvitation(text: string): Promise<Invitation> {
  const t = text.trim();
  if (!t.startsWith(INVITE_PREFIX)) throw new Error('Ce code n’est pas une invitation Pousse');
  let body: { p?: string; c?: string; f?: string; k?: string; s?: string; u?: string; w?: string };
  try {
    const b64 = t.slice(INVITE_PREFIX.length).replaceAll('-', '+').replaceAll('_', '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    body = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
  } catch {
    throw new Error('Invitation illisible');
  }
  if ((body.p !== 'gdrive' && body.p !== 'webdav') || !body.c || !body.f || !body.k) throw new Error('Invitation incomplète');
  if (body.p === 'webdav' && (!body.s || !body.u || !body.w)) throw new Error('Invitation incomplète');
  const carnetKey = await fromBase64(body.k);
  if (carnetKey.length !== 32) throw new Error('Invitation incomplète');
  const server = body.p === 'webdav' ? { url: body.s!, username: body.u!, password: body.w! } : undefined;
  return { provider: body.p, childId: body.c, folder: body.f, carnetKey, server };
}
