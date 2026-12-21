// @vitest-environment node
// Synchro de bout en bout contre un VRAI serveur Pousse (dossier serveur/). Ignoré sans serveur :
//   POUSSE_E2E_URL=https://localhost POUSSE_E2E_USER=martin POUSSE_E2E_PASSWORD=… NODE_TLS_REJECT_UNAUTHORIZED=0 npx vitest run webdav.e2e
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { joinCarnet, publishCarnet, syncCarnet } from './sync-engine';
import { folderName } from './sync-format';
import { device } from './testing.spec-helper';
import { WebDavClient, WebDavStorage } from './webdav';

// libsodium exige l'environnement node ; on y ajoute seulement le lecteur XML du navigateur.
globalThis.DOMParser ??= new JSDOM().window.DOMParser;

const url = process.env['POUSSE_E2E_URL'];
const account = { url: url ?? '', username: process.env['POUSSE_E2E_USER'] ?? '', password: process.env['POUSSE_E2E_PASSWORD'] ?? '' };

describe.skipIf(!url)('serveur Pousse réel', () => {
  it('deux téléphones partagent un carnet par le serveur, qui ne voit que du chiffré', async () => {
    const a = await device();
    const b = await device();
    const child = await a.carnet.createChild({ firstName: 'Zoé', birthDate: '2026-02-01', sex: 'female', gestationalWeeks: 40, emergencyContacts: [] });
    await a.carnet.add({ childId: child.id, type: 'measure', occurredAt: '2026-03-01', payload: { heightCm: 55.5, weightKg: 4.8 } });
    const folder = folderName(child.id);
    const storageA = new WebDavStorage(new WebDavClient(account), folder);
    await storageA.createAll();
    await publishCarnet(storageA, a.carnet, child.id);

    const storageB = new WebDavStorage(new WebDavClient(account), folder);
    const joined = await joinCarnet(storageB, b.carnet, child.id, a.carnet.carnetKey(child.id));
    b.carnet.selectChild(child.id);
    expect(b.carnet.children().map((c) => c.firstName)).toEqual(['Zoé']);
    expect(b.carnet.entries()).toHaveLength(1);

    await b.carnet.add({ childId: child.id, type: 'measure', occurredAt: '2026-04-01', payload: { weightKg: 5.6 } });
    await syncCarnet(storageB, b.carnet, child.id, joined.cursor);
    await syncCarnet(storageA, a.carnet, child.id, {});
    a.carnet.selectChild(child.id);
    expect(a.carnet.entries()).toHaveLength(2);

    // Le serveur ne voit ni le prénom ni les mesures.
    for (const dir of ['', 'profile', 'events'] as const) {
      for (const f of await storageA.list(dir)) {
        const text = new TextDecoder('latin1').decode(await storageA.read(f));
        expect(text).not.toContain('Zoé');
        expect(text).not.toContain('55.5');
      }
    }
    // Nettoyage du dossier de test.
    for (const dir of ['', 'keys', 'profile', 'events', 'media'] as const) for (const f of await storageA.list(dir)) await storageA.delete(f);
  }, 60_000);
});
