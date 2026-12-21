// Stockage bas niveau du carnet : enregistrements chiffrés uniquement (voir keyring.ts).
// Deux implémentations : SQLite chiffré (SQLCipher) sur Android, IndexedDB sur le web (développement).
import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection, SQLiteDBConnection } from '@capacitor-community/sqlite';
import { ChildRecord, EventRecord, MediaRecord } from './keyring';
import { LATEST_SCHEMA_VERSION, migrationsToRun } from './schema';

export interface CarnetStore {
  /** Ouvre (et crée ou migre) la base. `secret` sert de secret SQLCipher sur Android. */
  open(secret: string, fresh: boolean): Promise<void>;
  close(): Promise<void>;
  /** Supprime la base et le secret (données de CET appareil uniquement). */
  destroy(): Promise<void>;

  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string): Promise<void>;

  listChildren(): Promise<ChildRecord[]>;
  putChild(rec: ChildRecord): Promise<void>;

  listEvents(childId: string): Promise<EventRecord[]>;
  putEvent(rec: EventRecord): Promise<void>;
  /** Met à NULL la clé et les données de ces événements. */
  shredEvents(ids: string[]): Promise<void>;

  getMedia(id: string): Promise<MediaRecord | null>;
  /** Médias d'un enfant, y compris ceux détruits (meta et clé à NULL). */
  listMedia(childId: string): Promise<MediaRecord[]>;
  putMedia(rec: MediaRecord): Promise<void>;
  shredMedia(ids: string[]): Promise<void>;
}

export function createStore(): CarnetStore {
  return Capacitor.isNativePlatform() ? new SqliteStore() : new IndexedDbStore();
}

const DB_NAME = 'pousse';

// --- SQLite natif (SQLCipher) -----------------------------------------------

export class SqliteStore implements CarnetStore {
  private readonly sqlite = new SQLiteConnection(CapacitorSQLite);
  private db: SQLiteDBConnection | null = null;

  async open(secret: string, fresh: boolean): Promise<void> {
    // Le plugin garde le secret dans EncryptedSharedPreferences (clé du Keystore Android).
    // Le secret est dérivé de la clé du coffre : il est identique à chaque ouverture.
    const stored = (await this.sqlite.isSecretStored()).result;
    if (stored && fresh) {
      // Reste d'une installation précédente : ses données sont illisibles sans l'ancien coffre.
      await this.wipePlugin();
    }
    if (!(await this.sqlite.isSecretStored()).result) {
      await this.sqlite.setEncryptionSecret(secret);
    } else if (!(await this.sqlite.checkEncryptionSecret(secret)).result) {
      throw new Error('Le secret de la base ne correspond pas au coffre de cet appareil');
    }

    const consistent = (await this.sqlite.checkConnectionsConsistency()).result;
    const exists = consistent && (await this.sqlite.isConnection(DB_NAME, false)).result;
    this.db = exists
      ? await this.sqlite.retrieveConnection(DB_NAME, false)
      : await this.sqlite.createConnection(DB_NAME, true, 'secret', 1, false);
    await this.db.open();
    await this.migrate();
  }

