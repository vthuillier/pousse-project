// Logique pure de la brique santé : dates, statuts vaccinaux, échéances, plan de rappels.
// Sans dépendance Angular, pour être testée directement. Les âges utilisés ici sont toujours
// les âges RÉELS (vaccins, examens) ; l'âge corrigé ne sert qu'aux courbes de croissance.
import { AppointmentPayload, ContentType, Entry, Upcoming } from '../core/model';
import { ExamSchedule, ExamStep, PregnancySchedule, PregnancyStep, VaccineCalendar, VaccineStep } from '../referentiels/types';

// --- Dates (locales, format ISO AAAA-MM-JJ) ---------------------------------

const pad = (n: number) => String(n).padStart(2, '0');

/** Analyse 'AAAA-MM-JJ', 'AAAA-MM' ou 'AAAA' (avec heure facultative) en date locale à midi. */
export function parseDate(iso: string): Date {
  const [y, m = '1', d = '1'] = iso.slice(0, 10).split('-');
  return new Date(Number(y), Number(m) - 1, Number(d), 12, 0, 0, 0);
}

export function toIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayIso(now: Date = new Date()): string {
  return toIso(now);
}

/** Ajoute des mois en gardant le jour si possible (31 janvier + 1 mois = 28 ou 29 février). */
export function addMonths(iso: string, months: number): string {
  const d = parseDate(iso);
  const day = d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1, 12);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, last));
  return toIso(target);
}

export function addDays(iso: string, days: number): string {
  const d = parseDate(iso);
  d.setDate(d.getDate() + days);
  return toIso(d);
}

export function daysBetween(fromIso: string, toIsoDate: string): number {
  return Math.round((parseDate(toIsoDate).getTime() - parseDate(fromIso).getTime()) / 86_400_000);
}

/** Âge réel en mois entiers à la date donnée. */
export function ageInMonths(birthDate: string, on: string): number {
  const b = parseDate(birthDate);
  const d = parseDate(on);
  let months = (d.getFullYear() - b.getFullYear()) * 12 + (d.getMonth() - b.getMonth());
  if (d.getDate() < b.getDate()) months -= 1;
  return Math.max(0, months);
}

const MONTHS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** « 12 janvier 2027 ». Précision mois ou année acceptée. */
export function formatDateLong(iso: string): string {
  const parts = iso.slice(0, 10).split('-');
  const y = parts[0];
  if (parts.length === 1) return y;
  const month = MONTHS_LONG[Number(parts[1]) - 1];
  if (parts.length === 2) return `${month} ${y}`;
  const day = Number(parts[2]);
  return `${day === 1 ? '1er' : day} ${month} ${y}`;
}

/** « 9 déc. 2026 ». */
export function formatDateShort(iso: string): string {
  const parts = iso.slice(0, 10).split('-');
  if (parts.length === 1) return parts[0];
  const month = MONTHS_SHORT[Number(parts[1]) - 1];
  if (parts.length === 2) return `${month} ${parts[0]}`;
  return `${Number(parts[2])} ${month} ${parts[0]}`;
}

/** « 10 h 30 » à partir de 'AAAA-MM-JJTHH:mm'. */
export function formatTime(dateTime: string): string {
  const t = dateTime.slice(11, 16);
  if (t.length < 5) return '';
  const [h, m] = t.split(':');
  return m === '00' ? `${Number(h)} h` : `${Number(h)} h ${m}`;
}

/** Entrées d'un type donné, typées. */
export function ofType<T extends ContentType>(entries: Entry[], type: T): Entry<T>[] {
  return entries.filter((e) => e.type === type) as Entry<T>[];
}

// --- Vaccins ------------------------------------------------------------------

/** fait = au moins une entrée liée à l'étape ; prévu = pas encore enregistrée et à faire maintenant ou
 * déjà passée selon l'âge réel (sans jugement) ; à venir = plus tard. */
export type VaccineStatus = 'done' | 'planned' | 'upcoming';

export interface VaccineStepView {
  step: VaccineStep;
  status: VaccineStatus;
  /** Date indicative AAAA-MM-JJ : naissance + âge cible (âge réel). */
  dueDate: string;
  /** Entrées de l'enregistrement de cette étape. */
  entries: Entry<'vaccine'>[];
  /** Date de la dernière dose enregistrée pour cette étape. */
  doneOn?: string;
}

