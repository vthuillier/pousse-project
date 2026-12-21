// Calculs de croissance par la méthode LMS de l'OMS : fonctions pures, sans dépendance.
// Références : OMS, « Computation of centiles and z-scores » (Chap. 7 des standards de croissance) et
// code officiel du package R `anthro` de l'OMS (z-score-helper.R, vérifié le 2026-12-21).
import { GrowthIndicator, GrowthTable, LmsRow } from './types';

/** Un mois OMS = 30,4375 jours (365,25 / 12). */
export const DAYS_PER_MONTH = 30.4375;
/** Fin des standards 0-5 ans (en jours) : au-delà, on utilise la référence 2007. */
export const STANDARDS_MAX_DAYS = 1856;
/** Âge réel (en mois) jusqu'auquel l'âge corrigé s'applique aux prématurés. */
export const CORRECTION_MAX_MONTHS = 24;

export const daysToMonths = (days: number): number => days / DAYS_PER_MONTH;
export const monthsToDays = (months: number): number => months * DAYS_PER_MONTH;

/** Convertit un âge en jours dans l'unité d'une table (jours ou mois OMS). */
export const ageInTableUnit = (table: Pick<GrowthTable, 'ageUnit'>, ageDays: number): number =>
  table.ageUnit === 'day' ? ageDays : daysToMonths(ageDays);

// ---------------------------------------------------------------- âges

/** Date civile `AAAA-MM-JJ` (ou début d'une date ISO) → jours depuis 1970, en UTC (insensible à l'heure d'été). */
function civilDay(d: string | Date): number {
  if (d instanceof Date) return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  if (!m) throw new Error(`Date invalide : ${d}`);
  return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86_400_000);
}

/** Âge réel en jours entiers à la date `on` (négatif si `on` précède la naissance). */
export function ageInDays(birthDate: string | Date, on: string | Date): number {
  return civilDay(on) - civilDay(birthDate);
}

/**
 * Âge corrigé en jours : âge réel moins (40 − SA) semaines si l'enfant est né avant 37 SA,
 * et seulement tant que l'âge réel ne dépasse pas 24 mois. Sinon, âge réel.
 * Le résultat peut être négatif (avant le terme théorique) : les tables OMS ne couvrent alors pas l'âge.
 */
export function correctedAgeDays(birthDate: string | Date, gestationalWeeks: number | null | undefined, on: string | Date): number {
  const real = ageInDays(birthDate, on);
  if (gestationalWeeks == null || !(gestationalWeeks < 37) || daysToMonths(real) > CORRECTION_MAX_MONTHS) return real;
  return real - Math.round((40 - gestationalWeeks) * 7);
}

/** Indice de masse corporelle en kg/m². null si une valeur est invalide. */
export function bmi(weightKg: number, heightCm: number): number | null {
  if (!(weightKg > 0) || !(heightCm > 0)) return null;
  const m = heightCm / 100;
  return weightKg / (m * m);
}

// ---------------------------------------------------------------- LMS

/** L, M, S interpolés linéairement à `age` (unité de la table). null hors de la plage de la table. */
export function lmsAt(table: GrowthTable, age: number): LmsRow | null {
  const rows = table.rows;
  if (!rows.length || !Number.isFinite(age) || age < rows[0].age || age > rows[rows.length - 1].age) return null;
  // Recherche dichotomique de la dernière ligne dont l'âge <= age.
  let lo = 0, hi = rows.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (rows[mid].age <= age) lo = mid; else hi = mid - 1;
  }
  const a = rows[lo];
  const b = rows[lo + 1];
  if (!b || a.age === age) return { ...a, age };
  const t = (age - a.age) / (b.age - a.age);
  return { age, L: a.L + t * (b.L - a.L), M: a.M + t * (b.M - a.M), S: a.S + t * (b.S - a.S) };
}

/**
 * L'OMS ajuste le z-score au-delà de ±3 SD pour le poids et l'IMC (pas pour la taille ni le périmètre crânien :
 * dans le code officiel `anthro`, seules les fonctions weight-for-age et bmi-for-age utilisent le z-score ajusté ;
 * length-for-age et head-circumference-for-age utilisent le z-score LMS brut).
 * Pour la référence 2007 (5-19 ans), même choix par analogie : à confirmer.
 */
