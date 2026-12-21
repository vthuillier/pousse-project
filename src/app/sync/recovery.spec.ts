// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { randomKey } from '../core/crypto';
import { openRecovery, passphraseProblem, sealRecovery, WrongPassphraseError } from './recovery';

describe('récupération par mot de passe', () => {
  it('aller-retour, sans rien de lisible dans le fichier', async () => {
    const key = await randomKey();
    const bytes = await sealRecovery('le kangourou dort bien', 'enfant-1', key);
    const text = new TextDecoder().decode(bytes);
    expect(text).not.toContain('kangourou');
    const back = await openRecovery('le kangourou dort bien', bytes);
    expect(back.childId).toBe('enfant-1');
    expect([...back.carnetKey]).toEqual([...key]);
  }, 30_000);

  it('mauvais mot de passe ou fichier d’un autre enfant : refusé', async () => {
    const bytes = await sealRecovery('le kangourou dort bien', 'enfant-1', await randomKey());
    await expect(openRecovery('le kangourou dort mal', bytes)).rejects.toBeInstanceOf(WrongPassphraseError);
    const stored = JSON.parse(new TextDecoder().decode(bytes));
    stored.childId = 'enfant-2';
    await expect(openRecovery('le kangourou dort bien', new TextEncoder().encode(JSON.stringify(stored)))).rejects.toBeInstanceOf(WrongPassphraseError);
  }, 30_000);

  it('paramètres Argon2id démesurés : refusés avant tout calcul', async () => {
    const bytes = await sealRecovery('le kangourou dort bien', 'e', await randomKey());
    const stored = JSON.parse(new TextDecoder().decode(bytes));
    stored.mem = 8 * 1024 ** 3;
    await expect(openRecovery('x', new TextEncoder().encode(JSON.stringify(stored)))).rejects.toThrow(/illisible/);
  }, 30_000);

  it('exige une phrase de passe assez longue', () => {
    expect(passphraseProblem('court')).toMatch(/14/);
    expect(passphraseProblem('aaaaaaaaaaaaaaaaaa')).toMatch(/répétitif/);
    expect(passphraseProblem('le kangourou dort bien')).toBeNull();
  });
});
