// Logique pure du graphique de croissance : fenêtres d'âge, échelles, courbes OMS, projection.
// Tout est en mois OMS (30,4375 jours) pour l'axe horizontal. Aucune interprétation de la valeur.
import { curve, daysToMonths, DAYS_PER_MONTH } from '../../referentiels/growth';
import { GrowthTable } from '../../referentiels/types';
import { MeasurePoint } from '../../features/growth-data';

export interface AgeWindow {
  id: 'm0-24' | 'a2-5' | 'a5-19';
  label: string;
  fromMonths: number;
  toMonths: number;
  /** Pas des graduations de l'axe, en mois. */
  tickEvery: number;
  /** Les graduations sont étiquetées en mois (0-24 mois) ou en années. */
  unit: 'mois' | 'ans';
}

export const WINDOWS: AgeWindow[] = [
  { id: 'm0-24', label: '0 à 2 ans', fromMonths: 0, toMonths: 24, tickEvery: 6, unit: 'mois' },
  { id: 'a2-5', label: '2 à 5 ans', fromMonths: 24, toMonths: 60, tickEvery: 12, unit: 'ans' },
  { id: 'a5-19', label: '5 à 19 ans', fromMonths: 60, toMonths: 228, tickEvery: 24, unit: 'ans' },
];

/** Horizon de la projection : environ 6 mois. */
export const PROJECTION_MONTHS = 6;
/** Zone de référence : de -2 à +2 écarts types (environ du 2e au 98e percentile). */
export const BAND_Z = { low: -2, high: 2 } as const;

/** Fenêtre qui contient l'âge (mois). Aux frontières (24 et 60 mois), la plus âgée. */
export function windowForAge(months: number): AgeWindow {
  if (months < 24) return WINDOWS[0];
  if (months < 60) return WINDOWS[1];
  return WINDOWS[2];
}

export interface Tick {
  value: number;
  label: string;
}

export function ageTicks(w: AgeWindow): Tick[] {
  const out: Tick[] = [];
  for (let m = w.fromMonths; m <= w.toMonths + 1e-9; m += w.tickEvery) {
    const last = Math.abs(m - w.toMonths) < 1e-9;
    if (w.unit === 'mois') out.push({ value: m, label: last ? `${m} mois` : String(m) });
    else out.push({ value: m, label: last || m === w.fromMonths ? `${m / 12} ans` : String(m / 12) });
  }
  return out;
}

export interface Scale {
  min: number;
  max: number;
  ticks: number[];
}

/** Échelle « ronde » englobant [min, max], avec environ `count` graduations. */
export function niceScale(min: number, max: number, count = 5): Scale {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1, ticks: [0, 1] };
  if (max - min < 1e-9) {
    min -= 0.5;
    max += 0.5;
  }
  const rough = (max - min) / Math.max(1, count - 1);
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const frac = rough / pow;
  const step = (frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 2.5 ? 2.5 : frac <= 5 ? 5 : 10) * pow;
  const lo = Math.floor(min / step + 1e-9) * step;
  const hi = Math.ceil(max / step - 1e-9) * step;
  const n = Math.round((hi - lo) / step);
  const ticks = Array.from({ length: n + 1 }, (_, i) => Math.round((lo + i * step) * 1e6) / 1e6);
  return { min: lo, max: hi, ticks };
}

export function linear(d0: number, d1: number, r0: number, r1: number): (v: number) => number {
  const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  return (v) => r0 + (v - d0) * k;
}

export interface XY {
  m: number;
  v: number;
}

