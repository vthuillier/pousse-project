import { Injectable } from '@angular/core';
import { ReferentielsService } from '../features/contracts';
import { ChildProfile } from '../core/model';
import { STANDARDS_MAX_DAYS, ageInTableUnit } from './growth';
import { ExamSchedule, GrowthIndicator, GrowthTable, PregnancySchedule, ReferentialMeta, VaccineCalendar } from './types';

const NOM_INDICATEUR: Record<GrowthIndicator, string> = {
  weight: 'poids',
  height: 'taille',
  head: 'perimetre-cranien',
  bmi: 'imc',
};
const NOM_SEXE: Record<ChildProfile['sex'], string> = { female: 'fille', male: 'garcon' };
const INDICATEURS: GrowthIndicator[] = ['weight', 'height', 'head', 'bmi'];
const SEXES: ChildProfile['sex'][] = ['female', 'male'];
type Tranche = '0-5' | '5-19';

/** Charge les référentiels JSON embarqués (copiés sous /referentiels/ par angular.json) et les garde en mémoire. */
@Injectable()
export class HttpReferentielsService extends ReferentielsService {
  private readonly cache = new Map<string, Promise<unknown>>();

  /** Charge un fichier une seule fois ; un échec n'est pas mis en cache (nouvel essai possible). */
  private charger<T>(fichier: string): Promise<T> {
    let p = this.cache.get(fichier);
    if (!p) {
      p = fetch(`referentiels/${fichier}.json`).then((r) => {
        if (!r.ok) throw new Error(`Référentiel introuvable : ${fichier} (HTTP ${r.status})`);
        return r.json();
      });
      p.catch(() => this.cache.delete(fichier));
      this.cache.set(fichier, p);
    }
    return p as Promise<T>;
  }

  private nomTable(indicator: GrowthIndicator, sex: ChildProfile['sex'], tranche: Tranche): string {
    return `croissance-oms-${NOM_INDICATEUR[indicator]}-${NOM_SEXE[sex]}-${tranche}`;
  }

  /** Table d'une tranche d'âge, ou null si le fichier n'existe pas (ex. périmètre crânien 5-19 ans). */
  private async table(indicator: GrowthIndicator, sex: ChildProfile['sex'], tranche: Tranche): Promise<GrowthTable | null> {
    // L'OMS ne publie pas de périmètre crânien au-delà de 5 ans : inutile de demander le fichier.
    if (indicator === 'head' && tranche === '5-19') return null;
    try {
      return await this.charger<GrowthTable>(this.nomTable(indicator, sex, tranche));
    } catch {
      return null;
    }
  }

  async growthTable(indicator: GrowthIndicator, sex: ChildProfile['sex'], ageDays: number): Promise<GrowthTable | null> {
    // Standards OMS 2006 jusqu'à 1856 jours, puis référence OMS 2007.
    const table = await this.table(indicator, sex, ageDays <= STANDARDS_MAX_DAYS ? '0-5' : '5-19');
    if (!table?.rows.length) return null;
    const age = ageInTableUnit(table, ageDays);
    return age >= table.rows[0].age && age <= table.rows[table.rows.length - 1].age ? table : null;
  }

  async growthTables(indicator: GrowthIndicator, sex: ChildProfile['sex']): Promise<GrowthTable[]> {
    const tables = await Promise.all((['0-5', '5-19'] as const).map((t) => this.table(indicator, sex, t)));
    return tables.filter((t): t is GrowthTable => t !== null);
  }

  vaccineCalendar(): Promise<VaccineCalendar> {
    return this.charger<VaccineCalendar>('calendrier-vaccinal-2026');
  }

  examSchedule(): Promise<ExamSchedule> {
    return this.charger<ExamSchedule>('examens-obligatoires');
  }

  pregnancySchedule(): Promise<PregnancySchedule> {
    return this.charger<PregnancySchedule>('suivi-grossesse');
  }

  async allMeta(): Promise<ReferentialMeta[]> {
    const metas: Promise<ReferentialMeta | null>[] = [
      this.vaccineCalendar().then((c) => c.meta, () => null),
      this.examSchedule().then((e) => e.meta, () => null),
      this.pregnancySchedule().then((p) => p.meta, () => null),
    ];
    for (const indicator of INDICATEURS) for (const sex of SEXES)
      for (const tranche of ['0-5', '5-19'] as const)
        metas.push(this.table(indicator, sex, tranche).then((t) => t?.meta ?? null));
    return (await Promise.all(metas)).filter((m): m is ReferentialMeta => m !== null);
  }
}
