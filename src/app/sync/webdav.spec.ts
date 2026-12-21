// @vitest-environment jsdom
// Stockage WebDAV contre un faux serveur en mémoire (fetch simulé), et invitation vers un serveur.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeInvitation, encodeInvitation } from './sync-format';
import { normalizeServerUrl, parseMultistatus, WebDavClient, WebDavError, WebDavStorage } from './webdav';

/** Faux serveur WebDAV : collections et fichiers sous /, authentification Basic. */
function fakeServer(auth: string) {
  const dirs = new Set<string>(['/']);
  const files = new Map<string, Uint8Array>();
  const calls: string[] = [];
  const handler = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    const path = decodeURIComponent(url.pathname);
    const method = init.method ?? 'GET';
    calls.push(`${method} ${path}`);
    const headers = new Headers(init.headers);
    if (headers.get('Authorization') !== auth) return new Response('', { status: 401 });
    const parent = (p: string) => p.replace(/\/+$/, '').replace(/[^/]*$/, '') || '/';
    const dirKey = (p: string) => (p.endsWith('/') ? p : p + '/');
    switch (method) {
      case 'MKCOL': {
        if (dirs.has(dirKey(path))) return new Response('', { status: 405 });
        if (!dirs.has(parent(path))) return new Response('', { status: 409 });
        dirs.add(dirKey(path));
        return new Response(null, { status: 201 });
      }
      case 'PUT': {
        if (!dirs.has(parent(path))) return new Response('', { status: 409 });
        files.set(path, new Uint8Array(await (init.body as Blob).arrayBuffer()));
        return new Response(null, { status: 201 });
      }
      case 'GET': {
        const f = files.get(path);
        return f ? new Response(f.slice().buffer) : new Response('', { status: 404 });
      }
      case 'DELETE':
        return files.delete(path) ? new Response(null, { status: 204 }) : new Response('', { status: 404 });
      case 'PROPFIND': {
        const d = dirKey(path);
        if (!dirs.has(d)) return new Response('', { status: 404 });
        if (headers.get('Depth') === '0') return new Response('<d:multistatus xmlns:d="DAV:"/>', { status: 207 });
        const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');
        const rows = [`<d:response><d:href>${enc(d)}</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>`];
        for (const sub of dirs) if (sub !== d && parent(sub) === d) rows.push(`<d:response><d:href>${enc(sub)}</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>`);
        for (const [p, data] of files) if (parent(p) === d) rows.push(`<d:response><d:href>${enc(p)}</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontentlength>${data.length}</d:getcontentlength></d:prop></d:propstat></d:response>`);
        return new Response(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${rows.join('')}</d:multistatus>`, { status: 207 });
      }
    }
    return new Response('', { status: 405 });
  };
  return { dirs, files, calls, handler };
}

const account = { url: 'https://pousse.exemple.fr', username: 'famille', password: 'mot dé passe' };
const goodAuth = 'Basic ' + btoa(String.fromCharCode(...new TextEncoder().encode('famille:mot dé passe')));

describe('WebDAV', () => {
  let server: ReturnType<typeof fakeServer>;
  beforeEach(() => {
    server = fakeServer(goodAuth);
    vi.stubGlobal('fetch', vi.fn(server.handler));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('crée le dossier du carnet, écrit, liste, lit et efface', async () => {
    const storage = new WebDavStorage(new WebDavClient(account), 'Pousse-Carnet-1234abcd');
    await storage.createAll();
    expect([...server.dirs]).toContain('/Pousse-Carnet-1234abcd/events/');
    await storage.write('events', 'evt 1.enc', new Uint8Array([1, 2, 3]));
    await storage.write('', 'manifest.enc', new Uint8Array([9]));
    const events = await storage.list('events');
    expect(events).toEqual([{ name: 'evt 1.enc', ref: 'events/evt 1.enc', size: 3 }]);
    expect((await storage.list('')).map((f) => f.name)).toEqual(['manifest.enc']);
    expect([...(await storage.read(events[0]))]).toEqual([1, 2, 3]);
    await storage.delete(events[0]);
    await storage.delete(events[0]); // déjà effacé par l'autre parent : pas d'erreur
    expect(await storage.list('events')).toEqual([]);
    expect(await storage.quota()).toBeNull();
  });

  it('dossier absent : liste vide ; sous-dossier manquant : recréé à l’écriture', async () => {
    const storage = new WebDavStorage(new WebDavClient(account), 'Pousse-Carnet-absent');
    expect(await storage.list('events')).toEqual([]);
    await storage.write('media', 'm.enc', new Uint8Array([7]));
    expect(server.files.has('/Pousse-Carnet-absent/media/m.enc')).toBe(true);
  });

  it('mauvais mot de passe : erreur 401 visible', async () => {
    const client = new WebDavClient({ ...account, password: 'faux' });
    await expect(client.check()).rejects.toMatchObject({ status: 401 });
    expect(new WebDavError(507, 'envoi').full).toBe(true);
  });

  it('adresse : https obligatoire, nettoyée', () => {
    expect(normalizeServerUrl('pousse.exemple.fr')).toBe('https://pousse.exemple.fr/');
    expect(normalizeServerUrl(' https://pousse.exemple.fr/dav// ')).toBe('https://pousse.exemple.fr/dav/');
    expect(() => normalizeServerUrl('http://pousse.exemple.fr')).toThrow(/https/);
    expect(normalizeServerUrl('http://localhost:6065')).toBe('http://localhost:6065/');
    expect(() => normalizeServerUrl('https://a:b@pousse.exemple.fr')).toThrow();
  });

  it('PROPFIND : écarte la collection elle-même, décode les noms', () => {
    const xml = `<d:multistatus xmlns:d="DAV:">
      <d:response><d:href>/dav/C/events/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>
      <d:response><d:href>https://h/dav/C/events/a%20b.enc</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontentlength>12</d:getcontentlength></d:prop></d:propstat></d:response>
    </d:multistatus>`;
    expect(parseMultistatus(xml, '/dav/C/events/')).toEqual([{ name: 'a b.enc', collection: false, size: 12 }]);
  });
});

describe('invitation vers un serveur', () => {
  it('aller-retour avec l’adresse et l’identifiant (accents compris)', async () => {
    const key = new Uint8Array(32).fill(5);
    const code = await encodeInvitation({ provider: 'webdav', childId: 'c1', folder: 'Pousse-Carnet-1', carnetKey: key, server: account });
    const back = await decodeInvitation(code);
    expect(back.provider).toBe('webdav');
    expect(back.server).toEqual(account);
    expect([...back.carnetKey]).toEqual([...key]);
  });
  it('refuse une invitation serveur sans identifiant', async () => {
    const body = btoa(JSON.stringify({ p: 'webdav', c: 'c1', f: 'F', k: btoa(String.fromCharCode(...new Uint8Array(32))) }));
    await expect(decodeInvitation('pousse-invite:1:' + body)).rejects.toThrow(/incomplète/);
  });
});
