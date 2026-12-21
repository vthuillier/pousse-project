// @vitest-environment node
// Service de carnet de bout en bout, avec un stockage en mémoire (le SQLite natif ne se teste pas en Node).
import { describe, expect, it } from 'vitest';
import { randomKey } from './crypto';
import { ChildRecord, EventRecord, MediaRecord } from './keyring';
import { SecureCarnetService } from './secure-carnet.service';
import { CarnetStore } from './store';
import { SecureVaultService, VaultSession } from './vault.service';

class MemStore implements CarnetStore {
  meta = new Map<string, string>();
  children = new Map<string, ChildRecord>();
  events: EventRecord[] = [];
  media = new Map<string, MediaRecord>();
  async open() {}
  async close() {}
  async destroy() {
    this.meta.clear();
    this.children.clear();
    this.events = [];
    this.media.clear();
  }
  async getMeta(k: string) { return this.meta.get(k) ?? null; }
  async setMeta(k: string, v: string) { this.meta.set(k, v); }
  async listChildren() { return [...this.children.values()]; }
  async putChild(r: ChildRecord) { this.children.set(r.id, r); }
  async listEvents(childId: string) { return this.events.filter((e) => e.childId === childId).map((e) => ({ ...e })); }
  async putEvent(r: EventRecord) { this.events.push({ ...r }); }
  async shredEvents(ids: string[]) {
    for (const e of this.events) if (ids.includes(e.id)) { e.data = null; e.wrappedKey = null; }
  }
  async getMedia(id: string) { return this.media.get(id) ?? null; }
  async listMedia(childId: string) { return [...this.media.values()].filter((m) => m.childId === childId).map((m) => ({ ...m })); }
  async putMedia(r: MediaRecord) { this.media.set(r.id, r); }
  async shredMedia(ids: string[]) {
    for (const id of ids) { const m = this.media.get(id); if (m) { m.meta = null; m.wrappedKey = null; } }
  }
}

function setup() {
  const store = new MemStore();
  let session!: VaultSession;
  const vault = { attachSession: (s: VaultSession) => (session = s) } as unknown as SecureVaultService;
  const carnet = new SecureCarnetService(vault);
  carnet.storeFactory = () => store;
  return { store, carnet, open: (k: Uint8Array, fresh = false) => session.open(k, fresh), close: () => session.close() };
}

const profile = {
  firstName: 'Léa',
  birthDate: '2026-01-01',
  sex: 'female' as const,
  gestationalWeeks: 40,
  emergencyContacts: [],
};

describe('SecureCarnetService', () => {
  it('crée un enfant, ajoute, corrige et supprime ; rien n’est en clair dans le stockage', async () => {
    const t = setup();
    const key = await randomKey();
    await t.open(key, true);
    const child = await t.carnet.createChild(profile);
    const e = await t.carnet.add({ childId: child.id, type: 'measure', occurredAt: '2026-02-01', payload: { weightKg: 4.123 } });
    expect(t.carnet.entries()).toHaveLength(1);

    await t.carnet.correct(e.id, { weightKg: 4.2 });
    expect(t.carnet.entries()[0]).toMatchObject({ corrected: true, payload: { weightKg: 4.2 } });

    const dump = JSON.stringify([...t.store.children.values(), ...t.store.events, [...t.store.meta.values()]]);
    for (const clair of ['Léa', '4.123', 'measure', '2026-02-01']) expect(dump).not.toContain(clair);
    expect(t.store.events.every((r) => r.wrappedKey && r.data)).toBe(true);

    await t.carnet.remove(e.id);
    expect(t.carnet.entries()).toEqual([]);
    // Clés détruites : l'original et sa correction ; reste l'événement de suppression.
    const dead = t.store.events.filter((r) => !r.wrappedKey);
    expect(dead).toHaveLength(2);
    expect(t.store.events).toHaveLength(3);
    expect((await t.carnet.rawEvents(child.id)).map((x) => x.type)).toEqual(['deletion']);
  });

  it('persiste : après verrouillage et réouverture avec la même clé, tout revient ; une autre clé échoue', async () => {
    const t = setup();
    const key = await randomKey();
    await t.open(new Uint8Array(key), true);
    const child = await t.carnet.createChild(profile);
    await t.carnet.add({ childId: child.id, type: 'memory', occurredAt: '2026-03-01', payload: { title: 'Premier sourire' } });
    const author = t.carnet.authorId();

    await t.close();
    expect(t.carnet.children()).toEqual([]); // plus rien en mémoire une fois verrouillé
    expect(t.carnet.entries()).toEqual([]);
    await expect(t.carnet.add({ childId: child.id, type: 'memory', occurredAt: '2026-03-02', payload: { title: 'x' } })).rejects.toThrow(/verrouillé/);

    await expect(t.open(await randomKey())).rejects.toThrow();
    await t.open(new Uint8Array(key));
    expect(t.carnet.children().map((c) => c.firstName)).toEqual(['Léa']);
    expect(t.carnet.entries().map((x) => x.payload)).toEqual([{ title: 'Premier sourire' }]);
    expect(t.carnet.authorId()).toBe(author);
  });

  it('ignore les entrées détruites au rechargement et garde la suppression', async () => {
    const t = setup();
    const key = await randomKey();
    await t.open(new Uint8Array(key), true);
    const child = await t.carnet.createChild(profile);
    const a = await t.carnet.add({ childId: child.id, type: 'allergy', occurredAt: '2026-04-01', payload: { substance: 'noix' } });
    await t.carnet.add({ childId: child.id, type: 'allergy', occurredAt: '2026-04-02', payload: { substance: 'lait' } });
    await t.carnet.remove(a.id);
    await t.close();
    await t.open(new Uint8Array(key));
    expect(t.carnet.entries().map((x) => (x.payload as { substance: string }).substance)).toEqual(['lait']);
  });

  it('met à jour le profil chiffré et plusieurs enfants sont triés par naissance', async () => {
    const t = setup();
    await t.open(await randomKey(), true);
    const a = await t.carnet.createChild({ ...profile, firstName: 'Aîné', birthDate: '2024-05-05' });
    const b = await t.carnet.createChild(profile);
    expect(t.carnet.children().map((c) => c.id)).toEqual([a.id, b.id]);
    expect(t.carnet.currentChild()?.id).toBe(b.id);
    t.carnet.selectChild(a.id);
    await t.carnet.updateChild({ ...a, bloodGroup: 'sentinelle-sang' });
    expect(t.carnet.currentChild()?.bloodGroup).toBe('sentinelle-sang');
    expect(JSON.stringify([...t.store.children.values()])).not.toContain('sentinelle-sang');
  });
});
