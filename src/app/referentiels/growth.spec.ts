// @vitest-environment node
// Pas de @types/node dans le projet : modules Node typés à la main (tests exécutés sous Node par Vitest).
// @ts-ignore
import { readFileSync, readdirSync } from 'node:fs';
// @ts-ignore
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ageInDays, bmi, correctedAgeDays, curve, daysToMonths, lmsAt, monthsToDays, percentileFromZ, valueAtZ, zScore,
} from './growth';
import { GrowthTable } from './types';

declare const process: { cwd(): string };
const dossier: string = join(process.cwd(), 'referentiels');
const charge = (nom: string): GrowthTable => JSON.parse(readFileSync(join(dossier, nom + '.json'), 'utf8'));
const toutes = (readdirSync(dossier) as string[]).filter((f) => f.startsWith('croissance-oms-') && f.endsWith('.json'));

describe('tables OMS (fichiers générés)', () => {
  it('sont au nombre de 14 et valides', () => {
    expect(toutes.length).toBe(14);
    for (const f of toutes) {
      const t = charge(f.replace('.json', ''));
      expect(t.meta.status).toBe('transcrit-non-relu');
      expect(t.meta.notes).toContain('sha256');
      expect(t.rows.length).toBeGreaterThan(50);
      t.rows.forEach((r, i) => {
        if (i) expect(r.age).toBe(t.rows[i - 1].age + 1);
        expect(r.M).toBeGreaterThan(0);
        expect(r.S).toBeGreaterThan(0);
      });
    }
  });

  it('z(M) = 0 à chaque ligne de chaque table', () => {
    for (const f of toutes) {
      const t = charge(f.replace('.json', ''));
      for (const r of t.rows) expect(Math.abs(zScore(t, r.age, r.M)!)).toBeLessThan(1e-9);
    }
  });
});

describe('zScore / valueAtZ', () => {
  const poidsFille = charge('croissance-oms-poids-fille-0-5');
  const tailleGarcon = charge('croissance-oms-taille-garcon-0-5');

  it('retrouve les colonnes SD des tables OMS (poids filles, jour 0)', () => {
    // Valeurs lues dans wfa-girls-zscore-expanded-tables.xlsx : SD2neg 2,395 ; SD2 4,230 ; SD3 4,793.
    expect(valueAtZ(poidsFille, 0, -2)!).toBeCloseTo(2.395, 2);
    expect(valueAtZ(poidsFille, 0, 2)!).toBeCloseTo(4.23, 2);
    expect(valueAtZ(poidsFille, 0, 3)!).toBeCloseTo(4.793, 2);
  });

  it('applique l\'ajustement OMS au-delà de ±3 SD pour le poids (SD4 = 5,356 et SD4neg = 1,671 dans la table)', () => {
    expect(valueAtZ(poidsFille, 0, 4)!).toBeCloseTo(5.356, 2);
    expect(valueAtZ(poidsFille, 0, -4)!).toBeCloseTo(1.671, 2);
  });

  it('aller-retour z → valeur → z, y compris au-delà de ±3', () => {
    for (const age of [0, 1, 100, 365.5, 1000, 1856]) for (const z of [-5, -3.5, -3, -1.2, 0, 0.7, 3, 3.1, 5]) {
      const v = valueAtZ(poidsFille, age, z)!;
      expect(zScore(poidsFille, age, v)!).toBeCloseTo(z, 9);
    }
    for (const z of [-5, -2, 0, 2, 5]) expect(zScore(tailleGarcon, 500, valueAtZ(tailleGarcon, 500, z)!)!).toBeCloseTo(z, 9);
  });

  it('pas d\'ajustement pour la taille : z brut LMS (L = 1 → z = (y/M − 1)/S)', () => {
    const p = lmsAt(tailleGarcon, 0)!;
    expect(p.L).toBe(1);
    const y = p.M * (1 + p.S * 5);
    expect(zScore(tailleGarcon, 0, y)!).toBeCloseTo(5, 9);
  });

  it('interpole linéairement entre deux lignes', () => {
    const a = lmsAt(poidsFille, 100)!, b = lmsAt(poidsFille, 101)!, mid = lmsAt(poidsFille, 100.25)!;
    expect(mid.M).toBeCloseTo(a.M + 0.25 * (b.M - a.M), 12);
    expect(mid.S).toBeCloseTo(a.S + 0.25 * (b.S - a.S), 12);
  });

  it('renvoie null hors table ou pour une valeur invalide', () => {
    expect(zScore(poidsFille, -1, 3)).toBeNull();
    expect(zScore(poidsFille, 1857, 3)).toBeNull();
    expect(zScore(poidsFille, 10, 0)).toBeNull();
    expect(valueAtZ(poidsFille, 2000, 0)).toBeNull();
  });

  it('gère L = 0 (formule logarithmique)', () => {
    const t: GrowthTable = {
      ...poidsFille, rows: [{ age: 0, L: 0, M: 10, S: 0.1 }, { age: 1, L: 0, M: 10, S: 0.1 }], indicator: 'height',
    };
    expect(zScore(t, 0, 10 * Math.exp(0.2))!).toBeCloseTo(2, 12);
    expect(valueAtZ(t, 0, 2)!).toBeCloseTo(10 * Math.exp(0.2), 12);
  });

  it('table 5-19 ans (mois) : z de M et conversion d\'âge', () => {
    const t = charge('croissance-oms-taille-fille-5-19');
    expect(t.ageUnit).toBe('month');
    expect(zScore(t, 61, 109.6016)!).toBeCloseTo(0, 9); // M à 61 mois, lu dans hfa-girls-z-who-2007-exp.xlsx
    expect(zScore(t, 120.5, lmsAt(t, 120.5)!.M)!).toBeCloseTo(0, 9);
  });
});

