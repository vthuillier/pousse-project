import { describe, expect, it } from 'vitest';
import { ChildProfile, Entry } from '../core/model';
import { GrowthTable } from '../referentiels/types';
import { indicatorValue, measurePoints, percentileLabel, tableAt, usesCorrectedAge } from './growth-data';

export function fakeDayTable(indicator: GrowthTable['indicator'] = 'height'): GrowthTable {
  const rows = Array.from({ length: 1857 }, (_, age) => ({ age, L: 1, M: 50 + age * 0.04, S: 0.04 }));
  return { meta: { id: 't', version: 'v', publishedAt: null, transcribedAt: null, reviewedBy: null, status: 'relu', source: { title: 't', publisher: 'p', url: '' } }, indicator, sex: 'female', ageUnit: 'day', unit: 'cm', rows };
}

const child = (weeks: number): ChildProfile => ({ id: 'c', firstName: 'Léa', birthDate: '2026-02-12', sex: 'female', gestationalWeeks: weeks, emergencyContacts: [], createdAt: '', updatedAt: '' });
const measure = (id: string, date: string, payload: object): Entry => ({ id, childId: 'c', type: 'measure', occurredAt: date, occurredPrecision: 'day', recordedAt: '', authorId: 'a', section: 'health', payload, corrected: false }) as Entry;

describe('mesures et percentiles', () => {
  it('valeurs par indicateur, IMC seulement si poids et taille', () => {
    expect(indicatorValue('height', { heightCm: 72 })).toBe(72);
    expect(indicatorValue('bmi', { weightKg: 8, heightCm: 70 })).toBeCloseTo(16.33, 1);
    expect(indicatorValue('bmi', { weightKg: 8 })).toBeNull();
  });
  it("une mesure à la médiane est au 50e percentile", () => {
    const t = fakeDayTable();
    const date = '2026-12-09';
    const days = Math.round((Date.UTC(2026, 11, 9) - Date.UTC(2026, 1, 12)) / 86_400_000);
    const pts = measurePoints('height', [measure('m', date, { heightCm: 50 + days * 0.04 })], child(40), [t]);
    expect(pts[0].percentile).toBeCloseTo(50, 3);
    expect(percentileLabel(pts[0].percentile)).toBe('50e percentile');
  });
  it("utilise l'âge corrigé pour un prématuré de moins de 24 mois", () => {
    const t = fakeDayTable();
    const pts = measurePoints('height', [measure('m', '2026-12-09', { heightCm: 70 })], child(32), [t]);
    expect(pts[0].ageDays - pts[0].chartDays).toBe(56);
    expect(usesCorrectedAge(child(32), pts[0].ageDays)).toBe(true);
    expect(usesCorrectedAge(child(40), pts[0].ageDays)).toBe(false);
    expect(usesCorrectedAge(child(32), 900)).toBe(false);
  });
  it('hors table : pas de percentile mais la mesure reste', () => {
    const pts = measurePoints('height', [measure('m', '2026-02-12', { heightCm: 50 })], child(30), [fakeDayTable()]);
    expect(pts).toHaveLength(1);
    expect(pts[0].percentile).toBeNull();
  });
  it('libellés neutres', () => {
    expect(percentileLabel(1.2)).toBe('1er percentile');
    expect(percentileLabel(58.4)).toBe('58e percentile');
    expect(tableAt([fakeDayTable()], 5000)).toBeNull();
  });
});
