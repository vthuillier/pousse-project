// Données de croissance de l'enfant : mesures par indicateur, z-score et percentile OMS.
// Âge corrigé (prématurés < 37 SA, jusqu'à 24 mois) pour les courbes ; âge réel pour l'affichage de l'âge.
// Fonctions pures, sauf `buildGrowthRows` qui charge les tables via ReferentielsService.
import { ChildProfile, Entry, MeasurePayload } from '../core/model';
import { ageInDays, ageInTableUnit, bmi, correctedAgeDays, daysToMonths, percentileFromZ, zScore } from '../referentiels/growth';
import { GrowthIndicator, GrowthTable } from '../referentiels/types';
import { formatAge, formatDecimal } from '../shared/format';
import { ReferentielsService } from './contracts';

export const INDICATORS: GrowthIndicator[] = ['height', 'weight', 'head', 'bmi'];

export interface MeasurePoint {
  entryId: string;
  /** Date de la mesure AAAA-MM-JJ. */
  date: string;
  /** Âge réel en jours. */
  ageDays: number;
  /** Âge utilisé pour la courbe (corrigé si prématuré) en jours. */
  chartDays: number;
  /** Même âge en mois OMS (abscisse du graphique). */
  chartMonths: number;
  value: number;
  /** null si l'âge est hors de la table OMS. */
  z: number | null;
  percentile: number | null;
}

export function indicatorValue(indicator: GrowthIndicator, p: MeasurePayload): number | null {
  switch (indicator) {
    case 'height':
      return p.heightCm ?? null;
    case 'weight':
      return p.weightKg ?? null;
    case 'head':
      return p.headCircumferenceCm ?? null;
    case 'bmi':
      return p.weightKg != null && p.heightCm != null ? bmi(p.weightKg, p.heightCm) : null;
  }
}

/** Table qui couvre l'âge (jours) ; les tables sont triées par âge. */
export function tableAt(tables: GrowthTable[], ageDays: number): GrowthTable | null {
  for (const t of tables) {
    const a = ageInTableUnit(t, ageDays);
    if (t.rows.length && a >= t.rows[0].age && a <= t.rows[t.rows.length - 1].age) return t;
  }
  return null;
}

export function usesCorrectedAge(child: Pick<ChildProfile, 'gestationalWeeks'>, ageDays: number): boolean {
  return child.gestationalWeeks < 37 && daysToMonths(ageDays) <= 24;
}

export function measurePoints(indicator: GrowthIndicator, entries: Entry[], child: ChildProfile, tables: GrowthTable[]): MeasurePoint[] {
  const out: MeasurePoint[] = [];
  // Plusieurs mesures le même jour : la dernière saisie passe en dernier (c'est elle la « dernière mesure »).
  const recorded = new Map<string, string>();
  for (const e of entries) {
    if (e.type !== 'measure') continue;
    recorded.set(e.id, e.recordedAt);
    const value = indicatorValue(indicator, e.payload as MeasurePayload);
    if (value == null || !(value > 0)) continue;
    const date = e.occurredAt.length >= 10 ? e.occurredAt.slice(0, 10) : e.occurredAt.length === 7 ? `${e.occurredAt}-15` : `${e.occurredAt}-07-01`;
    const ageDays = ageInDays(child.birthDate, date);
    const chartDays = correctedAgeDays(child.birthDate, child.gestationalWeeks, date);
    const table = tableAt(tables, chartDays);
    const z = table ? zScore(table, ageInTableUnit(table, chartDays), value) : null;
    out.push({
      entryId: e.id,
      date,
      ageDays,
      chartDays,
      chartMonths: daysToMonths(chartDays),
      value,
      z,
      percentile: z == null ? null : percentileFromZ(z),
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (recorded.get(a.entryId) ?? '').localeCompare(recorded.get(b.entryId) ?? ''));
}

/** « 58e percentile », « 1er percentile » ; encadré aux extrémités. Affichage neutre. */
export function percentileLabel(p: number | null): string {
  if (p == null) return '';
  if (p < 1) return 'sous le 1er percentile';
  if (p > 99) return 'au-dessus du 99e percentile';
  const n = Math.round(p);
  return n === 1 ? '1er percentile' : `${n}e percentile`;
}

const UNIT: Record<GrowthIndicator, string> = { height: 'cm', weight: 'kg', head: 'cm', bmi: 'kg/m²' };
export function unitOf(indicator: GrowthIndicator): string {
  return UNIT[indicator];
}
export function formatValue(indicator: GrowthIndicator, v: number): string {
  return `${formatDecimal(v, indicator === 'weight' || indicator === 'bmi' ? 2 : 1)} ${UNIT[indicator]}`;
}

export interface GrowthRow {
  date: string;
  age: string;
  height: string;
  weight: string;
  head: string;
  bmi: string;
}

/** Tableau des mesures pour le carnet PDF : valeur et percentile par indicateur. */
export async function buildGrowthRows(
  referentiels: ReferentielsService,
  child: ChildProfile,
  entries: Entry[],
): Promise<{ rows: GrowthRow[]; sources: string[] }> {
  const tablesBy = new Map<GrowthIndicator, GrowthTable[]>();
  for (const ind of INDICATORS) {
    try {
      tablesBy.set(ind, await referentiels.growthTables(ind, child.sex));
    } catch {
      tablesBy.set(ind, []);
    }
  }
  const pointsBy = new Map(INDICATORS.map((ind) => [ind, measurePoints(ind, entries, child, tablesBy.get(ind)!)]));
  const dates = new Set<string>();
  for (const ps of pointsBy.values()) for (const p of ps) dates.add(p.date);

  const cell = (ind: GrowthIndicator, date: string): string => {
    const p = pointsBy.get(ind)!.find((x) => x.date === date);
    if (!p) return '';
    const label = formatValue(ind, p.value);
    return p.percentile == null ? label : `${label} (P${Math.round(p.percentile)})`;
  };

  const rows = [...dates].sort().map((date) => ({
    date,
    age: formatAge(child.birthDate, date),
    height: cell('height', date),
    weight: cell('weight', date),
    head: cell('head', date),
    bmi: cell('bmi', date),
  }));

  const sources = new Set<string>();
  for (const ts of tablesBy.values()) for (const t of ts) sources.add(`${t.meta.source.publisher}, ${t.meta.version}`);
  return { rows, sources: [...sources] };
}
