// Carnet chiffré et persistant. Même comportement que MemoryCarnetService.
//
// - Base : SQLCipher sur Android (secret dérivé de la clé du coffre), IndexedDB sur le web (développement).
// - Chaque enregistrement est de plus chiffré par l'app (hiérarchie de clés : voir keyring.ts) : même
//   la base ouverte ne contient aucune donnée en clair.
// - Les données déchiffrées ne vivent qu'en mémoire, tant que le coffre est déverrouillé.
import { computed, Injectable, signal } from '@angular/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { v7 as uuidv7 } from 'uuid';
import { deriveSubkey, fromBase64, open, seal, toBase64, utf8, wipe } from './crypto';
import type { ImportReport, MediaVariant, SyncBridge } from '../sync/bridge';
import {
  adoptCarnetKeys,
  CarnetKeys,
  ChildRecord,
  createCarnetKeys,
  EventRecord,
  MediaRecord,
  openEvent,
  openMediaFile,
  openMediaRef,
  openProfile,
  sealEvent,
  sealMedia,
  sealMediaFile,
  sealProfile,
  sectionKey,
  shredTargets,
  unwrapCarnetKeys,
  unwrapMediaKey,
  wipeCarnetKeys,
} from './keyring';
import { processImage } from './media';
import {
  BookEvent,
  ChildProfile,
  ContentType,
  CorrectionPayload,
  Entry,
  EVENT_SCHEMA,
  EventType,
  MediaRef,
  PayloadByType,
  Precision,
  Section,
  SECTION_OF,
} from './model';
import { project } from './projection';
import { CarnetService, NewEntry } from './services';
import { CarnetStore, createStore } from './store';
import { SecureVaultService, VaultSession } from './vault.service';

const MEDIA_DIR = 'media';
const AD_AUTHOR = 'meta:author';
const AD_SELECTED = 'meta:selected-child';

const mediaPath = (id: string, variant: 'thumb' | 'original') => `${MEDIA_DIR}/${id}.${variant === 'thumb' ? 'thumb' : 'orig'}`;
const adSync = (childId: string) => `meta:sync:${childId}`;

/** Fichiers chiffrés des médias sur l'appareil ; remplaçable dans les tests. */
export interface MediaFileIO {
  write(path: string, bytes: Uint8Array): Promise<void>;
  read(path: string): Promise<Uint8Array>;
  remove(path: string): Promise<void>;
}

const filesystemIO: MediaFileIO = {
  async write(path, bytes) {
    await Filesystem.writeFile({ path, directory: Directory.Data, data: await toBase64(bytes), recursive: true });
  },
  async read(path) {
    const r = await Filesystem.readFile({ path, directory: Directory.Data });
    return r.data instanceof Blob ? new Uint8Array(await r.data.arrayBuffer()) : fromBase64(r.data);
  },
  async remove(path) {
    await Filesystem.deleteFile({ path, directory: Directory.Data });
  },
};

@Injectable()
export class SecureCarnetService extends CarnetService implements SyncBridge {
  /** Fabrique du stockage bas niveau ; remplaçable dans les tests. */
  storeFactory: () => CarnetStore = createStore;
  /** Accès aux fichiers des médias ; remplaçable dans les tests. */
  files: MediaFileIO = filesystemIO;
  /** Augmente à chaque écriture faite sur CET appareil (déclenche la synchro). */
  readonly localChanges = signal(0);
  private store: CarnetStore | null = null;
  private vaultKey: Uint8Array | null = null;
  private metaKey: Uint8Array | null = null;
  private readonly keys = new Map<string, CarnetKeys>();
  private readonly records = new Map<string, ChildRecord>();
  /** File d'attente : les écritures sont sérialisées (pas d'entrelacement). */
  private queue: Promise<unknown> = Promise.resolve();

  private readonly profiles = signal<ChildProfile[]>([]);
  private readonly selected = signal<string | null>(null);
  private readonly events = signal<BookEvent[]>([]);

