// Métadonnées d'affichage des entrées du carnet (partagées entre écrans).
//
// API :
//  - TYPE_META[type] -> { label, icon (Lucide), domain } ; domain = 'growth' | 'health' | 'reminder' | 'memory' | 'action'
//    (classes CSS `icon-badge <domain>` de styles.css)
//  - CONTENT_TYPES : types de contenu saisissables
//  - entryTitle(entry) : titre court (« 72 cm · 8,6 kg », nom du vaccin, titre du souvenir…)
//  - entrySubtitle(entry) : « 9 déc. · mesuré par un médecin »
//  - entryDate(entry) : date lisible selon la précision
//  - detailRows(entry) : lignes {label, value} pour l'écran de détail
//  - mediaIdsOf(entry) : identifiants de médias portés par l'entrée
import {
  Baby,
  CalendarDays,
  Camera,
  ChartColumn,
  FileText,
  Pill,
  Star,
  Stethoscope,
  Syringe,
  TriangleAlert,
} from 'lucide';
import type { IconNode } from 'lucide';
import type { ContentType, Entry } from '../core/model';
import { formatDateFr, formatDateTimeFr, formatDecimal } from './format';

export type Domain = 'growth' | 'health' | 'reminder' | 'memory' | 'action';

export interface TypeMeta {
  label: string;
  icon: IconNode;
  domain: Domain;
}

export const TYPE_META: Record<ContentType, TypeMeta> = {
  measure: { label: 'Mesure', icon: ChartColumn, domain: 'growth' },
  vaccine: { label: 'Vaccin', icon: Syringe, domain: 'health' },
  appointment: { label: 'Rendez-vous', icon: CalendarDays, domain: 'health' },
  exam: { label: 'Examen', icon: Stethoscope, domain: 'health' },
  treatment: { label: 'Traitement', icon: Pill, domain: 'health' },
  allergy: { label: 'Allergie', icon: TriangleAlert, domain: 'health' },
  document: { label: 'Document', icon: FileText, domain: 'health' },
  memory: { label: 'Souvenir', icon: Star, domain: 'memory' },
  photo: { label: 'Photo', icon: Camera, domain: 'memory' },
};

export const CHILD_ICON = Baby;

export const CONTENT_TYPES = Object.keys(TYPE_META) as ContentType[];

export const DOCUMENT_KINDS: Record<string, string> = {
  prescription: 'Ordonnance',
  report: 'Compte rendu',
  'paper-book': 'Carnet de santé papier',
  certificate: 'Certificat',
  other: 'Autre',
};

const MEASURED_BY: Record<string, string> = { parent: 'mesuré par un parent', doctor: 'mesuré par un médecin' };

export function entryDate(e: Pick<Entry, 'occurredAt' | 'occurredPrecision'>): string {
  return formatDateFr(e.occurredAt, e.occurredPrecision);
}

export function mediaIdsOf(e: Entry): string[] {
  const p = e.payload as { mediaIds?: string[] };
  return p.mediaIds ?? [];
}

function n(v: number): string {
  return formatDecimal(v, 2);
}

export function entryTitle(e: Entry): string {
  switch (e.type) {
    case 'measure': {
      const p = e.payload as Entry<'measure'>['payload'];
      const parts: string[] = [];
      if (p.heightCm != null) parts.push(`${n(p.heightCm)} cm`);
      if (p.weightKg != null) parts.push(`${n(p.weightKg)} kg`);
      if (p.headCircumferenceCm != null) parts.push(`crâne ${n(p.headCircumferenceCm)} cm`);
      return parts.join(' · ') || 'Mesure';
    }
    case 'vaccine':
      return (e.payload as Entry<'vaccine'>['payload']).name || 'Vaccin';
    case 'appointment':
      return (e.payload as Entry<'appointment'>['payload']).title || 'Rendez-vous';
    case 'exam':
      return (e.payload as Entry<'exam'>['payload']).title || 'Examen';
    case 'treatment':
      return (e.payload as Entry<'treatment'>['payload']).name || 'Traitement';
    case 'allergy':
      return (e.payload as Entry<'allergy'>['payload']).substance || 'Allergie';
    case 'memory':
      return (e.payload as Entry<'memory'>['payload']).title || 'Souvenir';
    case 'photo': {
      const p = e.payload as Entry<'photo'>['payload'];
      if (p.caption) return p.caption;
      const c = p.mediaIds.length;
      return c > 1 ? `${c} photos` : 'Une photo';
    }
    case 'document':
      return (e.payload as Entry<'document'>['payload']).title || 'Document';
  }
}