export function vaccineSteps(calendar: VaccineCalendar, birthDate: string, entries: Entry[], today: string): VaccineStepView[] {
  const vaccines = entries.filter((e): e is Entry<'vaccine'> => e.type === 'vaccine');
  const sorted = [...calendar.steps].sort((a, b) => a.ageMonths - b.ageMonths);
  let nextAssigned = false;
  return sorted.map((step) => {
    const linked = vaccines.filter((v) => v.payload.stepId === step.id);
    const dueDate = addMonths(birthDate, step.ageMonths);
    if (linked.length > 0) {
      const doneOn = linked.map((v) => v.occurredAt).sort().at(-1);
      return { step, status: 'done', dueDate, entries: linked, doneOn };
    }
    let status: VaccineStatus = 'upcoming';
    if (!nextAssigned || dueDate <= today) {
      status = 'planned';
      nextAssigned = true;
    }
    return { step, status, dueDate, entries: linked };
  });
}

export interface VaccineSummary {
  done: number;
  total: number;
  next?: VaccineStepView;
}

export function vaccineSummary(views: VaccineStepView[]): VaccineSummary {
  return {
    done: views.filter((v) => v.status === 'done').length,
    total: views.length,
    next: views.find((v) => v.status !== 'done'),
  };
}

// --- Examens obligatoires -------------------------------------------------------

export interface ExamView {
  exam: ExamStep;
  dueDate: string;
  done: boolean;
  doneOn?: string;
}

export function examViews(schedule: ExamSchedule, birthDate: string, entries: Entry[]): ExamView[] {
  const exams = entries.filter((e): e is Entry<'exam'> => e.type === 'exam');
  return [...schedule.exams]
    .sort((a, b) => a.ageDays - b.ageDays)
    .map((exam) => {
      const linked = exams.filter((e) => e.payload.examId === exam.id);
      return {
        exam,
        dueDate: addDays(birthDate, exam.ageDays),
        done: linked.length > 0,
        doneOn: linked.map((e) => e.occurredAt).sort().at(-1),
      };
    });
}

// --- Grossesse -------------------------------------------------------------------

/** Mois de grossesse en cours (1 = premier mois), en mois civils depuis la date de début. */
export function pregnancyMonth(pregnancyStart: string, today: string): number {
  return ageInMonths(pregnancyStart, today) + 1;
}

/** Part du temps écoulé entre le début de grossesse et la date prévue, entre 0 et 1. */
export function pregnancyProgress(pregnancyStart: string, dueDate: string, today: string): number {
  const total = daysBetween(pregnancyStart, dueDate);
  if (total <= 0) return 1;
  return Math.min(1, Math.max(0, daysBetween(pregnancyStart, today) / total));
}

/** done = marqué fait ; now = période en cours ; upcoming = plus tard ; past = période passée sans être marqué. */
export type PregnancyStatus = 'done' | 'now' | 'upcoming' | 'past';

export interface PregnancyStepView {
  step: PregnancyStep;
  /** Premier jour de la période (début du mois `fromMonth`). */
  from: string;
  /** Dernier jour de la période (veille du mois suivant `toMonth`). */
  to: string;
  status: PregnancyStatus;
  doneOn?: string;
  entryId?: string;
}

export function pregnancyViews(schedule: PregnancySchedule, pregnancyStart: string, entries: Entry[], today: string): PregnancyStepView[] {
  const exams = entries.filter((e): e is Entry<'exam'> => e.type === 'exam');
  return [...schedule.steps]
    .sort((a, b) => a.fromMonth - b.fromMonth || a.toMonth - b.toMonth)
    .map((step) => {
      const from = addMonths(pregnancyStart, step.fromMonth - 1);
      const to = addDays(addMonths(pregnancyStart, step.toMonth), -1);
      const linked = exams.filter((e) => e.payload.examId === step.id).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
      const last = linked.at(-1);
      if (last) return { step, from, to, status: 'done' as const, doneOn: last.occurredAt, entryId: last.id };
      const status: PregnancyStatus = to < today ? 'past' : from <= today ? 'now' : 'upcoming';
      return { step, from, to, status };
    });
}

