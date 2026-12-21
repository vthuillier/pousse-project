// Client du service d'administration du serveur Pousse (serveur/admin/admin.mjs) : création du premier compte
// administrateur, inscription par invitation, gestion des familles. Il ne parle qu'au serveur de la famille.
import { normalizeServerUrl, type WebDavAccount } from './webdav';

export interface ServerState { version: number; initialise: boolean }
export interface ServerFamily { nom: string; admin: boolean; octets: number }
export interface ServerInvitation { id: string; expire: number }
export interface NewAccount { nom: string; motDePasse: string }

export class AdminError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'AdminError';
  }
}

const enc = (s: string) => encodeURIComponent(s);

export class AdminClient {
  private readonly base: string;

  constructor(serverUrl: string, private readonly account?: Pick<WebDavAccount, 'username' | 'password'>) {
    this.base = new URL('__admin__/', normalizeServerUrl(serverUrl)).href;
  }

  state(): Promise<ServerState> { return this.call('GET', 'etat'); }
  bootstrap(code: string, nom: string): Promise<NewAccount> { return this.call('POST', 'amorcer', { code, nom }); }
  register(invitation: string, nom: string): Promise<NewAccount> { return this.call('POST', 'inscription', { invitation, nom }); }
  me(): Promise<{ nom: string; admin: boolean }> { return this.call('GET', 'moi'); }
  families(): Promise<ServerFamily[]> { return this.call('GET', 'familles'); }
  invitations(): Promise<ServerInvitation[]> { return this.call('GET', 'invitations'); }
  createInvitation(): Promise<{ code: string; expire: number }> { return this.call('POST', 'invitations'); }
  revokeInvitation(id: string): Promise<void> { return this.call('DELETE', `invitations/${enc(id)}`); }
  removeFamily(nom: string): Promise<void> { return this.call('DELETE', `familles/${enc(nom)}`); }
  resetPassword(nom: string): Promise<NewAccount> { return this.call('POST', `familles/${enc(nom)}/mot-de-passe`); }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.account) {
      const bytes = new TextEncoder().encode(`${this.account.username}:${this.account.password}`);
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      headers['Authorization'] = `Basic ${btoa(bin)}`;
    }
    const res = await fetch(this.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'omit', cache: 'no-store' });
    let json: { erreur?: string } | null = null;
    try { json = await res.json(); } catch { /* corps vide ou non JSON : serveur sans service d'administration */ }
    if (!res.ok) throw new AdminError(res.status, json?.erreur ?? `Erreur ${res.status}`);
    return json as T;
  }
}

/** Adresse du serveur quand l'app tourne dans un navigateur servi par ce même serveur (/app/…). */
export function sameOriginServer(): string | null {
  if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return null;
  const m = location.pathname.match(/^(.*\/)app\//);
  return m ? location.origin + m[1] : null;
}
