// Appareils simulés pour les tests de synchro : un carnet sécurisé complet sur une base en mémoire.
import { randomKey } from '../core/crypto';
import type { ChildRecord, EventRecord, MediaRecord } from '../core/keyring';
import { SecureCarnetService } from '../core/secure-carnet.service';
import type { CarnetStore } from '../core/store';
import type { SecureVaultService, VaultSession } from '../core/vault.service';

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

export async function device() {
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

