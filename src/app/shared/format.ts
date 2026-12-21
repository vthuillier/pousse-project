// Utilitaires de formatage et de saisie en français (partagés entre les écrans).
//
// API :
//  - parseDecimal('8,7') -> 8.7 ; null si invalide (virgule ou point acceptés, espaces ignorés)
//  - formatDecimal(8.6, 1) -> '8,6' (sans zéros inutiles)
//  - todayIso(now?) -> 'AAAA-MM-JJ' (date locale)
//  - formatDateFr('2026-12-09') -> '9 déc.' (année ajoutée si différente de l'année courante, ou si withYear)
//    formatDateFr('2026-12', 'month') -> 'décembre 2026' ; formatDateFr('2026', 'year') -> '2026'
//  - formatDateTimeFr('2027-01-08T10:30') -> 'Jeudi 8 janvier · 10 h 30'
//  - formatAge('2026-02-12', '2026-12-21') -> '10 mois' ; ageParts() pour le détail
//  - relativeFromToday('2027-01-11', '2026-12-21') -> 'Dans 3 semaines'
//  - monthKey('2026-12-09') -> '2026-12' ; monthTitle('2026-12') -> 'Décembre 2026'
//  - addMinutesLocal(...) non fourni : voir les services de rappels.
import type { Precision } from '../core/model';

/** Accepte « 8,7 », « 8.7 », « 73 », « 8, 7 ». Renvoie null si vide ou invalide. */
export function parseDecimal(input: string | null | undefined): number | null {
  if (input == null) return null;
  const s = input.replace(/\s+/g, '').replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function formatDecimal(n: number, maxDigits = 1): string {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: maxDigits, useGrouping: false }).format(n);
}

function pad(n: number, w = 2): string {
  return String(n).padStart(w, '0');
}

export function todayIso(now: Date = new Date()): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function nowTimeLocal(now: Date = new Date()): string {
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export interface YMD {
  y: number;
  m: number; // 1-12, 0 si absent
  d: number; // 1-31, 0 si absent
}

export function parseIso(iso: string): YMD {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return { y: Number(y), m: m ? Number(m) : 0, d: d ? Number(d) : 0 };
}

/** Date locale (midi) pour éviter les décalages d'heure d'été. */
function toDate(iso: string): Date {
  const { y, m, d } = parseIso(iso);
  return new Date(y, (m || 1) - 1, d || 1, 12);
}

const MONTH_SHORT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const MONTH_SHORT_Y = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const MONTH_LONG_Y = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
const DAY_LONG = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const DAY_LONG_Y = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

export function formatDateFr(iso: string, precision: Precision = 'day', opts: { withYear?: boolean; now?: Date } = {}): string {
  if (!iso) return '';
  const now = opts.now ?? new Date();
  const { y } = parseIso(iso);
  if (precision === 'year') return String(y);
  if (precision === 'month') return MONTH_LONG_Y.format(toDate(iso));
  const showYear = opts.withYear || y !== now.getFullYear();
  return (showYear ? MONTH_SHORT_Y : MONTH_SHORT).format(toDate(iso));
}

export function formatDateLongFr(iso: string, withYear = true): string {
  return (withYear ? DAY_LONG_Y : DAY_LONG).format(toDate(iso));
}

/** « Jeudi 8 janvier · 10 h 30 » (l'année est ajoutée si différente de l'année courante). */
export function formatDateTimeFr(dateTime: string, now: Date = new Date()): string {
  const [date, time] = dateTime.split('T');
  const { y } = parseIso(date);
  const day = cap(DAY_LONG.format(toDate(date)) + (y !== now.getFullYear() ? ` ${y}` : ''));
  if (!time) return day;
  const [h, m] = time.split(':');
  return `${day} · ${Number(h)} h${m && Number(m) ? ' ' + m : ''}`;
}

export function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function monthTitle(key: string): string {
  return cap(MONTH_LONG_Y.format(toDate(key)));
}

export interface AgeParts {
  years: number;
  months: number; // mois restants après les années
  totalMonths: number;
  days: number; // jours restants après les mois
  totalDays: number;
}

/** Âge entre deux dates 'AAAA-MM-JJ' (calendaire). Si `at` précède la naissance, tout vaut 0. */
export function ageParts(birth: string, at: string): AgeParts {
  const b = parseIso(birth);
  const a = parseIso(at);
  const totalDays = Math.max(0, Math.round((toDate(at).getTime() - toDate(birth).getTime()) / 86_400_000));
  let months = (a.y - b.y) * 12 + (a.m - b.m);
  let rem = a.d - b.d;
  if (rem < 0) {
    months -= 1;
    const prevMonthDays = new Date(a.y, a.m - 1, 0).getDate();
    rem += prevMonthDays;
  }
  if (months < 0) return { years: 0, months: 0, totalMonths: 0, days: 0, totalDays };
  return { years: Math.floor(months / 12), months: months % 12, totalMonths: months, days: rem, totalDays };
}

/** « 5 jours », « 3 semaines », « 10 mois », « 2 ans et 3 mois », « 4 ans ». */
export function formatAge(birth: string, at: string = todayIso()): string {
  const p = ageParts(birth, at);
  if (p.totalMonths < 1) {
    if (p.totalDays < 1) return 'Né aujourd’hui';
    if (p.totalDays < 14) return `${p.totalDays} jour${p.totalDays > 1 ? 's' : ''}`;
    return `${Math.floor(p.totalDays / 7)} semaines`;
  }
  if (p.totalMonths < 24) return `${p.totalMonths} mois`;
  if (p.months === 0) return `${p.years} ans`;
  return `${p.years} ans et ${p.months} mois`;
}

/** Libellé relatif neutre : « Aujourd’hui », « Demain », « Dans 3 semaines », « Il y a 2 jours ». */
export function relativeFromToday(dateIso: string, today: string = todayIso()): string {
  const diff = Math.round((toDate(dateIso.slice(0, 10)).getTime() - toDate(today).getTime()) / 86_400_000);
  if (diff === 0) return 'Aujourd’hui';
  if (diff === 1) return 'Demain';
  if (diff === -1) return 'Hier';
  if (diff > 0) {
    if (diff < 14) return `Dans ${diff} jours`;
    if (diff < 60) return `Dans ${Math.round(diff / 7)} semaines`;
    return `Dans ${Math.round(diff / 30.4)} mois`;
  }
  const n = -diff;
  if (n < 14) return `Il y a ${n} jours`;
  if (n < 60) return `Il y a ${Math.round(n / 7)} semaines`;
  return `Il y a ${Math.round(n / 30.4)} mois`;
}

/** Normalise une saisie de date approximative en 'AAAA-MM-JJ' / 'AAAA-MM' / 'AAAA'. */
export function isoForPrecision(iso: string, precision: Precision): string {
  return precision === 'day' ? iso.slice(0, 10) : precision === 'month' ? iso.slice(0, 7) : iso.slice(0, 4);
}

/** « 5e mois de grossesse » ou « Âge : 21 mois » selon que l'enfant est né ou attendu. */
export function childSubtitle(child: { birthDate: string; expected?: { pregnancyStart: string } }, today: string = todayIso()): string {
  if (child.expected) {
    const s = parseIso(child.expected.pregnancyStart);
    const t = parseIso(today);
    let months = (t.y - s.y) * 12 + (t.m - s.m);
    if (t.d < s.d) months -= 1;
    const month = Math.min(9, Math.max(0, months) + 1);
    return `${month === 1 ? '1er' : `${month}e`} mois de grossesse`;
  }
  return formatAge(child.birthDate, today);
}
