// Couche de stockage interchangeable : lister, lire, écrire, supprimer des fichiers dans le dossier
// d'un carnet. Une implémentation par stockage (Google Drive aujourd'hui ; dossier local, WebDAV ensuite).
// Le stockage ne reçoit que des fichiers déjà chiffrés.

/** Sous-dossiers d'un carnet ; '' = racine (manifest.enc). */
export type SyncDir = '' | 'keys' | 'profile' | 'events' | 'media';

export interface RemoteFile {
  name: string;
  /** Référence propre au stockage (identifiant Drive, chemin…). */
  ref: string;
  size?: number;
}

export interface StorageQuota {
  used: number;
  /** null si le stockage n'annonce pas de limite. */
  total: number | null;
}

export interface SyncStorage {
  list(dir: SyncDir): Promise<RemoteFile[]>;
  read(file: RemoteFile): Promise<Uint8Array>;
  /** Écrit un nouveau fichier. Les fichiers d'événements ne sont jamais réécrits (ajout seul). */
  write(dir: SyncDir, name: string, data: Uint8Array): Promise<void>;
  delete(file: RemoteFile): Promise<void>;
  quota(): Promise<StorageQuota | null>;
}

/** Stockage en mémoire : tests et développement. */
export class MemoryStorage implements SyncStorage {
  readonly files = new Map<string, Uint8Array>();
  quotaValue: StorageQuota | null = { used: 0, total: 15 * 1024 ** 3 };

  async list(dir: SyncDir): Promise<RemoteFile[]> {
    const prefix = dir ? `${dir}/` : '';
    return [...this.files.entries()]
      .filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
      .map(([path, data]) => ({ name: path.slice(prefix.length), ref: path, size: data.length }));
  }
  async read(file: RemoteFile): Promise<Uint8Array> {
    const data = this.files.get(file.ref);
    if (!data) throw new Error(`Fichier absent : ${file.ref}`);
    return new Uint8Array(data);
  }
  async write(dir: SyncDir, name: string, data: Uint8Array): Promise<void> {
    this.files.set(dir ? `${dir}/${name}` : name, new Uint8Array(data));
  }
  async delete(file: RemoteFile): Promise<void> {
    this.files.delete(file.ref);
  }
  async quota(): Promise<StorageQuota | null> {
    return this.quotaValue;
  }
}