  readonly authorId = signal(uuidv7());
  readonly children = computed(() => [...this.profiles()].sort((a, b) => a.birthDate.localeCompare(b.birthDate)));
  readonly currentChild = computed(
    () => this.children().find((c) => c.id === this.selected()) ?? this.children()[0] ?? null,
  );
  /** Vue calculée par project() : recalculée à chaque changement des événements. */
  readonly entriesByChild = computed(() => {
    const byChild = new Map<string, BookEvent[]>();
    for (const e of this.events()) {
      const list = byChild.get(e.childId);
      if (list) list.push(e);
      else byChild.set(e.childId, [e]);
    }
    const out = new Map<string, ReturnType<typeof project>>();
    for (const c of this.profiles()) out.set(c.id, project(byChild.get(c.id) ?? []));
    return out;
  });
  readonly entries = computed(() => {
    const child = this.currentChild();
    return child ? (this.entriesByChild().get(child.id) ?? []) : [];
  });

  constructor(private readonly vault: SecureVaultService) {
    super();
    const session: VaultSession = {
      open: (key, fresh) => this.openSession(key, fresh),
      close: () => this.closeSession(),
      wipe: () => this.wipeSession(),
    };
    vault.attachSession(session);
  }

  // --- Session ----------------------------------------------------------------

  private async openSession(vaultKey: Uint8Array, fresh: boolean): Promise<void> {
    await this.closeSession();
    const key = new Uint8Array(vaultKey); // copie propre au carnet
    const secret = await toBase64(await deriveSubkey(key, 'dbsecret', 1));
    const store = this.storeFactory();
    try {
      await store.open(secret, fresh);
      this.metaKey = await deriveSubkey(key, 'metaseal', 1);
      this.vaultKey = key;
      this.store = store;
      await this.loadAll();
    } catch (e) {
      await store.close().catch(() => undefined);
      this.clearMemory();
      wipe(key);
      throw e;
    }
  }

  private async loadAll(): Promise<void> {
    const store = this.store!;
    const profiles: ChildProfile[] = [];
    const events: BookEvent[] = [];
    for (const rec of await store.listChildren()) {
      const keys = await unwrapCarnetKeys(this.vaultKey!, rec);
      this.keys.set(rec.id, keys);
      this.records.set(rec.id, rec);
      profiles.push(await openProfile(keys.carnet, rec.id, rec.profile));
      for (const er of await store.listEvents(rec.id)) {
        if (!er.wrappedKey || !er.data) continue; // entrée détruite (crypto-shredding)
        try {
          events.push(await openEvent(sectionKey(keys, er.section), er));
        } catch (e) {
          console.warn(`Événement ${er.id} illisible, ignoré`, e);
        }
      }
    }
    let authorId = await this.readMeta('author', AD_AUTHOR);
    if (!authorId) {
      authorId = uuidv7();
      await this.writeMeta('author', AD_AUTHOR, authorId);
    }
    this.authorId.set(authorId);
    this.selected.set(await this.readMeta('selected', AD_SELECTED));
    this.profiles.set(profiles);
    this.events.set(events);
  }

  private async readMeta(key: string, ad: string): Promise<string | null> {
    const raw = await this.store!.getMeta(key);
    if (!raw) return null;
    try {
      return new TextDecoder().decode(await open(this.metaKey!, ad, await fromBase64(raw)));
    } catch {
      return null;
    }
  }
  private async writeMeta(key: string, ad: string, value: string): Promise<void> {
    await this.store!.setMeta(key, await toBase64(await seal(this.metaKey!, ad, await utf8(value))));
  }

  /** Vide la mémoire tout de suite (synchrone) : plus aucune donnée déchiffrée après verrouillage. */
  private clearMemory(): void {
    for (const k of this.keys.values()) wipeCarnetKeys(k);
    this.keys.clear();
    this.records.clear();
    wipe(this.vaultKey, this.metaKey);
    this.vaultKey = null;
    this.metaKey = null;
    this.profiles.set([]);
    this.events.set([]);
    this.selected.set(null);
  }

  private async closeSession(): Promise<void> {
    const store = this.store;
    this.store = null;
    this.clearMemory();
    await store?.close().catch(() => undefined);
  }

