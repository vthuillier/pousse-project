import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminClient, AdminError } from './admin';

function fake(status: number, body: unknown) {
  const spy = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', spy);
  return spy;
}
afterEach(() => vi.unstubAllGlobals());

describe('AdminClient', () => {
  it('appelle /__admin__/ du serveur, sans identifiants pour l’état', async () => {
    const spy = fake(200, { version: 1, initialise: false });
    expect(await new AdminClient('https://pousse.exemple.fr').state()).toEqual({ version: 1, initialise: false });
    const [url, init] = spy.mock.calls[0];
    expect(url).toBe('https://pousse.exemple.fr/__admin__/etat');
    expect(init.headers.Authorization).toBeUndefined();
    expect(init.credentials).toBe('omit');
  });

  it('envoie le code et le nom en JSON', async () => {
    const spy = fake(200, { nom: 'martin', motDePasse: 'x' });
    await new AdminClient('https://s.fr').bootstrap('AAAA-BBBB-CCCC-DDDD', 'martin');
    expect(JSON.parse(spy.mock.calls[0][1].body)).toEqual({ code: 'AAAA-BBBB-CCCC-DDDD', nom: 'martin' });
  });

  it('ajoute l’authentification Basic pour les actions d’administration', async () => {
    const spy = fake(200, []);
    await new AdminClient('https://s.fr', { username: 'thuillier', password: 'é€' }).families();
    expect(spy.mock.calls[0][1].headers.Authorization).toBe(`Basic ${btoa(String.fromCharCode(...new TextEncoder().encode('thuillier:é€')))}`);
  });

  it('remonte le message du serveur', async () => {
    fake(403, { erreur: 'Code d’installation incorrect.' });
    await expect(new AdminClient('https://s.fr').bootstrap('x', 'y')).rejects.toMatchObject({ status: 403, message: 'Code d’installation incorrect.' });
  });

  it('refuse une adresse non https', () => {
    expect(() => new AdminClient('http://exemple.fr')).toThrow();
  });
});
