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
import {
  CarnetKeys,
  ChildRecord,
  createCarnetKeys,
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

@Injectable()
export class SecureCarnetService extends CarnetService {
  /** Fabrique du stockage bas niveau ; remplaçable dans les tests. */
  storeFactory: () => CarnetStore = createStore;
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
  readonly entries = computed(() => {
    const child = this.currentChild();
    return child ? project(this.events().filter((e) => e.childId === child.id)) : [];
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
      const target = this.events().find((e) => e.id === entryId);
      if (!target) throw new Error('Entrée introuvable');
      const childEvents = this.events().filter((e) => e.childId === target.childId);
      const { eventIds, mediaIds } = shredTargets(childEvents, entryId);

      const deletion = await this.append(
        target.childId,
        'deletion',
        target.section,
        { targetId: entryId },
        target.occurredAt,
        target.occurredPrecision,
      );
      await store.shredEvents(eventIds);
      await store.shredMedia(mediaIds);
      for (const id of mediaIds) {
        for (const v of ['thumb', 'original'] as const) {
          await Filesystem.deleteFile({ path: mediaPath(id, v), directory: Directory.Data }).catch(() => undefined);
        }
      }
      const gone = new Set(eventIds);
      this.events.update((l) => l.filter((e) => !gone.has(e.id) || e.id === deletion.id));
    });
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
        for (const v of ['thumb', 'original'] as const) {
          await Filesystem.deleteFile({ path: mediaPath(ref.id, v), directory: Directory.Data }).catch(() => undefined);
        }
        throw e;
      } finally {
        wipe(mediaKey);
      }
      return ref;
    });
  }

  private async writeFile(id: string, variant: 'thumb' | 'original', bytes: Uint8Array): Promise<void> {
    await Filesystem.writeFile({
      path: mediaPath(id, variant),
      directory: Directory.Data,
      data: await toBase64(bytes),
      recursive: true,
    });
  }

  private async readFile(id: string, variant: 'thumb' | 'original'): Promise<Uint8Array> {
    const r = await Filesystem.readFile({ path: mediaPath(id, variant), directory: Directory.Data });
    return r.data instanceof Blob ? new Uint8Array(await r.data.arrayBuffer()) : fromBase64(r.data);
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
}
