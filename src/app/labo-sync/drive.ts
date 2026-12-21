// Client minimal Google Drive REST v3, appelé avec un jeton OAuth (scope drive.file).
// Avec drive.file, l'app ne voit que les fichiers qu'elle a créés ou que l'utilisateur
// lui a désignés (sélecteur Google). Le prototype sert justement à vérifier ce que cela
// implique pour un dossier créé par l'autre parent.
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  createdTime?: string;
}

export class DriveError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
    readonly operation: string,
  ) {
    super(`Drive ${operation} : HTTP ${status} ${body.slice(0, 300)}`);
  }
}

export class DriveClient {
  constructor(private readonly token: () => string) {}

  private async call(operation: string, url: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${this.token()}`, ...(init.headers ?? {}) },
    });
    if (!res.ok) throw new DriveError(res.status, await res.text(), operation);
    return res;
  }

  private q(s: string): string {
    return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }

  /** Cherche un dossier visible par l'app (créé par elle ou désigné via le sélecteur). */
  async findFolder(name: string, parentId?: string): Promise<DriveFile | undefined> {
    let q = `name = '${this.q(name)}' and mimeType = '${FOLDER_MIME}' and trashed = false`;
    if (parentId) q += ` and '${this.q(parentId)}' in parents`;
    const files = await this.search(q);
    return files[0];
  }

  async createFolder(name: string, parentId?: string): Promise<DriveFile> {
    const res = await this.call('création de dossier', `${API}/files?fields=id,name,mimeType`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: parentId ? [parentId] : undefined }),
    });
    return res.json();
  }

  async ensureFolder(name: string, parentId?: string): Promise<DriveFile> {
    return (await this.findFolder(name, parentId)) ?? this.createFolder(name, parentId);
  }

  async search(q: string): Promise<DriveFile[]> {
    const params = new URLSearchParams({
      q,
      fields: 'files(id,name,mimeType,size,createdTime)',
      pageSize: '1000',
      spaces: 'drive',
      // Le dossier partagé par l'autre parent peut se trouver dans un Drive partagé.
      includeItemsFromAllDrives: 'true',
      supportsAllDrives: 'true',
    });
    const res = await this.call('recherche', `${API}/files?${params}`);
    return (await res.json()).files ?? [];
  }

  async list(folderId: string): Promise<DriveFile[]> {
    return this.search(`'${this.q(folderId)}' in parents and trashed = false`);
  }

  async get(fileId: string): Promise<DriveFile> {
    const params = new URLSearchParams({ fields: 'id,name,mimeType,size,createdTime', supportsAllDrives: 'true' });
    const res = await this.call('métadonnées', `${API}/files/${encodeURIComponent(fileId)}?${params}`);
    return res.json();
  }

  async readText(fileId: string): Promise<string> {
    const res = await this.call(
      'lecture',
      `${API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    );
    return res.text();
  }

  /** Écrit un nouveau fichier (jamais de modification : modèle en ajout seul). */
  async writeText(parentId: string, name: string, content: string, mimeType = 'application/json'): Promise<DriveFile> {
    const boundary = 'pousse' + crypto.randomUUID().replaceAll('-', '');
    const meta = JSON.stringify({ name, parents: [parentId], mimeType });
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
      `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n${content}\r\n--${boundary}--`;
    const res = await this.call(
      'écriture',
      `${UPLOAD}/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,size,createdTime`,
      { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body },
    );
    return res.json();
  }

  async delete(fileId: string): Promise<void> {
    await this.call('suppression', `${API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
      method: 'DELETE',
    });
  }

  /** Partage un dossier en écriture avec le compte Google de l'autre parent. */
  async shareWith(fileId: string, email: string): Promise<void> {
    await this.call('partage', `${API}/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'writer', type: 'user', emailAddress: email }),
    });
  }

  /** Espace utilisé et quota, pour l'alerte « stockage presque plein ». */
  async quota(): Promise<{ limit?: string; usage: string }> {
    const res = await this.call('quota', `${API}/about?fields=storageQuota(limit,usage)`);
    return (await res.json()).storageQuota;
  }
}