describe('percentileFromZ', () => {
  it('valeurs de la loi normale', () => {
    expect(percentileFromZ(0)).toBeCloseTo(50, 9);
    expect(percentileFromZ(1)).toBeCloseTo(84.13447460685429, 8);
    expect(percentileFromZ(-1)).toBeCloseTo(15.865525393145707, 8);
    expect(percentileFromZ(1.96)).toBeCloseTo(97.50021048517795, 7);
    expect(percentileFromZ(-2)).toBeCloseTo(2.275013194817921, 8);
    expect(percentileFromZ(3)).toBeCloseTo(99.86501019683699, 7);
    expect(percentileFromZ(-12)).toBe(0);
  });
});

describe('curve', () => {
  const t = charge('croissance-oms-poids-garcon-0-5');
  it('trace les points demandés dans la table', () => {
    const pts = curve(t, 0, 0, 365, 30);
    expect(pts.length).toBe(14); // 0, 30, …, 360 puis la borne 365
    expect(pts[0].age).toBe(0);
    expect(pts.at(-1)!.age).toBe(365);
    for (let i = 1; i < pts.length; i++) expect(pts[i].value).toBeGreaterThan(pts[i - 1].value);
    expect(pts[0].value).toBeCloseTo(lmsAt(t, 0)!.M, 12);
  });
  it('omet les points hors table', () => {
    expect(curve(t, 0, 1800, 2000, 50).map((p) => p.age)).toEqual([1800, 1850]);
  });
});

describe('âges', () => {
  it('ageInDays', () => {
    expect(ageInDays('2026-01-01', '2026-01-01')).toBe(0);
    expect(ageInDays('2026-03-28', '2026-03-30')).toBe(2);
    expect(ageInDays('2024-02-28', '2024-03-01')).toBe(2); // année bissextile
    expect(ageInDays('2025-10-25', '2025-10-27T10:00:00Z')).toBe(2); // pas d'effet du changement d'heure
    expect(ageInDays('2026-01-10', '2026-01-09')).toBe(-1);
  });
  it('conversions jours / mois OMS', () => {
    expect(daysToMonths(30.4375)).toBe(1);
    expect(monthsToDays(24)).toBeCloseTo(730.5, 9);
  });
  it('âge corrigé : prématuré < 37 SA, seulement jusqu\'à 24 mois', () => {
    // 32 SA : 8 semaines = 56 jours de correction.
    expect(correctedAgeDays('2026-01-01', 32, '2026-05-01')).toBe(120 - 56);
    expect(correctedAgeDays('2026-01-01', 36, '2026-05-01')).toBe(120 - 28);
    expect(correctedAgeDays('2026-01-01', 37, '2026-05-01')).toBe(120);
    expect(correctedAgeDays('2026-01-01', 40, '2026-05-01')).toBe(120);
    expect(correctedAgeDays('2026-01-01', null, '2026-05-01')).toBe(120);
    // Au-delà de 24 mois d'âge réel : âge réel.
    expect(correctedAgeDays('2020-01-01', 30, '2022-06-01')).toBe(ageInDays('2020-01-01', '2022-06-01'));
    // Dernier jour avec correction (24 mois = 730,5 j).
    expect(correctedAgeDays('2020-01-01', 30, '2021-12-31')).toBe(730 - 70);
    // Avant le terme théorique : négatif.
    expect(correctedAgeDays('2026-01-01', 30, '2026-01-10')).toBe(9 - 70);
  });
  it('IMC', () => {
    expect(bmi(10, 100)).toBeCloseTo(10, 12);
    expect(bmi(15.5, 105)).toBeCloseTo(15.5 / 1.1025, 12);
    expect(bmi(0, 100)).toBeNull();
    expect(bmi(10, -1)).toBeNull();
  });
});
