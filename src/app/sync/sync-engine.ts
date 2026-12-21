// Moteur de synchro, indépendant d'Angular et du stockage : testable avec MemoryStorage.
//
// Principe : chaque appareil garde un carnet complet. Le dossier de synchro contient un fichier par
// événement et par média, déjà chiffrés. Un cycle de synchro :
//   1. médias : télécharge ceux qui manquent, envoie les siens, efface du stockage ceux détruits ;
//   2. événements : idem ; les suppressions reçues détruisent l'entrée sur cet appareil aussi ;
//   3. profil : le plus récent l'emporte.
// Rien n'est jamais réécrit : deux appareils hors ligne ne peuvent pas se marcher dessus.
import { v7 as uuidv7 } from 'uuid';
import { wipe } from '../core/crypto';
import type { SyncBridge } from './bridge';
import {
  EventFile,
  eventFile,
  fromEventFile,
  fromMediaMetaFile,
  idOf,
  jsonBytes,
  MANIFEST,
  mediaDataFile,
  MediaMetaFile,
  mediaMetaFile,
  openManifest,
  parseJson,
  ProfileFile,
  sealManifest,
  SECTIONS,
  SectionsFile,
  SYNC_FORMAT,
  SYNC_VERSION,
  toEventFile,
  toMediaMetaFile,
} from './sync-format';
import type { RemoteFile, StorageQuota, SyncStorage } from './storage';

/** Ce que cet appareil retient d'un cycle à l'autre (chiffré dans la base locale). */
export interface SyncCursor {
  /** Dernier fichier de profil lu ou écrit. */
  profileFile?: string;
  /** `updatedAt` du profil local au dernier envoi. */
  profileSentAt?: string;
}

export interface SyncReport {
  sent: number;
  received: number;
  deletedRemote: number;
  shreddedHere: number;
  rejected: number;
  quota: StorageQuota | null;
  cursor: SyncCursor;
}

const EVENT_SUFFIX = '.json';
const META_SUFFIX = '.meta.json';

/** Crée le contenu de départ d'un dossier vide : manifeste, clés de section, puis un premier cycle. */
export async function publishCarnet(storage: SyncStorage, bridge: SyncBridge, childId: string): Promise<SyncReport> {
  const key = bridge.carnetKey(childId);
  try {
    const rec = bridge.childRecord(childId);
    await storage.write('', MANIFEST, await sealManifest(key, { format: SYNC_FORMAT, version: SYNC_VERSION, childId, createdAt: new Date().toISOString() }));
    const sections: SectionsFile = { v: 1, health: rec.wrappedHealthKey, memories: rec.wrappedMemoriesKey };
    await storage.write('keys', SECTIONS, jsonBytes(sections));
  } finally {
    wipe(key);
  }
  return syncCarnet(storage, bridge, childId, {});
}

/**
 * Rejoint un carnet partagé : vérifie la clé avec le manifeste, reprend les clés de section et le
 * profil, puis télécharge tout le reste.
 */
export async function joinCarnet(storage: SyncStorage, bridge: SyncBridge, childId: string, carnetKey: Uint8Array): Promise<SyncReport> {
  const find = async (dir: '' | 'keys', name: string) => {
    const f = (await storage.list(dir)).find((x) => x.name === name);
    if (!f) throw new Error('Dossier du carnet incomplet ou inaccessible');
    return storage.read(f);
  };
  await openManifest(carnetKey, childId, await find('', MANIFEST));
  const sections = parseJson<SectionsFile>(await find('keys', SECTIONS));
  const profileFile = latest(await storage.list('profile'));
  if (!profileFile) throw new Error('Profil de l’enfant introuvable dans le dossier');
  const profile = parseJson<ProfileFile>(await storage.read(profileFile));
  await bridge.adoptChild({
    childId,
    carnetKey,
    wrappedHealthKey: sections.health,
    wrappedMemoriesKey: sections.memories,
    sealedProfile: profile.data,
  });
  // Le profil reçu est déjà le profil local : rien à renvoyer.
  const rec = bridge.childRecord(childId);
  return syncCarnet(storage, bridge, childId, { profileFile: profileFile.name, profileSentAt: rec.updatedAt });
}

/** Un cycle de synchro complet pour un enfant. */
export async function syncCarnet(storage: SyncStorage, bridge: SyncBridge, childId: string, cursor: SyncCursor): Promise<SyncReport> {
  const report: SyncReport = { sent: 0, received: 0, deletedRemote: 0, shreddedHere: 0, rejected: 0, quota: null, cursor: { ...cursor } };
  await syncMedia(storage, bridge, childId, report);
  await syncEvents(storage, bridge, childId, report);
  await syncProfile(storage, bridge, childId, report);
  report.quota = await storage.quota().catch(() => null);
  return report;
}