export function entrySubtitle(e: Entry): string {
  const parts = [entryDate(e)];
  switch (e.type) {
    case 'measure': {
      const by = (e.payload as Entry<'measure'>['payload']).measuredBy;
      if (by) parts.push(MEASURED_BY[by] ?? `mesuré par ${by}`);
      break;
    }
    case 'vaccine': {
      const p = e.payload as Entry<'vaccine'>['payload'];
      if (p.batchNumber) parts.push(`lot ${p.batchNumber}`);
      break;
    }
    case 'appointment': {
      const p = e.payload as Entry<'appointment'>['payload'];
      parts.length = 0;
      parts.push(formatDateTimeFr(p.dateTime));
      if (p.status === 'cancelled') parts.push('annulé');
      break;
    }
    case 'memory':
      if ((e.payload as Entry<'memory'>['payload']).firstTime) parts.push('première fois');
      break;
    case 'document':
      parts.push(DOCUMENT_KINDS[(e.payload as Entry<'document'>['payload']).kind] ?? 'Document');
      break;
    case 'photo': {
      const c = (e.payload as Entry<'photo'>['payload']).mediaIds.length;
      parts.push(`${c} photo${c > 1 ? 's' : ''}`);
      break;
    }
    default:
      break;
  }
  if (e.corrected) parts.push('corrigé');
  return parts.join(' · ');
}

export interface DetailRow {
  label: string;
  value: string;
}

export function detailRows(e: Entry): DetailRow[] {
  const rows: DetailRow[] = [];
  const add = (label: string, value: string | number | null | undefined) => {
    if (value !== undefined && value !== null && value !== '') rows.push({ label, value: String(value) });
  };
  add('Date', entryDate(e));
  switch (e.type) {
    case 'measure': {
      const p = e.payload as Entry<'measure'>['payload'];
      add('Taille', p.heightCm != null ? `${n(p.heightCm)} cm` : '');
      add('Poids', p.weightKg != null ? `${n(p.weightKg)} kg` : '');
      add('Périmètre crânien', p.headCircumferenceCm != null ? `${n(p.headCircumferenceCm)} cm` : '');
      add('Mesuré par', p.measuredBy ? (MEASURED_BY[p.measuredBy] ?? p.measuredBy).replace('mesuré par ', '') : '');
      add('Note', p.note);
      break;
    }
    case 'vaccine': {
      const p = e.payload as Entry<'vaccine'>['payload'];
      add('Vaccin', p.name);
      add('Produit', p.productName);
      add('Numéro de lot', p.batchNumber);
      add('Administré par', p.administeredBy);
      add('Note', p.note);
      break;
    }
    case 'appointment': {
      const p = e.payload as Entry<'appointment'>['payload'];
      rows.length = 0;
      add('Quand', formatDateTimeFr(p.dateTime));
      add('Professionnel', p.professional);
      add('Lieu', p.place);
      add(
        'Rappel',
        p.reminderMinutesBefore == null ? 'Aucun' : p.reminderMinutesBefore >= 1440 ? '1 jour avant' : p.reminderMinutesBefore >= 60 ? '1 heure avant' : `${p.reminderMinutesBefore} min avant`,
      );
      add('État', p.status === 'done' ? 'Fait' : p.status === 'cancelled' ? 'Annulé' : 'Prévu');
      add('Note', p.note);
      break;
    }
    case 'exam': {
      const p = e.payload as Entry<'exam'>['payload'];
      add('Examen', p.title);
      add('Professionnel', p.professional);
      add('Note', p.note);
      break;
    }
    case 'treatment': {
      const p = e.payload as Entry<'treatment'>['payload'];
      add('Traitement', p.name);
      add('Posologie', p.dosage);
      add('Début', p.startDate ? formatDateFr(p.startDate, 'day', { withYear: true }) : '');
      add('Fin', p.endDate ? formatDateFr(p.endDate, 'day', { withYear: true }) : '');
      add('Note', p.note);
      break;
    }
    case 'allergy': {
      const p = e.payload as Entry<'allergy'>['payload'];
      add('Substance', p.substance);
      add('Réaction observée', p.reaction);
      add('Note', p.note);
      break;
    }
    case 'memory': {
      const p = e.payload as Entry<'memory'>['payload'];
      add('Titre', p.title);
      add('Récit', p.text);
      add('Première fois', p.firstTime ? 'Oui' : '');
      break;
    }
    case 'photo': {
      const p = e.payload as Entry<'photo'>['payload'];
      add('Légende', p.caption);
      break;
    }
    case 'document': {
      const p = e.payload as Entry<'document'>['payload'];
      add('Titre', p.title);
      add('Type', DOCUMENT_KINDS[p.kind]);
      add('Note', p.note);
      break;
    }
  }
  return rows;
}
