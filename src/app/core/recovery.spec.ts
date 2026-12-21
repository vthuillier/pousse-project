// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { randomKey } from './crypto';
import {
  generateRecoveryWords,
  normalizeWord,
  unwrapWithRecovery,
  wordsToIndices,
  wrapWithRecovery,
} from './recovery';
import { WORDLIST_FR } from './wordlist-fr';

const FAST = { opslimit: 2, memlimit: 8 * 1024 * 1024 };

describe('liste de mots', () => {
  it('compte 2048 mots uniques, même après normalisation', () => {
    expect(WORDLIST_FR).toHaveLength(2048);
    expect(new Set(WORDLIST_FR).size).toBe(2048);
    expect(new Set(WORDLIST_FR.map(normalizeWord)).size).toBe(2048);
  });
});

describe('clé de secours', () => {
  it('génère 6 mots de la liste', async () => {
    const words = await generateRecoveryWords();
    expect(words).toHaveLength(6);
    words.forEach((w) => expect(WORDLIST_FR).toContain(w));
  });

  it('aller-retour : les mots redonnent la clé du coffre', async () => {
    const vaultKey = await randomKey();
    const words = await generateRecoveryWords();
    const env = await wrapWithRecovery(vaultKey, words, FAST);
    expect(await unwrapWithRecovery(env, words)).toEqual(vaultKey);
    expect(JSON.stringify(env)).not.toContain(words[0]);
  });

  it('tolère casse, accents et espaces', async () => {
    const vaultKey = await randomKey();
    const words = ['zénith', 'abandon', 'zoologie', 'zeste', 'abaisser', 'zénith'];
    const env = await wrapWithRecovery(vaultKey, words, FAST);
    expect(await unwrapWithRecovery(env, ['  ZENITH ', 'Abandon', 'zoologie', 'ZESTE', 'abaisser', 'zenith'])).toEqual(vaultKey);
    expect(await unwrapWithRecovery(env, ['zenith abandon  zoologie zeste abaisser zénith'])).toEqual(vaultKey);
  });

  it('refuse un mauvais mot, un mot inconnu et un mauvais nombre de mots', async () => {
    const vaultKey = await randomKey();
    const words = ['abaisser', 'abandon', 'zoologie', 'zeste', 'zénith', 'abdiquer'];
    const env = await wrapWithRecovery(vaultKey, words, FAST);
    await expect(unwrapWithRecovery(env, ['abaisser', 'abandon', 'zoologie', 'zeste', 'zénith', 'abandon'])).rejects.toThrow(
      'Clé de secours incorrecte',
    );
    await expect(unwrapWithRecovery(env, ['abaisser', 'abandon', 'zoologie', 'zeste', 'zénith', 'xyzzy'])).rejects.toThrow(/inconnu/);
    await expect(unwrapWithRecovery(env, ['abaisser', 'abandon'])).rejects.toThrow(/6 mots/);
    expect(() => wordsToIndices(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toThrow();
  });
});
