// @vitest-environment node
// Synchro de bout en bout entre deux appareils simulés (deux carnets, deux coffres) et un stockage en mémoire.
import { describe, expect, it } from 'vitest';
import { randomKey } from '../core/crypto';
import type { ChildRecord, EventRecord, MediaRecord } from '../core/keyring';
import { SecureCarnetService } from '../core/secure-carnet.service';
import type { CarnetStore } from '../core/store';
import type { SecureVaultService, VaultSession } from '../core/vault.service';
import { MemoryStorage } from './storage';
import { joinCarnet, publishCarnet, syncCarnet, SyncCursor } from './sync-engine';
import { decodeInvitation, encodeInvitation } from './sync-format';

class MemStore implements CarnetStore {
  meta = new Map<string, string>();
  children = new Map<string, ChildRecord>();
  events: EventRecord[] = [];
  media = new Map<string, MediaRecord>();
  async open() {}
  async close() {}
  async destroy() {}
  async getMeta(k: string) { return this.meta.get(k) ?? null; }
  async setMeta(k: string, v: string) { this.meta.set(k, v); }
  async listChildren() { return [...this.children.values()]; }
  async putChild(r: ChildRecord) { this.children.set(r.id, { ...r }); }
  async listEvents(childId: string) { return this.events.filter((e) => e.childId === childId).map((e) => ({ ...e })); }
  async putEvent(r: EventRecord) {
    if (this.events.some((e) => e.id === r.id)) throw new Error('doublon');
    this.events.push({ ...r });
  }
  async shredEvents(ids: string[]) {
    for (const e of this.events) if (ids.includes(e.id)) { e.data = null; e.wrappedKey = null; }
  }
  async getMedia(id: string) { return this.media.get(id) ?? null; }
  async listMedia(childId: string) { return [...this.media.values()].filter((m) => m.childId === childId).map((m) => ({ ...m })); }
  async putMedia(r: MediaRecord) { this.media.set(r.id, { ...r }); }
  async shredMedia(ids: string[]) {
    for (const id of ids) { const m = this.media.get(id); if (m) { m.meta = null; m.wrappedKey = null; } }
  }
}

async function device() {
  const store = new MemStore();
  const files = new Map<string, Uint8Array>();
  let session!: VaultSession;
  const vault = { attachSession: (s: VaultSession) => (session = s) } as unknown as SecureVaultService;
  const carnet = new SecureCarnetService(vault);
  carnet.storeFactory = () => store;
  carnet.files = {
    write: async (p, b) => void files.set(p, new Uint8Array(b)),
    read: async (p) => {
      const b = files.get(p);
      if (!b) throw new Error('absent');
      return b;
    },
    remove: async (p) => void files.delete(p),
  };
  await session.open(await randomKey(), true);
  return { carnet, store, files };
}

const profile = { firstName: 'Léa', birthDate: '2026-01-01', sex: 'female' as const, gestationalWeeks: 40, emergencyContacts: [] };

async function twoDevices() {
  const a = await device();
  const b = await device();
  const storage = new MemoryStorage();
  const child = await a.carnet.createChild(profile);
  await a.carnet.add({ childId: child.id, type: 'measure', occurredAt: '2026-03-01', payload: { heightCm: 55.5, weightKg: 4.8 } });
  await publishCarnet(storage, a.carnet, child.id);
  const invite = await decodeInvitation(await encodeInvitation({ provider: 'gdrive', childId: child.id, folder: 'dossier', carnetKey: a.carnet.carnetKey(child.id) }));
  const joined = await joinCarnet(storage, b.carnet, invite.childId, invite.carnetKey);
  return { a, b, storage, childId: child.id, cursorB: joined.cursor };
}

