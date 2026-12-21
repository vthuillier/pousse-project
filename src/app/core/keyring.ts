// Hiérarchie des clés du carnet, en fonctions pures (testables sans Angular ni SQLite).
//
//   clé du coffre (256 bits)
//     └── clé du carnet (une par enfant)          enveloppée par la clé du coffre
//           └── clés de section health/memories   enveloppées par la clé du carnet
//                 └── clé par entrée / par média  enveloppée par la clé de section
//
// Toutes les enveloppes lient leur identifiant en donnée associée : une enveloppe ne se
// déchiffre qu'à sa place. Détruire la clé d'une entrée (crypto-shredding) rend l'entrée illisible.
import { BookEvent, ChildProfile, ContentType, EventType, MediaRef, Section } from './model';
import { fromBase64, open, openJson, randomKey, seal, sealJson, toBase64, wipe } from './crypto';

export interface SectionKeys {
  health: Uint8Array;
  memories: Uint8Array;
}

export interface CarnetKeys {
  carnet: Uint8Array;
  sections: SectionKeys;
}

/** Ligne `children` telle que stockée (tout est chiffré, base64). */
export interface ChildRecord {
  id: string;
  wrappedCarnetKey: string;
  wrappedHealthKey: string;
  wrappedMemoriesKey: string;
  profile: string;
  updatedAt: string;
}

export interface EventRecord {
  id: string;
  childId: string;
  section: Section;
  /** Événement chiffré par la clé de l'entrée. null après destruction. */
  data: string | null;
  /** Clé de l'entrée enveloppée par la clé de section. null après destruction (crypto-shredding). */
  wrappedKey: string | null;
}

export interface MediaRecord {
  id: string;
  childId: string;
  section: Section;
  /** MediaRef chiffré par la clé du média. */
  meta: string | null;
  wrappedKey: string | null;
}

const adCarnet = (childId: string) => `carnet:${childId}`;
const adSection = (childId: string, s: Section) => `section:${childId}:${s}`;
const adProfile = (childId: string) => `profile:${childId}`;
const adEventKey = (id: string) => `entry-key:${id}`;
const adEvent = (id: string) => `event:${id}`;
const adMediaKey = (id: string) => `media-key:${id}`;
const adMediaMeta = (id: string) => `media-meta:${id}`;
const adMediaFile = (id: string, variant: 'thumb' | 'original') => `media-file:${id}:${variant}`;

export const sectionKey = (keys: CarnetKeys, s: Section): Uint8Array => keys.sections[s];

/** Crée les clés d'un nouvel enfant et la partie « clés » de sa ligne. */
export async function createCarnetKeys(
  vaultKey: Uint8Array,
  childId: string,
): Promise<{ keys: CarnetKeys; wrappedCarnetKey: string; wrappedHealthKey: string; wrappedMemoriesKey: string }> {
  const carnet = await randomKey();
  const health = await randomKey();
  const memories = await randomKey();
  return {
    keys: { carnet, sections: { health, memories } },
    wrappedCarnetKey: await toBase64(await seal(vaultKey, adCarnet(childId), carnet)),
    wrappedHealthKey: await toBase64(await seal(carnet, adSection(childId, 'health'), health)),
    wrappedMemoriesKey: await toBase64(await seal(carnet, adSection(childId, 'memories'), memories)),
  };
}

export async function unwrapCarnetKeys(vaultKey: Uint8Array, rec: ChildRecord): Promise<CarnetKeys> {
  const carnet = await open(vaultKey, adCarnet(rec.id), await fromBase64(rec.wrappedCarnetKey));
  return {
    carnet,
    sections: {
      health: await open(carnet, adSection(rec.id, 'health'), await fromBase64(rec.wrappedHealthKey)),
      memories: await open(carnet, adSection(rec.id, 'memories'), await fromBase64(rec.wrappedMemoriesKey)),
    },
  };
}

export function wipeCarnetKeys(k: CarnetKeys): void {
  wipe(k.carnet, k.sections.health, k.sections.memories);
}

export async function sealProfile(carnetKey: Uint8Array, profile: ChildProfile): Promise<string> {
  return toBase64(await sealJson(carnetKey, adProfile(profile.id), profile));
}

export async function openProfile(carnetKey: Uint8Array, childId: string, data: string): Promise<ChildProfile> {
  return openJson<ChildProfile>(carnetKey, adProfile(childId), await fromBase64(data));
}

/** Chiffre un événement : clé d'entrée aléatoire, enveloppée par la clé de section. */
export async function sealEvent(sectionK: Uint8Array, ev: BookEvent): Promise<EventRecord> {
  const entryKey = await randomKey();
  try {
    return {
      id: ev.id,
      childId: ev.childId,
      section: ev.section,
      data: await toBase64(await sealJson(entryKey, adEvent(ev.id), ev)),
      wrappedKey: await toBase64(await seal(sectionK, adEventKey(ev.id), entryKey)),
    };
  } finally {
    wipe(entryKey);
  }
}