/** Courbe de z-score `z` entre deux âges (mois), en traversant les tables 0-5 ans (jours) et 5-19 ans (mois). */
export function curveMonths(tables: GrowthTable[], z: number, fromMonths: number, toMonths: number, stepMonths: number): XY[] {
  const out: XY[] = [];
  for (const t of tables) {
    if (!t.rows.length) continue;
    const unitPerMonth = t.ageUnit === 'day' ? DAYS_PER_MONTH : 1;
    const tFrom = daysToMonths(t.ageUnit === 'day' ? t.rows[0].age : t.rows[0].age * DAYS_PER_MONTH);
    const tTo = daysToMonths(t.ageUnit === 'day' ? t.rows[t.rows.length - 1].age : t.rows[t.rows.length - 1].age * DAYS_PER_MONTH);
    const a = Math.max(fromMonths, tFrom);
    const b = Math.min(toMonths, tTo);
    if (b < a - 1e-9) continue;
    // Pas en unité de table ; on repart de `a` pour rester aligné sur la fenêtre.
    const pts = curve(t, z, a * unitPerMonth, b * unitPerMonth, stepMonths * unitPerMonth);
    for (const p of pts) out.push({ m: p.age / unitPerMonth, v: p.value });
  }
  return out.sort((x, y) => x.m - y.m);
}

/** Projection : même z-score que la dernière mesure, prolongé de `horizon` mois (jamais linéaire). */
export function projection(tables: GrowthTable[], last: MeasurePoint, toMonthsMax: number, horizon = PROJECTION_MONTHS): XY[] {
  if (last.z == null) return [];
  const to = Math.min(last.chartMonths + horizon, toMonthsMax);
  if (to <= last.chartMonths) return [];
  const pts = curveMonths(tables, last.z, last.chartMonths, to, 0.5);
  // Garantit le point de départ exactement sur la mesure.
  if (pts.length) pts[0] = { m: last.chartMonths, v: last.value };
  return pts;
}

export interface ChartModel {
  window: AgeWindow;
  xTicks: Tick[];
  yScale: Scale;
  band: { low: XY[]; high: XY[] };
  median: XY[];
  points: MeasurePoint[];
  projection: XY[];
  /** Âge « aujourd'hui » en mois (corrigé si besoin), ou null s'il est hors de la fenêtre. */
  todayMonths: number | null;
}

export function buildChartModel(
  tables: GrowthTable[],
  points: MeasurePoint[],
  window: AgeWindow,
  todayChartMonths: number,
  stepMonths?: number,
): ChartModel {
  const step = stepMonths ?? (window.id === 'm0-24' ? 0.5 : window.id === 'a2-5' ? 1 : 3);
  const high = curveMonths(tables, BAND_Z.high, window.fromMonths, window.toMonths, step);
  const low = curveMonths(tables, BAND_Z.low, window.fromMonths, window.toMonths, step);
  const median = curveMonths(tables, 0, window.fromMonths, window.toMonths, step);
  const inWindow = points.filter((p) => p.z != null && p.chartMonths >= window.fromMonths - 1e-9 && p.chartMonths <= window.toMonths + 1e-9);
  const last = [...points].reverse().find((p) => p.z != null);
  const proj = last && last.chartMonths >= window.fromMonths - 1e-9 && last.chartMonths < window.toMonths ? projection(tables, last, window.toMonths) : [];

  const values = [...low, ...high].map((p) => p.v).concat(inWindow.map((p) => p.value), proj.map((p) => p.v));
  const yScale = values.length ? niceScale(Math.min(...values), Math.max(...values), 5) : niceScale(0, 1);

  return {
    window,
    xTicks: ageTicks(window),
    yScale,
    band: { low, high },
    median,
    points: inWindow,
    projection: proj,
    todayMonths: todayChartMonths >= window.fromMonths && todayChartMonths <= window.toMonths ? todayChartMonths : null,
  };
}

export function toPath(pts: { x: number; y: number }[]): string {
  return pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
}

/** Zone fermée entre la courbe haute et la courbe basse. */
export function bandPath(high: { x: number; y: number }[], low: { x: number; y: number }[]): string {
  if (!high.length || !low.length) return '';
  return `${toPath(high)} ${[...low].reverse().map((p) => `L${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')} Z`;
}
