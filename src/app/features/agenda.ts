// « Ajouter à mon agenda » : un rendez-vous du carnet copié dans l'agenda du téléphone (Google Agenda ou
// autre), à la demande, après validation par la personne. Une fois copié, il n'est plus chiffré : l'écran le dit.
// Android : écran de création d'événement de l'agenda (plugin natif Agenda). Ailleurs : fichier .ics.
import { registerPlugin } from '@capacitor/core';
import type { AppointmentPayload } from '../core/model';
import { parseDateTime } from './health-logic';

export interface AgendaEvent {
  title: string;
  /** Millisecondes depuis l'époque. */
  begin: number;
  end: number;
  place?: string;
  notes?: string;
}

interface AgendaPlugin {
  add(event: AgendaEvent): Promise<void>;
}

/** Durée par défaut d'un rendez-vous : modifiable dans l'agenda avant d'enregistrer. */
const DUREE_MS = 60 * 60 * 1000;

export function appointmentEvent(p: AppointmentPayload, firstName: string): AgendaEvent {
  const begin = parseDateTime(p.dateTime).getTime();
  // Pas la note libre : elle peut contenir des informations de santé que la famille n'a pas choisi de copier.
  const notes = [p.professional, 'Ajouté depuis Pousse'].filter(Boolean).join('\n');
  return { title: `${p.title} (${firstName})`, begin, end: begin + DUREE_MS, place: p.place || undefined, notes };
}

const pad = (n: number) => String(n).padStart(2, '0');
const icsDate = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
};
/** Échappement RFC 5545 (texte). */
const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Fichier iCalendar (RFC 5545) d'un seul événement. */
export function toIcs(e: AgendaEvent, uid: string, now = Date.now()): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Pousse//Carnet//FR',
    'BEGIN:VEVENT',
    `UID:${uid}@pousse`,
    `DTSTAMP:${icsDate(now)}`,
    `DTSTART:${icsDate(e.begin)}`,
    `DTEND:${icsDate(e.end)}`,
    `SUMMARY:${icsText(e.title)}`,
    ...(e.place ? [`LOCATION:${icsText(e.place)}`] : []),
    ...(e.notes ? [`DESCRIPTION:${icsText(e.notes)}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}

export const Agenda = registerPlugin<AgendaPlugin>('Agenda', {
  web: () => ({
    add: async (e: AgendaEvent) => {
      const blob = new Blob([toIcs(e, crypto.randomUUID())], { type: 'text/calendar;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'rendez-vous.ics';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    },
  }),
});
