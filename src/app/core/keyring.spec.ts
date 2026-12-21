// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { randomKey } from './crypto';
import { createCarnetKeys, openEvent, openProfile, sealEvent, sealMedia, sealMediaFile, openMediaFile, sealProfile, shredTargets, unwrapCarnetKeys, unwrapMediaKey, sectionKey } from './keyring';
import { BookEvent, ChildProfile, EVENT_SCHEMA } from './model';

const ev = (over: Partial<BookEvent> & Pick<BookEvent, 'id' | 'type' | 'payload'>): BookEvent => ({
  schema: EVENT_SCHEMA,
  childId: 'c1',
  occurredAt: '2026-12-09',
  occurredPrecision: 'day',
  recordedAt: '2026-12-09T10:00:00Z',
  authorId: 'a1',
  section: 'health',
  ...over,
});

describe('hiérarchie de clés', () => {
  it('retrouve les clés du carnet à partir de la clé du coffre seulement', async () => {
    const vault = await randomKey();
    const created = await createCarnetKeys(vault, 'c1');
    const rec = {
      id: 'c1',
      wrappedCarnetKey: created.wrappedCarnetKey,
      wrappedHealthKey: created.wrappedHealthKey,
      wrappedMemoriesKey: created.wrappedMemoriesKey,
      profile: '',
      updatedAt: '',
    };
    const keys = await unwrapCarnetKeys(vault, rec);
    expect(keys.sections.health).toEqual(created.keys.sections.health);
    await expect(unwrapCarnetKeys(await randomKey(), rec)).rejects.toThrow();
    // Une enveloppe de carnet ne se déchiffre pas sous l'identifiant d'un autre enfant.
    await expect(unwrapCarnetKeys(vault, { ...rec, id: 'c2' })).rejects.toThrow();
  });

  it('chiffre le profil avec la clé du carnet', async () => {
    const { keys } = await createCarnetKeys(await randomKey(), 'c1');
    const profile = { id: 'c1', firstName: 'Léa' } as ChildProfile;
    const enc = await sealProfile(keys.carnet, profile);
    expect(enc).not.toContain('Léa');
    expect(await openProfile(keys.carnet, 'c1', enc)).toEqual(profile);
  });

  it('un événement chiffré ne contient aucun clair et se relit avec la clé de section', async () => {
    const { keys } = await createCarnetKeys(await randomKey(), 'c1');
    const e = ev({ id: 'e1', type: 'measure', payload: { weightKg: 3.456 } });
    const rec = await sealEvent(sectionKey(keys, 'health'), e);
    expect(JSON.stringify(rec)).not.toContain('measure');
    expect(await openEvent(sectionKey(keys, 'health'), rec)).toEqual(e);
    // La clé de la section « souvenirs » ne lit pas la santé (la famille élargie n'aura que celle-ci).
    await expect(openEvent(sectionKey(keys, 'memories'), rec)).rejects.toThrow();
  });
});

describe('crypto-shredding', () => {
  it('l’entrée est illisible après destruction de sa clé, même avec toutes les autres clés', async () => {
    const { keys } = await createCarnetKeys(await randomKey(), 'c1');
    const rec = await sealEvent(sectionKey(keys, 'health'), ev({ id: 'e1', type: 'allergy', payload: { substance: 'arachide' } }));
    expect(await openEvent(sectionKey(keys, 'health'), rec)).toBeTruthy();
    const shredded = { ...rec, wrappedKey: null, data: null };
    await expect(openEvent(sectionKey(keys, 'health'), shredded)).rejects.toThrow('Entrée détruite');
    // Sans la clé d'entrée, les octets chiffrés seuls ne suffisent pas : une autre clé ne les ouvre pas.
    await expect(openEvent(sectionKey(keys, 'health'), { ...rec, wrappedKey: rec.wrappedKey!.replace(/.$/, 'A') })).rejects.toThrow();
  });

  it('désigne l’entrée, ses corrections et ses médias, pas le reste', () => {
    const events = [
      ev({ id: 'e1', type: 'photo', section: 'memories', payload: { mediaIds: ['m1'] } }),
      ev({ id: 'e2', type: 'correction', payload: { targetId: 'e1', payload: { mediaIds: ['m2'], caption: 'x' } } }),
      ev({ id: 'e3', type: 'memory', payload: { title: 'autre', mediaIds: ['m3'] } }),
      ev({ id: 'e4', type: 'correction', payload: { targetId: 'e3', payload: { title: 'autre bis' } } }),
    ];
    const t = shredTargets(events, 'e1');
    expect(t.eventIds.sort()).toEqual(['e1', 'e2']);
    expect(t.mediaIds.sort()).toEqual(['m1', 'm2']);
  });
});

describe('médias', () => {
  it('chiffre le fichier avec une clé propre, liée à son identifiant et à sa variante', async () => {
    const { keys } = await createCarnetKeys(await randomKey(), 'c1');
    const { record, mediaKey } = await sealMedia(sectionKey(keys, 'memories'), {
      id: 'm1',
      childId: 'c1',
      section: 'memories',
      mime: 'image/jpeg',
      createdAt: 'now',
    });
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const env = await sealMediaFile(mediaKey, 'm1', 'thumb', bytes);
    expect(await openMediaFile(mediaKey, 'm1', 'thumb', env)).toEqual(bytes);
    await expect(openMediaFile(mediaKey, 'm1', 'original', env)).rejects.toThrow();
    await expect(openMediaFile(mediaKey, 'm2', 'thumb', env)).rejects.toThrow();
    expect(await unwrapMediaKey(sectionKey(keys, 'memories'), record)).toEqual(mediaKey);
    await expect(unwrapMediaKey(sectionKey(keys, 'memories'), { ...record, wrappedKey: null })).rejects.toThrow('Média détruit');
  });
});
