import { describe, expect, it } from 'vitest';
import { LATEST_SCHEMA_VERSION, Migration, MIGRATIONS, migrationsToRun } from './schema';
import { fitWithin } from './media';
import { shouldAutoLock } from './vault.service';

describe('migrations SQL', () => {
  it('une base vide reçoit toutes les migrations dans l’ordre', () => {
    expect(migrationsToRun(0).map((m) => m.version)).toEqual(MIGRATIONS.map((m) => m.version));
  });
  it('une base à jour n’en reçoit aucune', () => {
    expect(migrationsToRun(LATEST_SCHEMA_VERSION)).toEqual([]);
  });
  it('ne rejoue que les migrations manquantes', () => {
    const all: Migration[] = [
      { version: 1, statements: ['a'] },
      { version: 2, statements: ['b'] },
      { version: 3, statements: ['c'] },
    ];
    expect(migrationsToRun(1, all).map((m) => m.version)).toEqual([2, 3]);
  });
  it('refuse une base plus récente que l’app', () => {
    expect(() => migrationsToRun(LATEST_SCHEMA_VERSION + 1)).toThrow(/plus récente/);
  });
  it('les versions sont consécutives à partir de 1', () => {
    MIGRATIONS.forEach((m, i) => expect(m.version).toBe(i + 1));
  });
  it('le schéma ne prévoit aucune colonne de contenu en clair', () => {
    const sql = MIGRATIONS.flatMap((m) => m.statements).join('\n').toLowerCase();
    for (const clair of ['first_name', 'weight', 'birth', 'payload', 'title']) expect(sql).not.toContain(clair);
  });
});

describe('images', () => {
  it('réduit le côté long sans déformer ni agrandir', () => {
    expect(fitWithin(4000, 3000, 2048)).toEqual({ width: 2048, height: 1536 });
    expect(fitWithin(3000, 4000, 512)).toEqual({ width: 384, height: 512 });
    expect(fitWithin(300, 200, 512)).toEqual({ width: 300, height: 200 });
  });
});

describe('verrouillage automatique', () => {
  it('verrouille après 5 minutes en arrière-plan, pas avant', () => {
    expect(shouldAutoLock(0, 4 * 60_000)).toBe(false);
    expect(shouldAutoLock(0, 5 * 60_000)).toBe(true);
    expect(shouldAutoLock(null, 99 * 60_000)).toBe(false);
  });
});
