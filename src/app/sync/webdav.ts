// Stockage WebDAV : le serveur auto-hébergé de la famille (dossier serveur/ du dépôt), ou tout serveur
// WebDAV qui autorise l'origine de l'app (CORS). Comme pour Google Drive, le serveur ne reçoit que des
// fichiers déjà chiffrés : il ne voit ni les données, ni les noms des enfants.
import type { RemoteFile, StorageQuota, SyncDir, SyncStorage } from './storage';

const DAV = 'DAV:';
const SUBDIRS: SyncDir[] = ['keys', 'profile', 'events', 'media'];

export interface WebDavAccount {
  /** Adresse du serveur, en https (ex. https://pousse.exemple.fr). */
  url: string;
  username: string;
  password: string;
}

export class WebDavError extends Error {
  constructor(
    readonly status: number,
    readonly operation: string,
  ) {
    super(`Serveur (${operation}) : erreur ${status}`);
  }
  /** 507 Insufficient Storage : le disque du serveur est plein. */
  get full(): boolean {
    return this.status === 507;
  }
}

/** Adresse propre et sûre : https obligatoire (http seulement pour localhost, en développement). */
export function normalizeServerUrl(raw: string): string {
  let s = raw.trim();
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new Error('Adresse du serveur invalide.');
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new Error('L’adresse du serveur doit commencer par https://.');
  if (u.username || u.password || u.search || u.hash) throw new Error('Adresse du serveur invalide.');
  return u.origin + u.pathname.replace(/\/+$/, '') + '/';
}

function basicAuth(user: string, pass: string): string {
  const bytes = new TextEncoder().encode(`${user}:${pass}`);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `Basic ${btoa(bin)}`;
}

const enc = (segment: string) => encodeURIComponent(segment);

export interface DavEntry {
  name: string;
  collection: boolean;
  size?: number;
}

/** Lit une réponse PROPFIND (Depth: 1) ; l'entrée de la collection elle-même est écartée. */
export function parseMultistatus(xml: string, requestPath: string): DavEntry[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const self = decodeURIComponent(requestPath).replace(/\/+$/, '');
  const out: DavEntry[] = [];
  for (const r of Array.from(doc.getElementsByTagNameNS(DAV, 'response'))) {
    const href = r.getElementsByTagNameNS(DAV, 'href')[0]?.textContent ?? '';
    let path: string;
    try {
      path = decodeURIComponent(new URL(href, 'https://x').pathname).replace(/\/+$/, '');
    } catch {
      continue;
    }
    if (path === self) continue;
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (!name) continue;
    const collection = r.getElementsByTagNameNS(DAV, 'collection').length > 0;
    const len = r.getElementsByTagNameNS(DAV, 'getcontentlength')[0]?.textContent;
    out.push({ name, collection, size: len ? Number(len) : undefined });
  }
  return out;
}

export class WebDavClient {
  private readonly base: URL;
  private readonly auth: string;

  constructor(account: WebDavAccount) {
    this.base = new URL(normalizeServerUrl(account.url));
    this.auth = basicAuth(account.username, account.password);
  }

  /** URL d'un chemin relatif à la racine du compte (segments déjà séparés). */
  url(segments: string[], collection = false): URL {
    return new URL(segments.map(enc).join('/') + (collection && segments.length ? '/' : ''), this.base);
  }

  async call(operation: string, url: URL, init: RequestInit = {}, ok: number[] = []): Promise<Response> {
    const res = await fetch(url, {
      ...init,
      credentials: 'omit',
      cache: 'no-store',
      headers: { Authorization: this.auth, ...(init.headers ?? {}) },
    });
    if (!res.ok && !ok.includes(res.status)) throw new WebDavError(res.status, operation);
    return res;
  }

  async propfind(segments: string[]): Promise<DavEntry[] | null> {
    const url = this.url(segments, true);
    const res = await this.call(
      'liste',
      url,
      {
        method: 'PROPFIND',
        headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
        body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/></d:prop></d:propfind>',
      },
      [404],
    );
    if (res.status === 404) return null;
    return parseMultistatus(await res.text(), url.pathname);
  }

  /** Crée une collection ; 405 = elle existe déjà. */
  async mkcol(segments: string[]): Promise<void> {
    await this.call('création de dossier', this.url(segments, true), { method: 'MKCOL' }, [405]);
  }

  /** Vérifie l'adresse et l'identifiant (bouton « Tester »). */
  async check(): Promise<void> {
    await this.propfind([]);
  }

  /** Espace disque, si le serveur l'annonce (RFC 4331). Sinon null : un disque plein reste signalé par l'erreur 507. */
  async quota(): Promise<StorageQuota | null> {
    const res = await this.call(
      'quota',
      this.url([], true),
      {
        method: 'PROPFIND',
        headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
        body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:quota-used-bytes/><d:quota-available-bytes/></d:prop></d:propfind>',
      },
      [404],
    ).catch(() => null);
    if (!res || !res.ok) return null;
    const doc = new DOMParser().parseFromString(await res.text(), 'application/xml');
    const used = doc.getElementsByTagNameNS(DAV, 'quota-used-bytes')[0]?.textContent;
    const avail = doc.getElementsByTagNameNS(DAV, 'quota-available-bytes')[0]?.textContent;
    if (!used || !/^\d+$/.test(used.trim())) return null;
    const u = Number(used);
    return { used: u, total: avail && /^\d+$/.test(avail.trim()) ? u + Number(avail) : null };
  }
}

/** Dossier d'un carnet sur le serveur, vu à travers l'interface SyncStorage. */
export class WebDavStorage implements SyncStorage {
  constructor(
    readonly client: WebDavClient,
    readonly folder: string,
  ) {}

  /** Crée le dossier du carnet et ses sous-dossiers. */
  async createAll(): Promise<void> {
    await this.client.mkcol([this.folder]);
    for (const d of SUBDIRS) await this.client.mkcol([this.folder, d]);
  }

  private path(dir: SyncDir, name?: string): string[] {
    return [this.folder, ...(dir ? [dir] : []), ...(name ? [name] : [])];
  }

  async list(dir: SyncDir): Promise<RemoteFile[]> {
    const entries = await this.client.propfind(this.path(dir));
    if (!entries) return [];
    return entries.filter((e) => !e.collection).map((e) => ({ name: e.name, ref: [dir, e.name].filter(Boolean).join('/'), size: e.size }));
  }

  async read(file: RemoteFile): Promise<Uint8Array> {
    const res = await this.client.call('lecture', this.client.url([this.folder, ...file.ref.split('/')]));
    return new Uint8Array(await res.arrayBuffer());
  }

  async write(dir: SyncDir, name: string, data: Uint8Array): Promise<void> {
    const put = () =>
      this.client.call('envoi', this.client.url(this.path(dir, name)), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: new Blob([data.slice().buffer]),
      });
    try {
      await put();
    } catch (e) {
      // 409 : le sous-dossier manque (dossier créé par une ancienne version) ; on le crée et on recommence.
      if (!(e instanceof WebDavError && e.status === 409)) throw e;
      await this.createAll();
      await put();
    }
  }

  async delete(file: RemoteFile): Promise<void> {
    await this.client.call('suppression', this.client.url([this.folder, ...file.ref.split('/')]), { method: 'DELETE' }, [404]);
  }

  quota(): Promise<StorageQuota | null> {
    return this.client.quota();
  }
}