// --- Échéances à venir -----------------------------------------------------------

export interface UpcomingInput {
  birthDate: string;
  entries: Entry[];
  calendar: VaccineCalendar | null;
  exams: ExamSchedule | null;
  /** Bébé attendu : les étapes de grossesse remplacent vaccins et examens de l'enfant. */
  pregnancy?: { start: string; schedule: PregnancySchedule | null } | null;
  /** AAAA-MM-JJ */
  today: string;
  /** 'AAAA-MM-JJTHH:mm' */
  nowLocal: string;
  /** Nombre maximal d'étapes vaccinales et d'examens listés. */
  maxPerKind?: number;
}

export function computeUpcoming(input: UpcomingInput): Upcoming[] {
  const max = input.maxPerKind ?? 2;
  const out: Upcoming[] = [];

  for (const e of input.entries) {
    if (e.type !== 'appointment') continue;
    const p = e.payload as AppointmentPayload;
    if (p.status !== 'planned') continue;
    const dt = p.dateTime || `${e.occurredAt}T00:00`;
    if (dt < input.nowLocal) continue;
    out.push({ id: `appt:${e.id}`, kind: 'appointment', title: p.title, date: dt, refId: e.id });
  }

  if (input.pregnancy) {
    const { start, schedule } = input.pregnancy;
    if (schedule && schedule.meta.status !== 'manquant') {
      pregnancyViews(schedule, start, input.entries, input.today)
        .filter((v) => v.status === 'now' || v.status === 'upcoming')
        .slice(0, max)
        .forEach((v) =>
          out.push({
            id: `preg:${v.step.id}`,
            kind: 'pregnancy-step',
            title: v.step.label,
            date: v.status === 'now' ? input.today : v.from,
            until: v.status === 'now' ? v.to : undefined,
            refId: v.step.id,
          }),
        );
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }

  if (input.calendar && input.calendar.meta.status !== 'manquant') {
    vaccineSteps(input.calendar, input.birthDate, input.entries, input.today)
      .filter((v) => v.status !== 'done' && v.dueDate >= input.today)
      .slice(0, max)
      .forEach((v) =>
        out.push({ id: `vax:${v.step.id}`, kind: 'vaccine-step', title: `Vaccins · ${v.step.ageLabel}`, date: v.dueDate, refId: v.step.id }),
      );
  }

  if (input.exams && input.exams.meta.status !== 'manquant') {
    examViews(input.exams, input.birthDate, input.entries)
      .filter((v) => !v.done && v.dueDate >= input.today)
      .slice(0, max)
      .forEach((v) => out.push({ id: `exam:${v.exam.id}`, kind: 'exam', title: v.exam.label, date: v.dueDate, refId: v.exam.id }));
  }

  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// --- Plan de rappels ---------------------------------------------------------------

export interface PlannedNotification {
  /** Entier 32 bits stable, dérivé de l'identifiant de l'échéance. */
  id: number;
  at: Date;
  title: string;
  body: string;
}

/** FNV-1a 32 bits ramené dans [1, 2^31 - 1] : identifiant stable pour Android et iOS. */
export function stableId(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 2_147_483_646) + 1;
}

const NOTIF_TITLE = 'Rappel Pousse';
const LEAD_HOUR = 9;

/** Réglages des rappels, propres à ce téléphone (jamais synchronisés). */
export interface ReminderPrefs {
  /** Jours d'avance pour les étapes du calendrier (vaccins, examens, grossesse) ; 0 = le jour même. */
  leadDays: 0 | 1 | 3 | 7;
  appointments: boolean;
  vaccines: boolean;
  exams: boolean;
  pregnancy: boolean;
}

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = { leadDays: 7, appointments: true, vaccines: true, exams: true, pregnancy: true };

/** Ce qu'il faut pour planifier les rappels d'un enfant. */
export interface ChildReminders {
  childId: string;
  firstName: string;
  entries: Entry[];
  upcoming: Upcoming[];
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Texte sans donnée médicale : le prénom et le moment du rendez-vous, jamais son objet. */
export function appointmentBody(appointment: Date, notifyAt: Date, firstName?: string): string {
  const time = formatTime(`${toIso(appointment)}T${pad(appointment.getHours())}:${pad(appointment.getMinutes())}`);
  const tomorrow = new Date(notifyAt.getFullYear(), notifyAt.getMonth(), notifyAt.getDate() + 1);
  const who = firstName ? `Rendez-vous de ${firstName}` : 'Rendez-vous';
  if (sameDay(appointment, notifyAt)) return `${who} aujourd'hui à ${time}.`;
  if (sameDay(appointment, tomorrow)) return `${who} demain à ${time}.`;
  return `${who} le ${formatDateLong(toIso(appointment))} à ${time}.`;
}

function leadText(days: number): string {
  return days === 0 ? "aujourd'hui" : days === 1 ? 'demain' : `dans ${days} jours`;
}

/** Texte d'une ou plusieurs échéances du calendrier, sans dire lesquelles. */
export function stepsBody(count: number, leadDays: number, firstName?: string): string {
  const carnet = firstName ? `du carnet de ${firstName}` : 'du carnet';
  return count === 1
    ? `Un rappel ${carnet} est prévu ${leadText(leadDays)}. Ouvrez Pousse pour le voir.`
    : `${count} rappels ${carnet} sont prévus ${leadText(leadDays)}. Ouvrez Pousse pour les voir.`;
}

const KIND_PREF: Record<Exclude<Upcoming['kind'], 'appointment'>, keyof ReminderPrefs> = {
  'vaccine-step': 'vaccines',
  exam: 'exams',
  'pregnancy-step': 'pregnancy',
};

/**
 * Rappels de toute la famille : une notification par rendez-vous planifié (selon `reminderMinutesBefore`)
 * et une par enfant et par jour pour les étapes du calendrier, `leadDays` jours avant, à 9 h.
 * Les dates passées sont ignorées ; au plus `maxCount` notifications, les plus proches d'abord.
 */
export function planNotifications(children: ChildReminders[], now: Date, prefs: ReminderPrefs = DEFAULT_REMINDER_PREFS, maxCount = 60): PlannedNotification[] {
  const out: PlannedNotification[] = [];
  const named = children.length > 1;

  for (const child of children) {
    const name = named ? child.firstName : undefined;
    if (prefs.appointments) {
      for (const e of child.entries) {
        if (e.type !== 'appointment') continue;
        const p = e.payload as AppointmentPayload;
        if (p.status !== 'planned' || p.reminderMinutesBefore == null || !p.dateTime) continue;
        const appt = parseDateTime(p.dateTime);
        const at = new Date(appt.getTime() - p.reminderMinutesBefore * 60_000);
        if (at.getTime() <= now.getTime()) continue;
        out.push({ id: stableId(`appt:${e.id}`), at, title: NOTIF_TITLE, body: appointmentBody(appt, at, name) });
      }
    }

    // Une seule notification par jour et par enfant, même si plusieurs étapes tombent ensemble.
    const parJour = new Map<number, string[]>();
    for (const u of child.upcoming) {
      if (u.kind === 'appointment' || !prefs[KIND_PREF[u.kind]]) continue;
      const day = parseDate(addDays(u.date.slice(0, 10), -prefs.leadDays));
      day.setHours(LEAD_HOUR, 0, 0, 0);
      if (day.getTime() <= now.getTime()) continue;
      parJour.set(day.getTime(), [...(parJour.get(day.getTime()) ?? []), u.id]);
    }
    for (const [time, ids] of parJour) {
      out.push({ id: stableId(`${child.childId}:${ids.join('+')}`), at: new Date(time), title: NOTIF_TITLE, body: stepsBody(ids.length, prefs.leadDays, name) });
    }
  }

  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, maxCount);
}

export function parseDateTime(dateTime: string): Date {
  const [d, t = '00:00'] = dateTime.split('T');
  const [y, m, day] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  return new Date(y, m - 1, day, h, mi || 0, 0, 0);
}

export function localDateTime(now: Date = new Date()): string {
  return `${toIso(now)}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}
