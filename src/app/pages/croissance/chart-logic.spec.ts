import { describe, expect, it } from 'vitest';
import { GrowthTable } from '../../referentiels/types';
import { DAYS_PER_MONTH, zScore } from '../../referentiels/growth';
import { MeasurePoint } from '../../features/growth-data';
import { ageTicks, bandPath, buildChartModel, curveMonths, linear, niceScale, projection, WINDOWS, windowForAge } from './chart-logic';

const meta = { id: 't', version: 'v', publishedAt: null, transcribedAt: null, reviewedBy: null, status: 'relu' as const, source: { title: 't', publisher: 'p', url: '' } };
const dayTable: GrowthTable = { meta, indicator: 'height', sex: 'female', ageUnit: 'day', unit: 'cm', rows: Array.from({ length: 1857 }, (_, a) => ({ age: a, L: 1, M: 50 + a * 0.04, S: 0.04 })) };
// 5-19 ans en mois, à partir de 61 mois.
const monthTable: GrowthTable = { meta, indicator: 'height', sex: 'female', ageUnit: 'month', unit: 'cm', rows: Array.from({ length: 168 }, (_, i) => ({ age: 61 + i, L: 1, M: 110 + i * 0.5, S: 0.04 })) };

const point = (months: number, value: number, z: number | null): MeasurePoint => ({
  entryId: 'e', date: '2026-01-01', ageDays: months * DAYS_PER_MONTH, chartDays: months * DAYS_PER_MONTH, chartMonths: months, value, z, percentile: null,
});

describe('fenêtres et axes', () => {
  it("choisit la fenêtre d'âge", () => {
    expect(windowForAge(10).id).toBe('m0-24');
    expect(windowForAge(24).id).toBe('a2-5');
    expect(windowForAge(59).id).toBe('a2-5');
    expect(windowForAge(100).id).toBe('a5-19');
  });
  it('graduations : mois puis années', () => {
    expect(ageTicks(WINDOWS[0]).map((t) => t.label)).toEqual(['0', '6', '12', '18', '24 mois']);
    expect(ageTicks(WINDOWS[1]).map((t) => t.label)).toEqual(['2 ans', '3', '4', '5 ans']);
    expect(ageTicks(WINDOWS[2]).map((t) => t.value)).toEqual([60, 84, 108, 132, 156, 180, 204, 228]);
  });
  it('échelle ronde qui englobe les données', () => {
    const s = niceScale(47.3, 91.2, 5);
    expect(s.min).toBeLessThanOrEqual(47.3);
    expect(s.max).toBeGreaterThanOrEqual(91.2);
    expect(s.ticks.length).toBeGreaterThanOrEqual(3);
    expect(s.ticks.length).toBeLessThanOrEqual(8);
    s.ticks.forEach((t, i) => i && expect(t).toBeGreaterThan(s.ticks[i - 1]));
    expect(niceScale(3, 3).max).toBeGreaterThan(niceScale(3, 3).min);
    expect(niceScale(2.1, 14.2).ticks.every((t) => Number.isFinite(t))).toBe(true);
  });
  it('interpolation linéaire pour le tracé', () => {
    const x = linear(0, 24, 46, 326);
    expect(x(0)).toBe(46);
    expect(x(12)).toBe(186);
    const y = linear(50, 90, 254, 26);
    expect(y(50)).toBe(254);
    expect(y(90)).toBe(26);
  });
});

describe('courbes OMS en mois', () => {
  it('traverse les tables en jours puis en mois sans trou', () => {
    const pts = curveMonths([dayTable, monthTable], 0, 50, 70, 1);
    expect(pts[0].m).toBeCloseTo(50, 6);
    expect(pts.at(-1)!.m).toBeCloseTo(70, 6);
    // 0-5 ans s'arrête à 1856 jours (≈ 60,98 mois) : le point de 61 mois vient de la table suivante.
    expect(pts.some((p) => p.m > 61)).toBe(true);
    pts.forEach((p, i) => i && expect(p.m).toBeGreaterThan(pts[i - 1].m));
  });
  it('la médiane vaut M', () => {
    const [p] = curveMonths([dayTable], 0, 12, 12, 1);
    expect(p.v).toBeCloseTo(50 + 12 * DAYS_PER_MONTH * 0.04, 6);
  });
});

describe('projection', () => {
  it('garde le même z-score que la dernière mesure (jamais linéaire)', () => {
    const days = 10 * DAYS_PER_MONTH;
    const value = 50 + days * 0.04 + 0.04 * (50 + days * 0.04) * 1.5; // z = +1,5
    const z = zScore(dayTable, days, value)!;
    expect(z).toBeCloseTo(1.5, 6);
    const proj = projection([dayTable], point(10, value, z), 24);
    expect(proj[0]).toEqual({ m: 10, v: value });
    expect(proj.at(-1)!.m).toBeCloseTo(16, 6);
    for (const p of proj.slice(1)) expect(zScore(dayTable, p.m * DAYS_PER_MONTH, p.v)).toBeCloseTo(1.5, 6);
    // Une extrapolation linéaire donnerait un résultat différent ici (la courbe n'est pas une droite en général).
    expect(proj).toHaveLength(13);
  });
  it('est bornée par la fenêtre et vide sans z-score', () => {
    const proj = projection([dayTable], point(22, 80, 0.5), 24);
    expect(proj.at(-1)!.m).toBeCloseTo(24, 6);
    expect(projection([dayTable], point(10, 70, null), 24)).toEqual([]);
  });
});

describe('modèle de graphique', () => {
  it('assemble zone, médiane, points, projection et « aujourd’hui »', () => {
    const pts = [point(0, 50, 0), point(6, 70, 0.4), point(10, 74, 0.6)];
    const m = buildChartModel([dayTable], pts, WINDOWS[0], 11);
    expect(m.band.high.length).toBeGreaterThan(10);
    expect(m.band.high[0].v).toBeGreaterThan(m.band.low[0].v);
    expect(m.points).toHaveLength(3);
    expect(m.projection.length).toBeGreaterThan(2);
    expect(m.todayMonths).toBe(11);
    expect(m.yScale.min).toBeLessThanOrEqual(Math.min(...m.band.low.map((p) => p.v)));
    expect(m.yScale.max).toBeGreaterThanOrEqual(Math.max(...m.band.high.map((p) => p.v)));
    expect(bandPath(m.band.high.map((p) => ({ x: p.m, y: p.v })), m.band.low.map((p) => ({ x: p.m, y: p.v })))).toMatch(/Z$/);
  });
  it("n'affiche pas aujourd'hui ni la projection hors de la fenêtre", () => {
    const m = buildChartModel([dayTable], [point(10, 74, 0.6)], WINDOWS[1], 11);
    expect(m.todayMonths).toBeNull();
    expect(m.projection).toEqual([]);
    expect(m.points).toEqual([]);
  });
});
