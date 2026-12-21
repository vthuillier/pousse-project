import { describe, expect, it } from 'vitest';
import { appointmentEvent, toIcs } from './agenda';

describe('agenda', () => {
  const p = { title: 'Pédiatre', dateTime: '2027-01-05T10:30', professional: 'Dr Martin', place: '12 rue des Lilas, Lyon', status: 'planned' as const, note: 'fièvre depuis lundi' };

  it('événement : prénom dans le titre, une heure, sans la note libre', () => {
    const e = appointmentEvent(p, 'Léa');
    expect(e.title).toBe('Pédiatre (Léa)');
    expect(new Date(e.begin)).toEqual(new Date(2027, 0, 5, 10, 30));
    expect(e.end - e.begin).toBe(3600_000);
    expect(e.place).toBe('12 rue des Lilas, Lyon');
    expect(e.notes).toBe('Dr Martin\nAjouté depuis Pousse');
    expect(JSON.stringify(e)).not.toContain('fièvre');
  });

  it('fichier .ics valide et échappé', () => {
    const ics = toIcs({ title: 'A; B, C', begin: Date.UTC(2027, 0, 5, 9, 30), end: Date.UTC(2027, 0, 5, 10, 30), place: 'Lyon', notes: 'l1\nl2' }, 'u1', Date.UTC(2026, 11, 21));
    expect(ics).toContain('DTSTART:20270105T093000Z\r\n');
    expect(ics).toContain('SUMMARY:A\\; B\\, C\r\n');
    expect(ics).toContain('DESCRIPTION:l1\\nl2\r\n');
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
  });
});
