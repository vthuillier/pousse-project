// Types des référentiels médicaux (fichiers JSON de referentiels/, copiés dans l'app sous /referentiels/).
// Aucune valeur n'est inventée : chaque fichier est transcrit depuis sa source officielle.
import { Sex } from '../core/model';

export type ReferentialStatus = 'transcrit-non-relu' | 'relu' | 'manquant';

export interface ReferentialMeta {
  id: string;
  version: string;
  publishedAt: string | null;
  transcribedAt: string | null;
  reviewedBy: string | null;
  status: ReferentialStatus;
  source: { title: string; publisher: string; url: string };
  /** Remarques de transcription (limites, choix, points à relire). */
  notes?: string;
}

export type GrowthIndicator = 'weight' | 'height' | 'head' | 'bmi';

/** Paramètres LMS d'une table de croissance OMS. */
export interface LmsRow {
  /** Âge en jours (standards 0-5 ans) ou en mois (référence 5-19 ans), selon `ageUnit`. */
  age: number;
  L: number;
  M: number;
  S: number;
}

export interface GrowthTable {
  meta: ReferentialMeta;
  indicator: GrowthIndicator;
  sex: Sex;
  ageUnit: 'day' | 'month';
  /** Unité de la mesure : kg, cm ou kg/m². */
  unit: 'kg' | 'cm' | 'kg/m2';
  rows: LmsRow[];
}

export interface VaccineStep {
  id: string;
  /** Libellé tel que dans le calendrier officiel (« 2 mois », « 11 mois »…). */
  ageLabel: string;
  /** Âge cible en mois, pour l'ordre et les rappels (âge réel, jamais l'âge corrigé). */
  ageMonths: number;
  vaccines: { name: string; mandatory: boolean; note?: string }[];
  note?: string;
}

export interface VaccineCalendar {
  meta: ReferentialMeta;
  steps: VaccineStep[];
}

export interface ExamStep {
  id: string;
  label: string;
  ageLabel: string;
  /** Âge cible en jours depuis la naissance. */
  ageDays: number;
  /** Fenêtre réglementaire si la source la précise. */
  window?: string;
  /** Certificat de santé associé, si la source le précise. */
  certificate?: boolean;
}

export interface ExamSchedule {
  meta: ReferentialMeta;
  exams: ExamStep[];
}

/** Rendez-vous du suivi de grossesse, placés en mois de grossesse (1 à 9) depuis la date de début. */
export interface PregnancyStep {
  id: string;
  label: string;
  /** Premier et dernier mois de grossesse de la période (inclus). */
  fromMonth: number;
  toMonth: number;
  /** Moment tel que la source le dit (« 4e mois », « Avant la fin du 3e mois »). */
  whenLabel: string;
  details: string[];
  mandatory: boolean;
}

export interface PregnancySchedule {
  meta: ReferentialMeta;
  steps: PregnancyStep[];
}
