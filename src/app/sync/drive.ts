// Stockage Google Drive (REST v3), avec un jeton OAuth limité au scope drive.file :
// l'app ne voit que les fichiers qu'elle a créés ou que l'utilisateur lui a désignés (sélecteur Google).
import type { RemoteFile, StorageQuota, SyncDir, SyncStorage } from './storage';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const FIELDS = 'id,name,mimeType,size';

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
}

export class DriveError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
    readonly operation: string,
  ) {
    super(`Google Drive (${operation}) : erreur ${status}`);
  }
  /** Quota du compte Google dépassé. */
  get full(): boolean {
    return this.status === 403 && /storageQuotaExceeded|quotaExceeded/.test(this.body);
  }
}

export class DriveClient {
  constructor(private readonly token: () => Promise<string>) {}

  private async call(operation: string, url: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${await this.token()}`, ...(init.headers ?? {}) },
    });
    if (!res.ok) throw new DriveError(res.status, await res.text(), operation);
    return res;
  }

  private q(s: string): string {
    return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }

  /** Recherche paginée (un carnet peut compter des milliers de fichiers). */
  async search(q: string): Promise<DriveFile[]> {
    const out: DriveFile[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        q,
        fields: `nextPageToken,files(${FIELDS})`,
        pageSize: '1000',
        spaces: 'drive',
        includeItemsFromAllDrives: 'true',
        supportsAllDrives: 'true',
      });
      if (pageToken) params.set('pageToken', pageToken);
      const body = await (await this.call('liste', `${API}/files?${params}`)).json();
      out.push(...(body.files ?? []));
      pageToken = body.nextPageToken;
    } while (pageToken);
    return out;
  }

  children(folderId: string, onlyFolders = false): Promise<DriveFile[]> {
    let q = `'${this.q(folderId)}' in parents and trashed = false`;
    if (onlyFolders) q += ` and mimeType = '${FOLDER_MIME}'`;
    return this.search(q);
  }

  async createFolder(name: string, parentId?: string): Promise<DriveFile> {
    const res = await this.call('création de dossier', `${API}/files?fields=${FIELDS}&supportsAllDrives=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: parentId ? [parentId] : undefined }),
    });
    return res.json();
  }

  async read(fileId: string): Promise<Uint8Array> {
    const res = await this.call('lecture', `${API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async upload(parentId: string, name: string, data: Uint8Array): Promise<DriveFile> {
    const boundary = 'pousse' + crypto.randomUUID().replaceAll('-', '');
    const meta = JSON.stringify({ name, parents: [parentId] });
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`,
      `--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
      data.slice().buffer,
      `\r\n--${boundary}--`,
    ]);
    const res = await this.call('envoi', `${UPLOAD}/files?uploadType=multipart&supportsAllDrives=true&fields=${FIELDS}`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
    return res.json();
  }

  async delete(fileId: string): Promise<void> {
    try {
      await this.call('suppression', `${API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, { method: 'DELETE' });
    } catch (e) {
      if (!(e instanceof DriveError && e.status === 404)) throw e; // déjà effacé (par l'autre parent)
    }
  }

  /** Partage un dossier en écriture avec le compte Google de l'autre parent. */
  async shareWith(fileId: string, email: string): Promise<void> {
    await this.call('partage', `${API}/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'writer', type: 'user', emailAddress: email }),
    });
  }

  async quota(): Promise<StorageQuota> {
    const body = await (await this.call('quota', `${API}/about?fields=storageQuota(limit,usage)`)).json();
    const q = body.storageQuota ?? {};
    return { used: Number(q.usage ?? 0), total: q.limit ? Number(q.limit) : null };
  }

  async account(): Promise<string | null> {
    const body = await (await this.call('compte', `${API}/about?fields=user(emailAddress)`)).json();
    return body.user?.emailAddress ?? null;
  }
}

const SUBDIRS: SyncDir[] = ['keys', 'profile', 'events', 'media'];

/** Sous-dossier attendu mais invisible pour ce compte (voir docs/prototype-v0.md : limites de drive.file). */
export class MissingFolderError extends Error {
  constructor(readonly dir: SyncDir) {
    super(`Le sous-dossier « ${dir} » du carnet est introuvable sur ce compte Google.`);
  }
}

/**
 * Dossier d'un carnet sur Drive, vu à travers l'interface SyncStorage.
 * Seul l'appareil qui a créé le dossier crée les sous-dossiers (`owner`) : un appareil qui a rejoint le
 * carnet ne doit jamais en créer un second du même nom, sinon les deux parents n'écriraient plus au même endroit.
 */
export class DriveStorage implements SyncStorage {
  private readonly dirs = new Map<SyncDir, string>();

  constructor(
    readonly client: DriveClient,
    readonly rootId: string,
    private readonly owner: boolean,
  ) {
    this.dirs.set('', rootId);
  }

  /** Crée tous les sous-dossiers d'un coup (à la création du carnet sur Drive). */
  async createAll(): Promise<void> {
    for (const d of SUBDIRS) await this.dir(d, true);
  }

  /** Identifiant du sous-dossier ; créé à la demande pour l'écriture. */
  private async dir(name: SyncDir, create: boolean): Promise<string | null> {
    const known = this.dirs.get(name);
    if (known) return known;
    const found = (await this.client.children(this.rootId, true)).filter((f) => f.name === name).sort((a, b) => a.id.localeCompare(b.id))[0];
    if (found) {
      this.dirs.set(name, found.id);
      return found.id;
    }
    if (!create) return null;
    if (!this.owner) throw new MissingFolderError(name);
    const made = await this.client.createFolder(name, this.rootId);
    this.dirs.set(name, made.id);
    return made.id;
  }

  async list(dir: SyncDir): Promise<RemoteFile[]> {
    const id = await this.dir(dir, false);
    if (!id) return [];
    return (await this.client.children(id))
      .filter((f) => f.mimeType !== FOLDER_MIME)
      .map((f) => ({ name: f.name, ref: f.id, size: f.size ? Number(f.size) : undefined }));
  }

  read(file: RemoteFile): Promise<Uint8Array> {
    return this.client.read(file.ref);
  }

  async write(dir: SyncDir, name: string, data: Uint8Array): Promise<void> {
    const id = await this.dir(dir, true);
    await this.client.upload(id!, name, data);
  }

  delete(file: RemoteFile): Promise<void> {
    return this.client.delete(file.ref);
  }

  quota(): Promise<StorageQuota | null> {
    return this.client.quota();
  }
}