describe('synchro', () => {
  it('le second appareil reconstruit le carnet à partir du dossier', async () => {
    const { b, childId } = await twoDevices();
    expect(b.carnet.children().map((c) => c.firstName)).toEqual(['Léa']);
    b.carnet.selectChild(childId);
    expect(b.carnet.entries()).toHaveLength(1);
    expect((b.carnet.entries()[0].payload as { heightCm: number }).heightCm).toBe(55.5);
  });

  it('le stockage ne voit aucune donnée en clair', async () => {
    const { storage } = await twoDevices();
    const all = [...storage.files.values()].map((b) => new TextDecoder().decode(b)).join('\n');
    expect(all).not.toContain('Léa');
    expect(all).not.toContain('55.5');
    expect(all).not.toContain('heightCm');
    expect([...storage.files.keys()].some((k) => k.startsWith('events/'))).toBe(true);
  });

  it('échange dans les deux sens, y compris les médias', async () => {
    const { a, b, storage, childId, cursorB } = await twoDevices();
    const photo = await b.carnet.addMedia(childId, 'memories', new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'application/pdf' }));
    await b.carnet.add({ childId, type: 'photo', occurredAt: '2026-04-01', payload: { mediaIds: [photo.id], caption: 'Au parc' } });
    await syncCarnet(storage, b.carnet, childId, cursorB);
    const r = await syncCarnet(storage, a.carnet, childId, {});
    expect(r.received).toBeGreaterThanOrEqual(2);
    a.carnet.selectChild(childId);
    expect(a.carnet.entries().map((e) => e.type).sort()).toEqual(['measure', 'photo']);
    const blob = await a.carnet.mediaBlob(photo.id, 'original');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it('une suppression détruit l’entrée sur les deux appareils et dans le stockage', async () => {
    const { a, b, storage, childId, cursorB } = await twoDevices();
    a.carnet.selectChild(childId);
    const target = a.carnet.entries()[0];
    await a.carnet.remove(target.id);
    const ra = await syncCarnet(storage, a.carnet, childId, {});
    expect(ra.deletedRemote).toBe(1);
    expect(storage.files.has(`events/${target.id}.json`)).toBe(false);

    await syncCarnet(storage, b.carnet, childId, cursorB);
    b.carnet.selectChild(childId);
    expect(b.carnet.entries()).toHaveLength(0);
    const stored = b.store.events.find((e) => e.id === target.id)!;
    expect(stored.data).toBeNull();
    expect(stored.wrappedKey).toBeNull();
  });

  it('n’importe pas une entrée dont la suppression est déjà connue', async () => {
    const { a, b, storage, childId, cursorB } = await twoDevices();
    a.carnet.selectChild(childId);
    const target = a.carnet.entries()[0];
    // Le fichier de la cible est resté sur le stockage (effacement interrompu), la suppression est arrivée.
    const kept = storage.files.get(`events/${target.id}.json`)!;
    await a.carnet.remove(target.id);
    await syncCarnet(storage, a.carnet, childId, {});
    storage.files.set(`events/${target.id}.json`, kept);
    await syncCarnet(storage, b.carnet, childId, cursorB);
    expect(b.store.events.find((e) => e.id === target.id)!.data).toBeNull();
  });

  it('refuse une invitation dont la clé ne correspond pas', async () => {
    const a = await device();
    const b = await device();
    const storage = new MemoryStorage();
    const child = await a.carnet.createChild(profile);
    await publishCarnet(storage, a.carnet, child.id);
    await expect(joinCarnet(storage, b.carnet, child.id, await randomKey())).rejects.toThrow();
    expect(b.carnet.children()).toHaveLength(0);
  });

  it('ignore un événement altéré dans le stockage', async () => {
    const { a, b, storage, childId, cursorB } = await twoDevices();
    const added = await a.carnet.add({ childId, type: 'measure', occurredAt: '2026-05-01', payload: { weightKg: 5.2 } });
    await syncCarnet(storage, a.carnet, childId, {});
    const path = `events/${added.id}.json`;
    const f = JSON.parse(new TextDecoder().decode(storage.files.get(path)!));
    f.data = f.data.slice(0, -8) + 'AAAAAAAA';
    storage.files.set(path, new TextEncoder().encode(JSON.stringify(f)));
    const r = await syncCarnet(storage, b.carnet, childId, cursorB);
    expect(r.rejected).toBe(1);
    b.carnet.selectChild(childId);
    expect(b.carnet.entries()).toHaveLength(1);
  });

  it('le profil le plus récent l’emporte, même modifié des deux côtés', async () => {
    const { a, b, storage, childId, cursorB } = await twoDevices();
    let cursorA: SyncCursor = {};
    cursorA = (await syncCarnet(storage, a.carnet, childId, cursorA)).cursor;
    const pa = a.carnet.children()[0];
    await a.carnet.updateChild({ ...pa, bloodGroup: 'A+' });
    await new Promise((r) => setTimeout(r, 5));
    const pb = b.carnet.children()[0];
    await b.carnet.updateChild({ ...pb, firstName: 'Léa-Rose' });
    // B envoie d'abord, puis A (plus ancien) envoie à son tour.
    let cb = (await syncCarnet(storage, b.carnet, childId, cursorB)).cursor;
    cursorA = (await syncCarnet(storage, a.carnet, childId, cursorA)).cursor;
    cb = (await syncCarnet(storage, b.carnet, childId, cb)).cursor;
    cursorA = (await syncCarnet(storage, a.carnet, childId, cursorA)).cursor;
    expect(a.carnet.children()[0].firstName).toBe('Léa-Rose');
    expect(b.carnet.children()[0].firstName).toBe('Léa-Rose');
    expect([...storage.files.keys()].filter((k) => k.startsWith('profile/'))).toHaveLength(1);
  });
});