async function syncMedia(storage: SyncStorage, bridge: SyncBridge, childId: string, report: SyncReport): Promise<void> {
  const remote = byName(await storage.list('media'));
  const local = new Map((await bridge.localMedia(childId)).map((m) => [m.id, m]));

  // Réception : seulement si les métadonnées et l'original sont là (un envoi interrompu se termine plus tard).
  for (const [name, metaFile] of remote) {
    const id = idOf(name, META_SUFFIX);
    if (!id || local.has(id)) continue;
    const orig = remote.get(mediaDataFile(id, 'original'));
    if (!orig) continue;
    const thumb = remote.get(mediaDataFile(id, 'thumb'));
    const meta = parseJson<MediaMetaFile>(await storage.read(metaFile));
    if (meta.id !== id) {
      report.rejected++;
      continue;
    }
    const ok = await bridge.importMedia(fromMediaMetaFile(meta, childId), {
      original: await storage.read(orig),
      thumb: thumb ? await storage.read(thumb) : undefined,
    });
    if (ok) report.received++;
    else report.rejected++;
  }

  for (const m of local.values()) {
    const names = [mediaMetaFile(m.id), mediaDataFile(m.id, 'original'), mediaDataFile(m.id, 'thumb')];
    if (!m.wrappedKey || !m.meta) {
      // Média détruit ici : ses fichiers disparaissent aussi du stockage.
      for (const n of names) report.deletedRemote += await remove(storage, remote.get(n));
      continue;
    }
    if (remote.has(mediaMetaFile(m.id))) continue;
    // Fichiers d'abord, métadonnées en dernier : l'autre appareil n'importe qu'un média complet.
    for (const variant of ['original', 'thumb'] as const) {
      const name = mediaDataFile(m.id, variant);
      if (remote.has(name)) continue;
      const bytes = await bridge.readMediaFile(m.id, variant);
      if (bytes) await storage.write('media', name, bytes);
    }
    await storage.write('media', mediaMetaFile(m.id), jsonBytes(toMediaMetaFile(m)));
    report.sent++;
  }
}

async function syncEvents(storage: SyncStorage, bridge: SyncBridge, childId: string, report: SyncReport): Promise<void> {
  const remote = byName(await storage.list('events'));
  const localIds = new Set((await bridge.localEvents(childId)).map((e) => e.id));

  const incoming = [];
  for (const [name, file] of remote) {
    const id = idOf(name, EVENT_SUFFIX);
    if (!id || localIds.has(id)) continue;
    const f = parseJson<EventFile>(await storage.read(file));
    if (f.id !== id) {
      report.rejected++;
      continue;
    }
    incoming.push(fromEventFile(f, childId));
  }
  if (incoming.length) {
    const r = await bridge.importEvents(childId, incoming);
    report.received += r.added;
    report.shreddedHere += r.shredded;
    report.rejected += r.rejected;
  }

  // État local après import : les suppressions reçues ont pu détruire des entrées.
  for (const e of await bridge.localEvents(childId)) {
    const file = remote.get(eventFile(e.id));
    if (!e.data || !e.wrappedKey) {
      report.deletedRemote += await remove(storage, file);
    } else if (!file) {
      await storage.write('events', eventFile(e.id), jsonBytes(toEventFile(e)));
      report.sent++;
    }
  }
}

async function syncProfile(storage: SyncStorage, bridge: SyncBridge, childId: string, report: SyncReport): Promise<void> {
  const files = await storage.list('profile');
  const newest = latest(files);
  const cursor = report.cursor;
  if (newest && newest.name !== cursor.profileFile) {
    const f = parseJson<ProfileFile>(await storage.read(newest));
    const result = await bridge.importProfile(childId, f.data);
    if (result === 'applied') report.received++;
    // Modifié des deux côtés hors ligne : la version locale, plus récente, est renvoyée.
    if (result === 'local-newer') cursor.profileSentAt = undefined;
    cursor.profileFile = newest.name;
  }
  const rec = bridge.childRecord(childId);
  if (!cursor.profileSentAt || rec.updatedAt > cursor.profileSentAt) {
    const name = `${uuidv7()}.json`;
    const body: ProfileFile = { v: 1, data: rec.profile };
    await storage.write('profile', name, jsonBytes(body));
    cursor.profileFile = name;
    cursor.profileSentAt = rec.updatedAt;
    report.sent++;
  }
  // Les anciennes versions du profil ne servent plus.
  for (const f of files) if (f.name !== cursor.profileFile && f.name < (cursor.profileFile ?? '')) await remove(storage, f);
}

/** Fichier au nom le plus grand (les noms sont des UUID v7 : le plus récent). */
function latest(files: RemoteFile[]): RemoteFile | undefined {
  return files.filter((f) => idOf(f.name, '.json')).sort((a, b) => b.name.localeCompare(a.name))[0];
}

function byName(files: RemoteFile[]): Map<string, RemoteFile> {
  return new Map(files.map((f) => [f.name, f]));
}

async function remove(storage: SyncStorage, file: RemoteFile | undefined): Promise<number> {
  if (!file) return 0;
  await storage.delete(file);
  return 1;
}
