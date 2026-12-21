// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { argon2id, deriveSubkey, open, randomKey, randomSalt, seal, sealJson, openJson, utf8 } from './crypto';

describe('enveloppe XChaCha20-Poly1305', () => {
  it('chiffre puis déchiffre', async () => {
    const key = await randomKey();
    const env = await seal(key, 'obj-1', await utf8('Bonjour Pousse'));
    expect(env[0]).toBe(1);
    expect(new TextDecoder().decode(await open(key, 'obj-1', env))).toBe('Bonjour Pousse');
  });

  it('utilise un nonce différent à chaque chiffrement', async () => {
    const key = await randomKey();
    const a = await seal(key, 'x', await utf8('même texte'));
    const b = await seal(key, 'x', await utf8('même texte'));
    expect(a.subarray(1, 25)).not.toEqual(b.subarray(1, 25));
    expect(a).not.toEqual(b);
  });

  it('refuse une mauvaise clé, un autre identifiant et une enveloppe altérée', async () => {
    const key = await randomKey();
    const env = await seal(key, 'obj-1', await utf8('secret'));
    await expect(open(await randomKey(), 'obj-1', env)).rejects.toThrow();
    await expect(open(key, 'obj-2', env)).rejects.toThrow();
    const tampered = new Uint8Array(env);
    tampered[tampered.length - 1] ^= 1;
    await expect(open(key, 'obj-1', tampered)).rejects.toThrow();
    await expect(open(key, 'obj-1', env.subarray(0, 10))).rejects.toThrow();
  });

  it('refuse une version d’enveloppe inconnue', async () => {
    const key = await randomKey();
    const env = new Uint8Array(await seal(key, 'a', await utf8('x')));
    env[0] = 9;
    await expect(open(key, 'a', env)).rejects.toThrow(/version/i);
  });

  it('chiffre du JSON', async () => {
    const key = await randomKey();
    const env = await sealJson(key, 'j', { a: 1, b: ['é'] });
    expect(await openJson(key, 'j', env)).toEqual({ a: 1, b: ['é'] });
  });
});

describe('dérivations', () => {
  it('Argon2id est déterministe pour un même sel et diffère selon le sel', async () => {
    const salt = await randomSalt();
    const pw = await utf8('mot de passe');
    const fast = { opslimit: 2, memlimit: 8 * 1024 * 1024 };
    const a = await argon2id(pw, salt, fast);
    expect(a).toHaveLength(32);
    expect(await argon2id(pw, salt, fast)).toEqual(a);
    expect(await argon2id(pw, await randomSalt(), fast)).not.toEqual(a);
  });

  it('sous-clés : déterministes, distinctes selon contexte et identifiant', async () => {
    const master = await randomKey();
    const a = await deriveSubkey(master, 'dbsecret', 1);
    expect(await deriveSubkey(master, 'dbsecret', 1)).toEqual(a);
    expect(await deriveSubkey(master, 'metaseal', 1)).not.toEqual(a);
    expect(await deriveSubkey(master, 'dbsecret', 2)).not.toEqual(a);
    await expect(deriveSubkey(master, 'trop long pour un contexte', 1)).rejects.toThrow();
  });
});