  private async wipeSession(): Promise<void> {
    const store = this.store ?? this.storeFactory();
    this.store = null;
    this.clearMemory();
    await store.destroy().catch(() => undefined);
    await Filesystem.rmdir({ path: MEDIA_DIR, directory: Directory.Data, recursive: true }).catch(() => undefined);
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private ready(): { store: CarnetStore; vaultKey: Uint8Array } {
    if (!this.store || !this.vaultKey) throw new Error('Carnet verrouillé');
    return { store: this.store, vaultKey: this.vaultKey };
  }

  private keysOf(childId: string): CarnetKeys {
    const k = this.keys.get(childId);
    if (!k) throw new Error('Enfant introuvable');
    return k;
  }

  // --- Profils ------------------------------------------------------------------

  selectChild(childId: string): void {
    this.selected.set(childId);
    if (this.store) void this.writeMeta('selected', AD_SELECTED, childId).catch(() => undefined);
  }

  createChild(p: Omit<ChildProfile, 'id' | 'createdAt' | 'updatedAt'>): Promise<ChildProfile> {
    return this.exclusive(async () => {
      const { store, vaultKey } = this.ready();
      const now = new Date().toISOString();
      const profile: ChildProfile = { ...p, id: uuidv7(), createdAt: now, updatedAt: now };
      const created = await createCarnetKeys(vaultKey, profile.id);
      const rec: ChildRecord = {
        id: profile.id,
        wrappedCarnetKey: created.wrappedCarnetKey,
        wrappedHealthKey: created.wrappedHealthKey,
        wrappedMemoriesKey: created.wrappedMemoriesKey,
        profile: await sealProfile(created.keys.carnet, profile),
        updatedAt: now,
      };
      await store.putChild(rec);
      this.keys.set(profile.id, created.keys);
      this.records.set(profile.id, rec);
      this.profiles.update((l) => [...l, profile]);
      this.selectChild(profile.id);
      this.localChanges.update((n) => n + 1);
      return profile;
    });
  }

  updateChild(profile: ChildProfile): Promise<void> {
    return this.exclusive(async () => {
      const { store } = this.ready();
      const rec = this.records.get(profile.id);
      if (!rec) throw new Error('Enfant introuvable');
      const updated: ChildProfile = { ...profile, updatedAt: new Date().toISOString() };
      const next: ChildRecord = { ...rec, profile: await sealProfile(this.keysOf(profile.id).carnet, updated), updatedAt: updated.updatedAt };
      await store.putChild(next);
      this.records.set(profile.id, next);
      this.profiles.update((l) => l.map((c) => (c.id === profile.id ? updated : c)));
      this.localChanges.update((n) => n + 1);
    });
  }

  // --- Événements ---------------------------------------------------------------

  /** Chiffre, stocke, puis ajoute à la mémoire (la vue est recalculée). */
  private async append<T extends EventType>(
    childId: string,
    type: T,
    section: Section,
    payload: PayloadByType[T],
    occurredAt: string,
    occurredPrecision: Precision,
  ): Promise<BookEvent<T>> {
    const { store } = this.ready();
    const ev: BookEvent<T> = {
      id: uuidv7(),
      schema: EVENT_SCHEMA,
      childId,
      type,
      occurredAt,
      occurredPrecision,
      recordedAt: new Date().toISOString(),
      authorId: this.authorId(),
      section,
      payload,
    };
    await store.putEvent(await sealEvent(sectionKey(this.keysOf(childId), section), ev as BookEvent));
    this.events.update((l) => [...l, ev as BookEvent]);
    this.localChanges.update((n) => n + 1);
    return ev;
  }

  add<T extends ContentType>(e: NewEntry<T>): Promise<Entry<T>> {
    return this.exclusive(async () => {
      const ev = await this.append(e.childId, e.type, SECTION_OF[e.type], e.payload, e.occurredAt, e.occurredPrecision ?? 'day');
      return { ...ev, corrected: false } as unknown as Entry<T>;
    });
  }

  correct<T extends ContentType>(
    entryId: string,
    payload: PayloadByType[T],
    occurredAt?: string,
    occurredPrecision?: Precision,
  ): Promise<void> {
    return this.exclusive(async () => {
      const target = this.events().find((e) => e.id === entryId);
      if (!target) throw new Error('Entrée introuvable');
      const p: CorrectionPayload = { targetId: entryId, payload, occurredAt, occurredPrecision };
      await this.append(
        target.childId,
        'correction',
        target.section,
        p,
        occurredAt ?? target.occurredAt,
        occurredPrecision ?? target.occurredPrecision,
      );
    });
  }

  /** Suppression : événement `deletion`, puis destruction des clés de l'entrée, de ses corrections et de ses médias. */
  remove(entryId: string): Promise<void> {
    return this.exclusive(async () => {
      const { store } = this.ready();
      this.ready();
      const target = this.events().find((e) => e.id === entryId);
      if (!target) throw new Error('Entrée introuvable');
      await this.append(target.childId, 'deletion', target.section, { targetId: entryId }, target.occurredAt, target.occurredPrecision);
      await this.shred(target.childId, entryId);
    });
  }

  /** Détruit une entrée, ses corrections et ses médias (clés, données, fichiers). Renvoie le nombre d'événements détruits. */
  private async shred(childId: string, entryId: string): Promise<number> {
    const { store } = this.ready();
    const { eventIds, mediaIds } = shredTargets(
      this.events().filter((e) => e.childId === childId),
      entryId,
    );
    await store.shredEvents(eventIds);
    await store.shredMedia(mediaIds);
    for (const id of mediaIds) {
      for (const v of ['thumb', 'original'] as const) await this.files.remove(mediaPath(id, v)).catch(() => undefined);
    }
    const gone = new Set(eventIds);
    this.events.update((l) => l.filter((e) => !gone.has(e.id)));
    return eventIds.length;
  }

  rawEvents(childId: string): Promise<BookEvent[]> {
    return Promise.resolve(
      this.events()
        .filter((e) => e.childId === childId)
        .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt) || a.id.localeCompare(b.id)),
    );
  }

  // --- Médias -------------------------------------------------------------------

  addMedia(childId: string, section: Section, blob: Blob): Promise<MediaRef> {
    return this.exclusive(async () => {
      const { store } = this.ready();
      const processed = await processImage(blob);
      const ref: MediaRef = {
        id: uuidv7(),
        childId,
        section,
        mime: processed ? processed.mime : blob.type || 'application/octet-stream',
        width: processed?.width,
        height: processed?.height,
        createdAt: new Date().toISOString(),
      };
      const { record, mediaKey } = await sealMedia(sectionKey(this.keysOf(childId), section), ref);
      try {
        const original = processed ? processed.original : new Uint8Array(await blob.arrayBuffer());
        await this.writeFile(ref.id, 'original', await sealMediaFile(mediaKey, ref.id, 'original', original));
        if (processed) await this.writeFile(ref.id, 'thumb', await sealMediaFile(mediaKey, ref.id, 'thumb', processed.thumb));
        await store.putMedia(record);
      } catch (e) {
        for (const v of ['thumb', 'original'] as const) await this.files.remove(mediaPath(ref.id, v)).catch(() => undefined);
        throw e;
      } finally {
        wipe(mediaKey);
      }
      this.localChanges.update((n) => n + 1);
      return ref;
    });
  }

  private writeFile(id: string, variant: 'thumb' | 'original', bytes: Uint8Array): Promise<void> {
    return this.files.write(mediaPath(id, variant), bytes);
  }

  private readFile(id: string, variant: 'thumb' | 'original'): Promise<Uint8Array> {
    return this.files.read(mediaPath(id, variant));
  }

  /** Métadonnées d'un média (hors contrat ; utile à l'export). null si détruit ou absent. */
  async mediaRef(mediaId: string): Promise<MediaRef | null> {
    const { store } = this.ready();
    const rec = await store.getMedia(mediaId);
    if (!rec || !rec.wrappedKey) return null;
    const mediaKey = await unwrapMediaKey(sectionKey(this.keysOf(rec.childId), rec.section), rec);
    try {
      return await openMediaRef(mediaKey, rec);
    } finally {
      wipe(mediaKey);
    }
  }

  async mediaBlob(mediaId: string, variant: 'thumb' | 'original'): Promise<Blob> {
    const { store } = this.ready();
    const rec = await store.getMedia(mediaId);
    if (!rec || !rec.wrappedKey) throw new Error('Média introuvable ou supprimé');
    const mediaKey = await unwrapMediaKey(sectionKey(this.keysOf(rec.childId), rec.section), rec);
    try {
      const ref = await openMediaRef(mediaKey, rec);
      let v = variant;
      let bytes: Uint8Array;
      try {
        bytes = await this.readFile(mediaId, v);
      } catch (e) {
        if (v === 'original') throw e;
        v = 'original'; // pas de miniature (fichier non image) : on lit l'original
        bytes = await this.readFile(mediaId, v);
      }
      const plain = await openMediaFile(mediaKey, mediaId, v, bytes);
      return new Blob([plain.buffer.slice(plain.byteOffset, plain.byteOffset + plain.byteLength) as ArrayBuffer], { type: ref.mime });
    } finally {
      wipe(mediaKey);
    }
  }

  async mediaUrl(mediaId: string, variant: 'thumb' | 'original'): Promise<string> {
    return URL.createObjectURL(await this.mediaBlob(mediaId, variant));
  }

  // --- Synchro (SyncBridge) -------------------------------------------------------
  // Les enregistrements échangés restent chiffrés ; on les vérifie en les ouvrant avant de les garder.

  hasChild(childId: string): boolean {
    return this.keys.has(childId);
  }

  carnetKey(childId: string): Uint8Array {
    return new Uint8Array(this.keysOf(childId).carnet);
  }

  childRecord(childId: string): ChildRecord {
    const rec = this.records.get(childId);
    if (!rec) throw new Error('Enfant introuvable');
    return { ...rec };
  }

  localEvents(childId: string): Promise<EventRecord[]> {
    return this.ready().store.listEvents(childId);
  }

  localMedia(childId: string): Promise<MediaRecord[]> {
    return this.ready().store.listMedia(childId);
  }

  async readMediaFile(mediaId: string, variant: MediaVariant): Promise<Uint8Array | null> {
    try {
      return await this.readFile(mediaId, variant);
    } catch {
      return null;
    }
  }

  importEvents(childId: string, records: EventRecord[]): Promise<ImportReport> {
    return this.exclusive(async () => {
      const { store } = this.ready();
      const keys = this.keysOf(childId);
      const report: ImportReport = { added: 0, shredded: 0, rejected: 0 };
      const known = new Set((await store.listEvents(childId)).map((r) => r.id));
      // Déchiffrement et vérification de tout le lot avant d'écrire quoi que ce soit.
      const incoming: { rec: EventRecord; ev: BookEvent }[] = [];
      for (const raw of records) {
        if (known.has(raw.id)) continue;
        const rec: EventRecord = { id: raw.id, childId, section: raw.section, data: raw.data, wrappedKey: raw.wrappedKey };
        try {
          if (rec.section !== 'health' && rec.section !== 'memories') throw new Error('Section inconnue');
          const ev = await openEvent(sectionKey(keys, rec.section), rec);
          if (ev.childId !== childId) throw new Error('Événement d’un autre carnet');
          incoming.push({ rec, ev });
          known.add(rec.id);
        } catch (e) {
          console.warn(`Événement reçu ${raw.id} illisible, ignoré`, e);
          report.rejected++;
        }
      }
      if (!incoming.length) return report;
      incoming.sort((a, b) => a.ev.recordedAt.localeCompare(b.ev.recordedAt) || a.ev.id.localeCompare(b.ev.id));

      // Cibles déjà supprimées (localement ou dans le lot) : on ne garde jamais leur contenu.
      const all = [...this.events().filter((e) => e.childId === childId), ...incoming.map((i) => i.ev)];
      const deleted = new Set(all.filter((e) => e.type === 'deletion').map((e) => (e.payload as { targetId: string }).targetId));
      const targetOf = (e: BookEvent) => (e.type === 'correction' ? (e.payload as { targetId: string }).targetId : e.id);

      const kept: BookEvent[] = [];
      for (const { rec, ev } of incoming) {
        if (ev.type !== 'deletion' && deleted.has(targetOf(ev))) {
          await store.putEvent({ ...rec, data: null, wrappedKey: null });
          report.shredded++;
          continue;
        }
        await store.putEvent(rec);
        kept.push(ev);
        report.added++;
      }
      this.events.update((l) => [...l, ...kept]);
      // Suppressions reçues : même destruction que sur l'appareil qui a supprimé.
      for (const ev of kept) {
        if (ev.type === 'deletion') report.shredded += await this.shred(childId, (ev.payload as { targetId: string }).targetId);
      }
      return report;
    });
  }

  importMedia(record: MediaRecord, files: { original: Uint8Array; thumb?: Uint8Array }): Promise<boolean> {
    return this.exclusive(async () => {
      const { store } = this.ready();
      if (await store.getMedia(record.id)) return true;
      const rec: MediaRecord = { id: record.id, childId: record.childId, section: record.section, meta: record.meta, wrappedKey: record.wrappedKey };
      let mediaKey: Uint8Array | null = null;
      try {
        mediaKey = await unwrapMediaKey(sectionKey(this.keysOf(rec.childId), rec.section), rec);
        const ref = await openMediaRef(mediaKey, rec);
        if (ref.id !== rec.id) throw new Error('Identifiant incohérent');
        // Vérifie que les fichiers appartiennent bien à ce média avant de les garder.
        await openMediaFile(mediaKey, rec.id, 'original', files.original);
        if (files.thumb) await openMediaFile(mediaKey, rec.id, 'thumb', files.thumb);
      } catch (e) {
        console.warn(`Média reçu ${record.id} illisible, ignoré`, e);
        return false;
      } finally {
        wipe(mediaKey);
      }
      await this.writeFile(rec.id, 'original', files.original);
      if (files.thumb) await this.writeFile(rec.id, 'thumb', files.thumb);
      await store.putMedia(rec);
      return true;
    });
  }

  importProfile(childId: string, sealedProfile: string): Promise<'applied' | 'local-newer' | 'same'> {
    return this.exclusive(async () => {
      const { store } = this.ready();
      const rec = this.records.get(childId);
      if (!rec) throw new Error('Enfant introuvable');
      const remote = await openProfile(this.keysOf(childId).carnet, childId, sealedProfile);
      if (remote.id !== childId) throw new Error('Profil d’un autre carnet');
      const local = this.profiles().find((p) => p.id === childId);
      if (local && local.updatedAt === remote.updatedAt) return 'same';
      if (local && local.updatedAt > remote.updatedAt) return 'local-newer';
      const next: ChildRecord = { ...rec, profile: sealedProfile, updatedAt: remote.updatedAt };
      await store.putChild(next);
      this.records.set(childId, next);
      this.profiles.update((l) => l.map((c) => (c.id === childId ? remote : c)));
      return 'applied';
    });
  }

  adoptChild(input: { childId: string; carnetKey: Uint8Array; wrappedHealthKey: string; wrappedMemoriesKey: string; sealedProfile: string }): Promise<void> {
    return this.exclusive(async () => {
      const { store, vaultKey } = this.ready();
      if (this.keys.has(input.childId)) throw new Error('Ce carnet est déjà sur cet appareil');
      const { keys, wrappedCarnetKey } = await adoptCarnetKeys(
        vaultKey,
        input.childId,
        input.carnetKey,
        input.wrappedHealthKey,
        input.wrappedMemoriesKey,
      );
      try {
        const profile = await openProfile(keys.carnet, input.childId, input.sealedProfile);
        if (profile.id !== input.childId) throw new Error('Profil d’un autre carnet');
        const rec: ChildRecord = {
          id: input.childId,
          wrappedCarnetKey,
          wrappedHealthKey: input.wrappedHealthKey,
          wrappedMemoriesKey: input.wrappedMemoriesKey,
          profile: input.sealedProfile,
          updatedAt: profile.updatedAt,
        };
        await store.putChild(rec);
        this.keys.set(rec.id, keys);
        this.records.set(rec.id, rec);
        this.profiles.update((l) => [...l, profile]);
      } catch (e) {
        wipeCarnetKeys(keys);
        throw e;
      }
    });
  }

  readSyncState(childId: string): Promise<string | null> {
    this.ready();
    return this.readMeta(`sync:${childId}`, adSync(childId));
  }

  async writeSyncState(childId: string, value: string | null): Promise<void> {
    const { store } = this.ready();
    if (value === null) await store.setMeta(`sync:${childId}`, '');
    else await this.writeMeta(`sync:${childId}`, adSync(childId), value);
  }
}
