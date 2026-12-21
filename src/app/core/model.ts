// Modèle de domaine de Pousse v1.
// Le carnet est une suite d'événements immuables (ajout seul). La vue affichée est calculée.
// Ce fichier est le contrat partagé entre toutes les briques : le modifier avec prudence.

export const EVENT_SCHEMA = 1;

/** Date d'un événement : 'AAAA-MM-JJ', 'AAAA-MM' ou 'AAAA' selon la précision. */
export type Precision = 'day' | 'month' | 'year';
export type Section = 'health' | 'memories';

export type EventType =
  | 'measure'
  | 'vaccine'
  | 'appointment'
  | 'exam'
  | 'treatment'
  | 'allergy'
  | 'memory'
  | 'photo'
  | 'document'
  | 'correction'
  | 'deletion';

/** Section de chaque type : la famille élargie (v2) ne reçoit que `memories`. */
export const SECTION_OF: Record<Exclude<EventType, 'correction' | 'deletion'>, Section> = {
  measure: 'health',
  vaccine: 'health',
  appointment: 'health',
  exam: 'health',
  treatment: 'health',
  allergy: 'health',
  document: 'health',
  memory: 'memories',
  photo: 'memories',
};

// --- Contenus par type ------------------------------------------------------

export interface MeasurePayload {
  weightKg?: number;
  heightCm?: number;
  headCircumferenceCm?: number;
  /** 'parent' ou 'doctor' ; texte libre possible (nom du médecin). */
  measuredBy?: string;
  note?: string;
}

export interface VaccinePayload {
  /** Identifiant d'étape du référentiel `calendrier-vaccinal`, si la dose correspond à une étape. */
  stepId?: string;
  /** Valences ou nom du vaccin tel que saisi (ex. « Hexavalent »). */
  name: string;
  productName?: string;
  batchNumber?: string;
  administeredBy?: string;
  note?: string;
}

export interface AppointmentPayload {
  title: string;
  /** Date et heure locales ISO 'AAAA-MM-JJTHH:mm'. `occurredAt` porte le jour. */
  dateTime: string;
  professional?: string;
  place?: string;
  /** Minutes avant le rendez-vous pour la notification locale. null = pas de rappel. */
  reminderMinutesBefore?: number | null;
  status: 'planned' | 'done' | 'cancelled';
  note?: string;
}

export interface ExamPayload {
  /** Identifiant du référentiel `examens-obligatoires`, si applicable. */
  examId?: string;
  title: string;
  professional?: string;
  note?: string;
  mediaIds?: string[];
}

export interface TreatmentPayload {
  name: string;
  dosage?: string;
  startDate?: string;
  endDate?: string;
  note?: string;
}

export interface AllergyPayload {
  substance: string;
  /** Texte libre saisi par le parent ; jamais interprété par l'app. */
  reaction?: string;
  note?: string;
}

export interface MemoryPayload {
  title: string;
  text?: string;
  /** « Première fois » (premiers pas, première dent…). */
  firstTime?: boolean;
  mediaIds?: string[];
}

export interface PhotoPayload {
  mediaIds: string[];
  caption?: string;
}

export interface DocumentPayload {
  title: string;
  kind: 'prescription' | 'report' | 'paper-book' | 'certificate' | 'other';
  mediaIds: string[];
  note?: string;
}

export interface CorrectionPayload {
  targetId: string;
  /** Contenu complet qui remplace celui de la cible. */
  payload: ContentPayload;
  occurredAt?: string;
  occurredPrecision?: Precision;
}

export interface DeletionPayload {
  targetId: string;
}

export interface PayloadByType {
  measure: MeasurePayload;
  vaccine: VaccinePayload;
  appointment: AppointmentPayload;
  exam: ExamPayload;
  treatment: TreatmentPayload;
  allergy: AllergyPayload;
  memory: MemoryPayload;
  photo: PhotoPayload;
  document: DocumentPayload;
  correction: CorrectionPayload;
  deletion: DeletionPayload;
}

export type ContentType = Exclude<EventType, 'correction' | 'deletion'>;
export type ContentPayload = PayloadByType[ContentType];

/** Événement tel qu'il est chiffré et stocké (format ouvert, voir docs/format-v1.md). */
export interface BookEvent<T extends EventType = EventType> {
  id: string; // uuid v7
  schema: number;
  childId: string;
  type: T;
  occurredAt: string;
  occurredPrecision: Precision;
  recordedAt: string; // ISO UTC
  authorId: string;
  section: Section;
  payload: PayloadByType[T];
}

/** Entrée de la vue calculée : un événement de contenu après corrections, non supprimé. */
export interface Entry<T extends ContentType = ContentType> {
  id: string;
  childId: string;
  type: T;
  occurredAt: string;
  occurredPrecision: Precision;
  recordedAt: string;
  authorId: string;
  section: Section;
  payload: PayloadByType[T];
  /** Vrai si au moins une correction a été appliquée. */
  corrected: boolean;
}

// --- Profil -----------------------------------------------------------------

export type Sex = 'female' | 'male';

export interface Contact {
  name: string;
  relation?: string;
  phone?: string;
}

export interface ChildProfile {
  id: string;
  firstName: string;
  birthDate: string; // AAAA-MM-JJ
  /** Sert uniquement à choisir la courbe de référence. */
  sex: Sex;
  /** Terme de naissance en semaines d'aménorrhée ; 40 = à terme. */
  gestationalWeeks: number;
  photoMediaId?: string;
  bloodGroup?: string;
  doctor?: Contact;
  emergencyContacts: Contact[];
  /** Notes pour la fiche d'urgence (texte libre). */
  emergencyNotes?: string;
  createdAt: string;
  updatedAt: string;
}

// --- Médias -----------------------------------------------------------------

export interface MediaRef {
  id: string;
  childId: string;
  section: Section;
  mime: string;
  width?: number;
  height?: number;
  createdAt: string;
}

// --- Rappels (calculés, jamais stockés) -------------------------------------

export interface Upcoming {
  id: string;
  kind: 'appointment' | 'vaccine-step' | 'exam';
  title: string;
  /** Date prévue AAAA-MM-JJ (ou AAAA-MM-JJTHH:mm pour un rendez-vous). */
  date: string;
  /** Référence de l'entrée ou de l'étape du référentiel. */
  refId: string;
}