export function usesAdjustedZ(indicator: GrowthIndicator): boolean {
  return indicator === 'weight' || indicator === 'bmi';
}

/** Valeur de la mesure correspondant à un z-score LMS brut. */
function lmsValue(l: number, m: number, s: number, z: number): number {
  return l === 0 ? m * Math.exp(s * z) : m * Math.pow(1 + l * s * z, 1 / l);
}

/**
 * z-score d'une mesure à un âge donné (unité de la table : jours ou mois).
 * Méthode LMS : z = ((y/M)^L − 1) / (L·S), ou ln(y/M)/S si L = 0.
 * Poids et IMC : au-delà de ±3, z = ±3 ± (y − SD3) / (SD3 − SD2), avec SDk = M(1 + L·S·k)^(1/L).
 * null si l'âge est hors table ou la valeur invalide.
 */
export function zScore(table: GrowthTable, age: number, value: number): number | null {
  const p = lmsAt(table, age);
  if (!p || !(value > 0)) return null;
  const { L, M, S } = p;
  const z = L === 0 ? Math.log(value / M) / S : (Math.pow(value / M, L) - 1) / (L * S);
  if (!usesAdjustedZ(table.indicator) || Math.abs(z) <= 3) return z;
  if (z > 3) {
    const sd3 = lmsValue(L, M, S, 3);
    return 3 + (value - sd3) / (sd3 - lmsValue(L, M, S, 2));
  }
  const sd3n = lmsValue(L, M, S, -3);
  return -3 + (value - sd3n) / (lmsValue(L, M, S, -2) - sd3n);
}

/** Mesure correspondant à un z-score à un âge donné (inverse de `zScore`). null hors table. */
export function valueAtZ(table: GrowthTable, age: number, z: number): number | null {
  const p = lmsAt(table, age);
  if (!p || !Number.isFinite(z)) return null;
  const { L, M, S } = p;
  if (!usesAdjustedZ(table.indicator) || Math.abs(z) <= 3) return lmsValue(L, M, S, z);
  if (z > 3) {
    const sd3 = lmsValue(L, M, S, 3);
    return sd3 + (z - 3) * (sd3 - lmsValue(L, M, S, 2));
  }
  const sd3n = lmsValue(L, M, S, -3);
  return sd3n + (z + 3) * (lmsValue(L, M, S, -2) - sd3n);
}

/** Fonction de répartition de la loi normale centrée réduite (série de Taylor, précision ~1e-12). */
function normalCdf(z: number): number {
  if (z < -9) return 0;
  if (z > 9) return 1;
  // Φ(z) = 1/2 + φ(z) · Σ z^(2n+1) / (2n+1)!!
  let term = z, sum = z;
  for (let n = 1; n < 400; n++) {
    term *= (z * z) / (2 * n + 1);
    sum += term;
    if (Math.abs(term) < 1e-17 * Math.abs(sum)) break;
  }
  const phi = Math.exp(-(z * z) / 2) / Math.sqrt(2 * Math.PI);
  return Math.min(1, Math.max(0, 0.5 + phi * sum));
}

/** Percentile (0 à 100) correspondant à un z-score, d'après la loi normale. */
export function percentileFromZ(z: number): number {
  return 100 * normalCdf(z);
}

export interface CurvePoint { age: number; value: number }

/**
 * Points de la courbe de z-score `z` entre `fromAge` et `toAge` (unité de la table), tous les `step`.
 * Les points hors de la table sont omis ; la borne `toAge` est incluse si elle tombe dans la table.
 */
export function curve(table: GrowthTable, z: number, fromAge: number, toAge: number, step: number): CurvePoint[] {
  if (!(step > 0)) throw new Error('step doit être > 0');
  const pts: CurvePoint[] = [];
  const n = Math.floor((toAge - fromAge) / step + 1e-9);
  for (let i = 0; i <= n; i++) {
    const age = fromAge + i * step;
    const value = valueAtZ(table, age, z);
    if (value != null) pts.push({ age, value });
  }
  const last = fromAge + n * step;
  if (toAge - last > 1e-9) {
    const value = valueAtZ(table, toAge, z);
    if (value != null) pts.push({ age: toAge, value });
  }
  return pts;
}