  private async migrate(): Promise<void> {
    const db = this.db!;
    let current = 0;
    const hasMeta = (await db.isTable('meta')).result;
    if (hasMeta) {
      const r = await db.query(`SELECT value FROM meta WHERE key = 'schema_version'`);
      current = r.values?.length ? Number(r.values[0]['value']) : 0;
    }
    for (const m of migrationsToRun(current)) {
      await db.executeSet(
        [
          ...m.statements.map((statement) => ({ statement, values: [] })),
          {
            statement: `INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
            values: [String(m.version)],
          },
        ],
        true,
      );
    }
    const check = await db.query(`SELECT value FROM meta WHERE key = 'schema_version'`);
    if (Number(check.values?.[0]?.['value']) !== LATEST_SCHEMA_VERSION) throw new Error('Migration de la base incomplète');
  }

  async close(): Promise<void> {
    if (!this.db) return;
    try {
      await this.sqlite.closeConnection(DB_NAME, false);
    } finally {
      this.db = null;
    }
  }

  /** Supprime le fichier de base puis le secret. Le secret doit encore exister : la suppression ouvre la base. */
  private async wipePlugin(): Promise<void> {
    try {
      if ((await this.sqlite.isSecretStored()).result) {
        const known = (await this.sqlite.checkConnectionsConsistency()).result && (await this.sqlite.isConnection(DB_NAME, false)).result;
        const c = known
          ? await this.sqlite.retrieveConnection(DB_NAME, false)
          : await this.sqlite.createConnection(DB_NAME, true, 'secret', 1, false);
        await c.delete();
      }
    } catch {
      /* base absente ou illisible : on efface quand même le secret */
    }
    try {
      await this.sqlite.closeAllConnections();
    } catch {
      /* aucune connexion */
    }
    await this.sqlite.clearEncryptionSecret().catch(() => undefined);
  }

  async destroy(): Promise<void> {
    await this.close().catch(() => undefined);
    await this.wipePlugin();
  }

  private get conn(): SQLiteDBConnection {
    if (!this.db) throw new Error('Base fermée');
    return this.db;
  }

  async getMeta(key: string): Promise<string | null> {
    const r = await this.conn.query(`SELECT value FROM meta WHERE key = ?`, [key]);
    return r.values?.length ? String(r.values[0]['value']) : null;
  }
  async setMeta(key: string, value: string): Promise<void> {
    await this.conn.run(
      `INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [key, value],
    );
  }

  async listChildren(): Promise<ChildRecord[]> {
    const r = await this.conn.query(`SELECT * FROM children`);
    return (r.values ?? []).map((v) => ({
      id: v['id'],
      wrappedCarnetKey: v['wrapped_carnet_key'],
      wrappedHealthKey: v['wrapped_health_key'],
      wrappedMemoriesKey: v['wrapped_memories_key'],
      profile: v['profile'],
      updatedAt: v['updated_at'],
    }));
  }
  async putChild(rec: ChildRecord): Promise<void> {
    await this.conn.run(
      `INSERT INTO children (id, wrapped_carnet_key, wrapped_health_key, wrapped_memories_key, profile, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET profile = excluded.profile, updated_at = excluded.updated_at`,
      [rec.id, rec.wrappedCarnetKey, rec.wrappedHealthKey, rec.wrappedMemoriesKey, rec.profile, rec.updatedAt],
    );
  }

  async listEvents(childId: string): Promise<EventRecord[]> {
    const r = await this.conn.query(`SELECT id, child_id, section, data, wrapped_key FROM events WHERE child_id = ? ORDER BY seq`, [childId]);
    return (r.values ?? []).map((v) => ({
      id: v['id'],
      childId: v['child_id'],
      section: v['section'],
      data: v['data'] ?? null,
      wrappedKey: v['wrapped_key'] ?? null,
    }));
  }
  async putEvent(rec: EventRecord): Promise<void> {
    await this.conn.run(`INSERT INTO events (id, child_id, section, data, wrapped_key) VALUES (?, ?, ?, ?, ?)`, [
      rec.id,
      rec.childId,
      rec.section,
      rec.data,
      rec.wrappedKey,
    ]);
  }
  async shredEvents(ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.conn.executeSet(
      ids.map((id) => ({ statement: `UPDATE events SET data = NULL, wrapped_key = NULL WHERE id = ?`, values: [id] })),
      true,
    );
  }

  async getMedia(id: string): Promise<MediaRecord | null> {
    const r = await this.conn.query(`SELECT * FROM media WHERE id = ?`, [id]);
    const v = r.values?.[0];
    return v ? { id: v['id'], childId: v['child_id'], section: v['section'], meta: v['meta'] ?? null, wrappedKey: v['wrapped_key'] ?? null } : null;
  }
  async listMedia(childId: string): Promise<MediaRecord[]> {
    const r = await this.conn.query(`SELECT * FROM media WHERE child_id = ?`, [childId]);
    return (r.values ?? []).map((v) => ({ id: v['id'], childId: v['child_id'], section: v['section'], meta: v['meta'] ?? null, wrappedKey: v['wrapped_key'] ?? null }));
  }
  async putMedia(rec: MediaRecord): Promise<void> {
    await this.conn.run(`INSERT INTO media (id, child_id, section, meta, wrapped_key) VALUES (?, ?, ?, ?, ?)`, [
      rec.id,
      rec.childId,
      rec.section,
      rec.meta,
      rec.wrappedKey,
    ]);
  }
  async shredMedia(ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.conn.executeSet(
      ids.map((id) => ({ statement: `UPDATE media SET meta = NULL, wrapped_key = NULL WHERE id = ?`, values: [id] })),
      true,
    );
  }
}

// --- IndexedDB (web, développement) -----------------------------------------
// Mêmes enregistrements chiffrés. Choisi plutôt que jeep-sqlite : ce dernier exige sql.js 1.11
// (la version installée, 1.17, est incompatible) et un wasm servi à part. Aucun clair n'y est écrit.

export class IndexedDbStore implements CarnetStore {
  private db: IDBDatabase | null = null;

  async open(_secret: string, fresh: boolean): Promise<void> {
    if (fresh) await this.destroy(); // nouveau coffre : l'ancienne base serait de toute façon illisible
    this.db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, LATEST_SCHEMA_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = req.result;
        // Migration 1 : création des magasins. Les suivantes se branchent sur ev.oldVersion.
        if (ev.oldVersion < 1) {
          db.createObjectStore('meta');
          db.createObjectStore('children', { keyPath: 'id' });
          const events = db.createObjectStore('events', { keyPath: 'id' });
          events.createIndex('child', 'childId');
          db.createObjectStore('media', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async close(): Promise<void> {
    this.db?.close();
    this.db = null;
  }

  async destroy(): Promise<void> {
    await this.close();
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
  }

  private tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
      if (!this.db) return reject(new Error('Base fermée'));
      const t = this.db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  async getMeta(key: string): Promise<string | null> {
    return ((await this.tx<string>('meta', 'readonly', (s) => s.get(key))) as string | undefined) ?? null;
  }
  async setMeta(key: string, value: string): Promise<void> {
    await this.tx('meta', 'readwrite', (s) => s.put(value, key));
  }
  async listChildren(): Promise<ChildRecord[]> {
    return ((await this.tx<ChildRecord[]>('children', 'readonly', (s) => s.getAll())) ?? []) as ChildRecord[];
  }
  async putChild(rec: ChildRecord): Promise<void> {
    await this.tx('children', 'readwrite', (s) => s.put(rec));
  }
  async listEvents(childId: string): Promise<EventRecord[]> {
    return ((await this.tx<EventRecord[]>('events', 'readonly', (s) => s.index('child').getAll(childId))) ?? []) as EventRecord[];
  }
  async putEvent(rec: EventRecord): Promise<void> {
    await this.tx('events', 'readwrite', (s) => s.add(rec));
  }
  async shredEvents(ids: string[]): Promise<void> {
    await this.shred('events', ids, (r) => ({ ...(r as EventRecord), data: null, wrappedKey: null }));
  }
  async getMedia(id: string): Promise<MediaRecord | null> {
    return ((await this.tx<MediaRecord>('media', 'readonly', (s) => s.get(id))) as MediaRecord | undefined) ?? null;
  }
  async listMedia(childId: string): Promise<MediaRecord[]> {
    const all = ((await this.tx<MediaRecord[]>('media', 'readonly', (s) => s.getAll())) ?? []) as MediaRecord[];
    return all.filter((m) => m.childId === childId);
  }
  async putMedia(rec: MediaRecord): Promise<void> {
    await this.tx('media', 'readwrite', (s) => s.add(rec));
  }
  async shredMedia(ids: string[]): Promise<void> {
    await this.shred('media', ids, (r) => ({ ...(r as MediaRecord), meta: null, wrappedKey: null }));
  }

  private shred(store: string, ids: string[], f: (r: unknown) => unknown): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.db) return reject(new Error('Base fermée'));
      const t = this.db.transaction(store, 'readwrite');
      const s = t.objectStore(store);
      for (const id of ids) {
        const g = s.get(id);
        g.onsuccess = () => g.result && s.put(f(g.result));
      }
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }
}
