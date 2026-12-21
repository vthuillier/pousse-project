// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { decryptEvent, encryptEvent, generateBookKey, keyFromString, keyToString } from './v0-crypto';

describe('crypto', () => {
  it('chiffre puis déchiffre un événement', async () => {
    const key = await generateBookKey();
    const event = { id: 'e1', type: 'measure', payload: { note: 'test' } };
    const env = await encryptEvent(key, 'e1', event);
    expect(env.ct).not.toContain('measure');
    expect(await decryptEvent(key, env)).toEqual(event);
  });

  it('refuse une mauvaise clé', async () => {
    const env = await encryptEvent(await generateBookKey(), 'e1', { a: 1 });
    await expect(decryptEvent(await generateBookKey(), env)).rejects.toThrow();
  });

  it('refuse un identifiant altéré (donnée associée)', async () => {
    const key = await generateBookKey();
    const env = await encryptEvent(key, 'e1', { a: 1 });
    await expect(decryptEvent(key, { ...env, id: 'e2' })).rejects.toThrow();
  });

  it('sérialise la clé pour le QR code', async () => {
    const key = await generateBookKey();
    expect(await keyFromString(await keyToString(key))).toEqual(key);
  });
});
