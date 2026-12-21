// Implémentations en mémoire, sans chiffrement ni persistance : pour les tests et le
// développement des écrans dans un navigateur. Jamais utilisées dans l'app livrée.
import { computed, Injectable, signal } from '@angular/core';
import { v7 as uuidv7 } from 'uuid';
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
import { CarnetService, NewEntry, VaultService, VaultState } from './services';

@Injectable()
export class MemoryVaultService extends VaultService {
  readonly state = signal<VaultState>('new');
  readonly biometricEnabled = signal(false);
  readonly biometricAvailable = signal(false);
  private words: string[] = [];

  async create(): Promise<string[]> {
    this.words = ['exemple', 'jardin', 'pomme', 'soleil', 'tortue', 'violon'];
    this.state.set('unlocked');
    return this.words;
  }
  async unlockWithBiometric(): Promise<void> {
    this.state.set('unlocked');
  }
  async unlockWithRecoveryWords(words: string[]): Promise<void> {
    if (words.join(' ') !== this.words.join(' ')) throw new Error('Clé de secours incorrecte');
    this.state.set('unlocked');
  }
  async enableBiometric(): Promise<void> {
    this.biometricEnabled.set(true);
  }
  async disableBiometric(): Promise<void> {
    this.biometricEnabled.set(false);
  }
  lock(): void {
    this.state.set('locked');
  }
  async wipeThisDevice(): Promise<void> {
    this.state.set('new');
  }
}

@Injectable()
export class MemoryCarnetService extends CarnetService {
  private readonly events = signal<BookEvent[]>([]);
  private readonly profiles = signal<ChildProfile[]>([]);
  private readonly selected = signal<string | null>(null);
  private readonly media = new Map<string, { ref: MediaRef; blob: Blob }>();

  readonly authorId = signal(uuidv7());
  readonly children = computed(() => [...this.profiles()].sort((a, b) => a.birthDate.localeCompare(b.birthDate)));
  readonly currentChild = computed(
    () => this.children().find((c) => c.id === this.selected()) ?? this.children()[0] ?? null,
  );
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

  selectChild(childId: string): void {
    this.selected.set(childId);
  }

  async createChild(p: Omit<ChildProfile, 'id' | 'createdAt' | 'updatedAt'>): Promise<ChildProfile> {
    const now = new Date().toISOString();
    const profile: ChildProfile = { ...p, id: uuidv7(), createdAt: now, updatedAt: now };
    this.profiles.update((l) => [...l, profile]);
    this.selected.set(profile.id);
    return profile;
  }

  async updateChild(profile: ChildProfile): Promise<void> {
    const updated = { ...profile, updatedAt: new Date().toISOString() };
    this.profiles.update((l) => l.map((c) => (c.id === profile.id ? updated : c)));
  }

  private push<T extends EventType>(childId: string, type: T, section: Section, payload: PayloadByType[T], occurredAt: string, occurredPrecision: Precision): BookEvent<T> {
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
    this.events.update((l) => [...l, ev as BookEvent]);
    return ev;
  }

  async add<T extends ContentType>(e: NewEntry<T>): Promise<Entry<T>> {
    const ev = this.push(e.childId, e.type, SECTION_OF[e.type], e.payload, e.occurredAt, e.occurredPrecision ?? 'day');
    return { ...ev, corrected: false } as unknown as Entry<T>;
  }

  async correct<T extends ContentType>(entryId: string, payload: PayloadByType[T], occurredAt?: string, occurredPrecision?: Precision): Promise<void> {
    const target = this.events().find((e) => e.id === entryId);
    if (!target) throw new Error('Entrée introuvable');
    const p: CorrectionPayload = { targetId: entryId, payload, occurredAt, occurredPrecision };
    this.push(target.childId, 'correction', target.section, p, occurredAt ?? target.occurredAt, occurredPrecision ?? target.occurredPrecision);
  }

  async remove(entryId: string): Promise<void> {
    const target = this.events().find((e) => e.id === entryId);
    if (!target) throw new Error('Entrée introuvable');
    this.push(target.childId, 'deletion', target.section, { targetId: entryId }, target.occurredAt, target.occurredPrecision);
  }

  async addMedia(childId: string, section: Section, blob: Blob): Promise<MediaRef> {
    const ref: MediaRef = { id: uuidv7(), childId, section, mime: blob.type || 'image/jpeg', createdAt: new Date().toISOString() };
    this.media.set(ref.id, { ref, blob });
    return ref;
  }

  async mediaBlob(mediaId: string, _variant: 'thumb' | 'original'): Promise<Blob> {
    const m = this.media.get(mediaId);
    if (!m) throw new Error('Média introuvable');
    return m.blob;
  }

  async mediaUrl(mediaId: string, variant: 'thumb' | 'original'): Promise<string> {
    return URL.createObjectURL(await this.mediaBlob(mediaId, variant));
  }

  async rawEvents(childId: string): Promise<BookEvent[]> {
    return this.events().filter((e) => e.childId === childId);
  }
}