/** Déchiffre un événement ; lève une erreur si la clé a été détruite ou si les données sont altérées. */
export async function openEvent(sectionK: Uint8Array, rec: EventRecord): Promise<BookEvent> {
  if (!rec.wrappedKey || !rec.data) throw new Error('Entrée détruite');
  const entryKey = await open(sectionK, adEventKey(rec.id), await fromBase64(rec.wrappedKey));
  try {
    const ev = await openJson<BookEvent>(entryKey, adEvent(rec.id), await fromBase64(rec.data));
    if (ev.id !== rec.id) throw new Error('Identifiant incohérent');
    return ev;
  } finally {
    wipe(entryKey);
  }
}

/** Clé de média neuve + enveloppe de ses métadonnées. */
export async function sealMedia(sectionK: Uint8Array, ref: MediaRef): Promise<{ record: MediaRecord; mediaKey: Uint8Array }> {
  const mediaKey = await randomKey();
  return {
    mediaKey,
    record: {
      id: ref.id,
      childId: ref.childId,
      section: ref.section,
      meta: await toBase64(await sealJson(mediaKey, adMediaMeta(ref.id), ref)),
      wrappedKey: await toBase64(await seal(sectionK, adMediaKey(ref.id), mediaKey)),
    },
  };
}

export async function unwrapMediaKey(sectionK: Uint8Array, rec: MediaRecord): Promise<Uint8Array> {
  if (!rec.wrappedKey) throw new Error('Média détruit');
  return open(sectionK, adMediaKey(rec.id), await fromBase64(rec.wrappedKey));
}

export async function openMediaRef(mediaKey: Uint8Array, rec: MediaRecord): Promise<MediaRef> {
  if (!rec.meta) throw new Error('Média détruit');
  return openJson<MediaRef>(mediaKey, adMediaMeta(rec.id), await fromBase64(rec.meta));
}

export const sealMediaFile = (mediaKey: Uint8Array, id: string, variant: 'thumb' | 'original', bytes: Uint8Array) =>
  seal(mediaKey, adMediaFile(id, variant), bytes);
export const openMediaFile = (mediaKey: Uint8Array, id: string, variant: 'thumb' | 'original', env: Uint8Array) =>
  open(mediaKey, adMediaFile(id, variant), env);

/**
 * Ce qu'il faut détruire quand on supprime une entrée : l'événement d'origine, toutes ses
 * corrections (elles contiennent le contenu) et les médias cités dans leurs contenus.
 */
export function shredTargets(events: BookEvent[], entryId: string): { eventIds: string[]; mediaIds: string[] } {
  const eventIds = new Set<string>([entryId]);
  const mediaIds = new Set<string>();
  const collect = (payload: unknown) => {
    const p = payload as { mediaIds?: string[]; photoMediaId?: string } | null;
    p?.mediaIds?.forEach((m) => mediaIds.add(m));
  };
  for (const ev of events) {
    if (ev.id === entryId) collect(ev.payload);
    else if (ev.type === 'correction') {
      const p = ev.payload as { targetId: string; payload: unknown };
      if (p.targetId === entryId) {
        eventIds.add(ev.id);
        collect(p.payload);
      }
    }
  }
  return { eventIds: [...eventIds], mediaIds: [...mediaIds] };
}

/** Types qui n'ont pas de section propre (héritée de la cible). */
export function isContentType(t: EventType): t is ContentType {
  return t !== 'correction' && t !== 'deletion';
}


/**
 * Reprend sur cet appareil un carnet reçu d'un autre membre (synchro) : vérifie que les clés de
 * section s'ouvrent avec la clé du carnet, puis enveloppe la clé du carnet par la clé du coffre local.
 */
export async function adoptCarnetKeys(
  vaultKey: Uint8Array,
  childId: string,
  carnetKey: Uint8Array,
  wrappedHealthKey: string,
  wrappedMemoriesKey: string,
): Promise<{ keys: CarnetKeys; wrappedCarnetKey: string }> {
  const carnet = new Uint8Array(carnetKey);
  const health = await open(carnet, adSection(childId, 'health'), await fromBase64(wrappedHealthKey));
  const memories = await open(carnet, adSection(childId, 'memories'), await fromBase64(wrappedMemoriesKey));
  return {
    keys: { carnet, sections: { health, memories } },
    wrappedCarnetKey: await toBase64(await seal(vaultKey, adCarnet(childId), carnet)),
  };
}
