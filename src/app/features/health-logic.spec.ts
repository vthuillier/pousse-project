import { describe, expect, it } from 'vitest';
import { Entry, Upcoming } from '../core/model';
import { ExamSchedule, PregnancySchedule, ReferentialMeta, VaccineCalendar } from '../referentiels/types';
import {
  DEFAULT_REMINDER_PREFS, addMonths, ageInMonths, appointmentBody, computeUpcoming, examViews, formatDateLong, formatTime, planNotifications, stableId,
  pregnancyMonth, pregnancyProgress, pregnancyViews, vaccineSteps, vaccineSummary,
} from './health-logic';

const meta = (status: ReferentialMeta['status'] = 'relu'): ReferentialMeta => ({
  id: 'x', version: 'test', publishedAt: null, transcribedAt: null, reviewedBy: null, status, source: { title: 't', publisher: 'p', url: 'u' },
});

const calendar: VaccineCalendar = {
  meta: meta(),
  steps: [
    { id: 's2', ageLabel: '2 mois', ageMonths: 2, vaccines: [{ name: 'A', mandatory: true }] },
    { id: 's4', ageLabel: '4 mois', ageMonths: 4, vaccines: [{ name: 'B', mandatory: true }] },
    { id: 's11', ageLabel: '11 mois', ageMonths: 11, vaccines: [{ name: 'C', mandatory: true }] },
    { id: 's12', ageLabel: '12 mois', ageMonths: 12, vaccines: [{ name: 'D', mandatory: false }] },
  ],
};
const exams: ExamSchedule = {
  meta: meta(),
  exams: [
    { id: 'e8j', label: 'Examen du 8e jour', ageLabel: '8 jours', ageDays: 8 },
    { id: 'e1m', label: 'Examen du 1er mois', ageLabel: '1 mois', ageDays: 30 },
  ],
};

function entry(partial: Partial<Entry> & { type: Entry['type']; payload: unknown; occurredAt: string }): Entry {
  return { id: partial.id ?? Math.random().toString(36).slice(2), childId: 'c', occurredPrecision: 'day', recordedAt: '2026-01-01T00:00:00Z', authorId: 'a', section: 'health', corrected: false, ...partial } as Entry;
}

describe('dates', () => {
  it('ajoute des mois en gardant la fin de mois', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-02-12', 11)).toBe('2027-01-12');
    expect(addMonths('2026-12-21', 2)).toBe('2027-02-21');
  });
  it("calcule l'âge réel en mois entiers", () => {
    expect(ageInMonths('2026-02-12', '2026-12-21')).toBe(10);
    expect(ageInMonths('2026-02-12', '2026-12-11')).toBe(9);
  });
  it('formate en français', () => {
    expect(formatDateLong('2027-01-12')).toBe('12 janvier 2027');
    expect(formatDateLong('2027-03-01')).toBe('1er mars 2027');
    expect(formatTime('2027-01-08T10:30')).toBe('10 h 30');
    expect(formatTime('2027-01-08T09:00')).toBe('9 h');
  });
});

describe('statuts vaccinaux (âge réel)', () => {
  const birth = '2026-02-12';
  it('fait / prévu / à venir', () => {
    const entries = [
      entry({ type: 'vaccine', occurredAt: '2026-04-14', payload: { stepId: 's2', name: 'A' } }),
      entry({ type: 'vaccine', occurredAt: '2026-06-15', payload: { stepId: 's4', name: 'B' } }),
    ];
    const v = vaccineSteps(calendar, birth, entries, '2026-12-21');
    expect(v.map((x) => x.status)).toEqual(['done', 'done', 'planned', 'upcoming']);
    expect(v[2].dueDate).toBe('2027-01-12');
    expect(v[0].doneOn).toBe('2026-04-14');
    expect(vaccineSummary(v)).toMatchObject({ done: 2, total: 4 });
    expect(vaccineSummary(v).next?.step.id).toBe('s11');
  });
  it('plusieurs étapes non enregistrées dont la date est passée restent « prévues », sans jugement', () => {
    const v = vaccineSteps(calendar, birth, [], '2027-03-01');
    expect(v.map((x) => x.status)).toEqual(['planned', 'planned', 'planned', 'planned']);
  });
  it("sans entrée, seule la première étape future est prévue", () => {
    const v = vaccineSteps(calendar, '2026-12-01', [], '2026-12-21');
    expect(v.map((x) => x.status)).toEqual(['planned', 'upcoming', 'upcoming', 'upcoming']);
  });
  it("n'utilise pas l'âge corrigé : la date dépend uniquement de la naissance", () => {
    expect(vaccineSteps(calendar, birth, [], '2026-12-21')[0].dueDate).toBe('2026-04-12');
  });
  it('trie les étapes par âge', () => {
    const shuffled: VaccineCalendar = { meta: meta(), steps: [...calendar.steps].reverse() };
    expect(vaccineSteps(shuffled, birth, [], '2026-12-21').map((x) => x.step.id)).toEqual(['s2', 's4', 's11', 's12']);
  });
});

describe('examens', () => {
  it('date cible = naissance + jours, fait si une entrée porte son examId', () => {
    const v = examViews(exams, '2026-02-12', [entry({ type: 'exam', occurredAt: '2026-02-20', payload: { examId: 'e8j', title: 'x' } })]);
    expect(v[0]).toMatchObject({ dueDate: '2026-02-20', done: true });
    expect(v[1]).toMatchObject({ dueDate: '2026-03-14', done: false });
  });
});

describe('échéances à venir', () => {
  const appt = (id: string, dateTime: string, status: 'planned' | 'done' | 'cancelled' = 'planned', reminder: number | null = 60) =>
    entry({ id, type: 'appointment', occurredAt: dateTime.slice(0, 10), payload: { title: 'RDV', dateTime, status, reminderMinutesBefore: reminder } });

  it('trie par date, ignore les rendez-vous faits, annulés ou passés', () => {
    const entries = [appt('b', '2027-01-20T10:00'), appt('a', '2026-12-30T09:00'), appt('c', '2026-12-01T09:00'), appt('d', '2027-01-02T09:00', 'done'), appt('e', '2027-01-03T09:00', 'cancelled')];
    const out = computeUpcoming({ birthDate: '2026-02-12', entries, calendar: null, exams: null, today: '2026-12-21', nowLocal: '2026-12-21T12:00' });
    expect(out.map((u) => u.refId)).toEqual(['a', 'b']);
  });
  it('ajoute les prochaines étapes vaccinales et examens non faits', () => {
    const out = computeUpcoming({ birthDate: '2026-12-01', entries: [], calendar, exams, today: '2026-12-21', nowLocal: '2026-12-21T12:00' });
    expect(out.filter((u) => u.kind === 'vaccine-step').map((u) => u.refId)).toEqual(['s2', 's4']);
    expect(out.filter((u) => u.kind === 'exam').map((u) => u.refId)).toEqual(['e1m']);
    expect([...out].map((u) => u.date)).toEqual([...out].map((u) => u.date).sort());
  });
  it('ignore un référentiel manquant, sans rien inventer', () => {
    const out = computeUpcoming({ birthDate: '2026-12-01', entries: [], calendar: { meta: meta('manquant'), steps: [] }, exams: { meta: meta('manquant'), exams: [] }, today: '2026-12-21', nowLocal: '2026-12-21T12:00' });
    expect(out).toEqual([]);
  });
});

describe('rappels', () => {
  const now = new Date(2026, 11, 21, 12, 0);
  const one = (entries: Entry[], upcoming: Upcoming[]) => [{ childId: 'c', firstName: 'Léa', entries, upcoming }];
  it('rendez-vous : une notification passée (veille à 10 h 30 < maintenant) est ignorée', () => {
    const e = entry({ id: 'r1', type: 'appointment', occurredAt: '2026-12-22', payload: { title: 'Pédiatre', dateTime: '2026-12-22T10:30', status: 'planned', reminderMinutesBefore: 24 * 60 } });
    expect(planNotifications(one([e], []), now)).toEqual([]);
  });
  it('rendez-vous : notification selon reminderMinutesBefore, texte sans donnée médicale', () => {
    const e = entry({ id: 'r2', type: 'appointment', occurredAt: '2026-12-22', payload: { title: 'Pédiatre', dateTime: '2026-12-22T10:30', status: 'planned', reminderMinutesBefore: 60 } });
    const plan = planNotifications(one([e], []), now);
    expect(plan).toHaveLength(1);
    expect(plan[0].at).toEqual(new Date(2026, 11, 22, 9, 30));
    expect(plan[0].body).toBe("Rendez-vous aujourd'hui à 10 h 30.");
    expect(plan[0].body).not.toContain('Pédiatre');
    expect(appointmentBody(new Date(2026, 11, 22, 10, 30), new Date(2026, 11, 21, 18, 0))).toBe('Rendez-vous demain à 10 h 30.');
  });
  it('pas de rappel si null, annulé ou passé', () => {
    const mk = (id: string, status: 'planned' | 'cancelled', reminder: number | null, dt: string) =>
      entry({ id, type: 'appointment', occurredAt: dt.slice(0, 10), payload: { title: 't', dateTime: dt, status, reminderMinutesBefore: reminder } });
    expect(planNotifications(one([mk('a', 'planned', null, '2027-01-05T10:00'), mk('b', 'cancelled', 60, '2027-01-05T10:00'), mk('c', 'planned', 60, '2026-12-01T10:00')], []), now)).toEqual([]);
  });
  it('étapes et examens : 7 jours avant, à 9 h', () => {
    const plan = planNotifications(one([], [{ id: 'vax:s11', kind: 'vaccine-step', title: 'x', date: '2027-01-12', refId: 's11' }, { id: 'exam:e1', kind: 'exam', title: 'y', date: '2026-12-23', refId: 'e1' }]), now);
    expect(plan).toHaveLength(1);
    expect(plan[0].at).toEqual(new Date(2027, 0, 5, 9, 0));
    expect(plan[0].body).not.toMatch(/vaccin/i);
  });
  it('plusieurs échéances le même jour : une seule notification', () => {
    const plan = planNotifications(
      one([], [
        { id: 'vax:s4', kind: 'vaccine-step', title: 'x', date: '2027-01-12', refId: 's4' },
        { id: 'exam:e4', kind: 'exam', title: 'y', date: '2027-01-12', refId: 'e4' },
        { id: 'exam:e5', kind: 'exam', title: 'z', date: '2027-02-12', refId: 'e5' },
      ]),
      now,
    );
    expect(plan).toHaveLength(2);
    expect(plan[0].body).toBe('2 rappels du carnet sont prévus dans 7 jours. Ouvrez Pousse pour les voir.');
    expect(plan[1].body).toBe('Un rappel du carnet est prévu dans 7 jours. Ouvrez Pousse pour le voir.');
  });
  it('plusieurs enfants : rappels de chacun, prénom dans le texte, objet jamais', () => {
    const appt = entry({ id: 'r9', type: 'appointment', occurredAt: '2027-01-05', payload: { title: 'Pédiatre', dateTime: '2027-01-05T10:00', status: 'planned', reminderMinutesBefore: 24 * 60 } });
    const plan = planNotifications(
      [
        { childId: 'a', firstName: 'Léa', entries: [appt], upcoming: [] },
        { childId: 'b', firstName: 'Tom', entries: [], upcoming: [{ id: 'vax:s2', kind: 'vaccine-step', title: 'Vaccins · 2 mois', date: '2027-01-12', refId: 's2' }] },
      ],
      now,
    );
    expect(plan.map((p) => p.body)).toEqual([
      'Rendez-vous de Léa demain à 10 h.',
      'Un rappel du carnet de Tom est prévu dans 7 jours. Ouvrez Pousse pour le voir.',
    ]);
    expect(plan.map((p) => p.body).join(' ')).not.toMatch(/Pédiatre|vaccin/i);
  });
  it('réglages : délai choisi et types coupés', () => {
    const up: Upcoming[] = [
      { id: 'vax:s2', kind: 'vaccine-step', title: 'x', date: '2027-01-12', refId: 's2' },
      { id: 'exam:e2', kind: 'exam', title: 'y', date: '2027-01-20', refId: 'e2' },
    ];
    const plan = planNotifications(one([], up), now, { ...DEFAULT_REMINDER_PREFS, leadDays: 1, exams: false });
    expect(plan).toHaveLength(1);
    expect(plan[0].at).toEqual(new Date(2027, 0, 11, 9, 0));
    expect(plan[0].body).toBe('Un rappel du carnet est prévu demain. Ouvrez Pousse pour le voir.');
    const none = planNotifications(one([entry({ id: 'r3', type: 'appointment', occurredAt: '2027-01-05', payload: { title: 't', dateTime: '2027-01-05T10:00', status: 'planned', reminderMinutesBefore: 60 } })], []), now, { ...DEFAULT_REMINDER_PREFS, appointments: false });
    expect(none).toEqual([]);
  });
  it('identifiants stables, entiers 32 bits positifs', () => {
    expect(stableId('appt:1')).toBe(stableId('appt:1'));
    expect(stableId('appt:1')).not.toBe(stableId('appt:2'));
    const id = stableId('vax:s11');
    expect(Number.isInteger(id) && id > 0 && id <= 2147483647).toBe(true);
  });
});

describe('grossesse', () => {
  const schedule: PregnancySchedule = {
    meta: meta(),
    steps: [
      { id: 'g1', label: '1re consultation', fromMonth: 1, toMonth: 3, whenLabel: 'Avant la fin du 3e mois', details: [], mandatory: true },
      { id: 'g2', label: '2e consultation', fromMonth: 4, toMonth: 4, whenLabel: '4e mois', details: [], mandatory: true },
      { id: 'g3', label: '3e consultation', fromMonth: 5, toMonth: 5, whenLabel: '5e mois', details: [], mandatory: true },
    ],
  };
  const start = '2026-10-15';

  it('compte les mois de grossesse en mois civils depuis le début', () => {
    expect(pregnancyMonth(start, '2026-10-15')).toBe(1);
    expect(pregnancyMonth(start, '2027-01-14')).toBe(3);
    expect(pregnancyMonth(start, '2027-01-15')).toBe(4);
  });

  it('borne l’avancement entre 0 et 1', () => {
    expect(pregnancyProgress(start, '2027-07-15', '2026-01-01')).toBe(0);
    expect(pregnancyProgress(start, '2027-07-15', '2027-09-01')).toBe(1);
    expect(pregnancyProgress(start, '2027-07-15', '2027-02-28')).toBeCloseTo(136 / 273, 5);
  });

  it('place chaque étape sur ses mois et repère l’étape faite', () => {
    const done = entry({ type: 'exam', occurredAt: '2026-12-01', payload: { examId: 'g1', title: '1re consultation' } });
    const v = pregnancyViews(schedule, start, [done], '2027-01-20');
    expect(v.map((x) => [x.step.id, x.from, x.to, x.status])).toEqual([
      ['g1', '2026-10-15', '2027-01-14', 'done'],
      ['g2', '2027-01-15', '2027-02-14', 'now'],
      ['g3', '2027-02-15', '2027-03-14', 'upcoming'],
    ]);
    expect(v[0].doneOn).toBe('2026-12-01');
  });

  it('remplace vaccins et examens de l’enfant par les étapes de grossesse', () => {
    const up = computeUpcoming({
      birthDate: '2027-07-15', entries: [], calendar, exams, today: '2027-01-20', nowLocal: '2027-01-20T10:00',
      pregnancy: { start, schedule },
    });
    expect(up.map((u) => [u.kind, u.refId, u.date, u.until])).toEqual([
      ['pregnancy-step', 'g2', '2027-01-20', '2027-02-14'],
      ['pregnancy-step', 'g3', '2027-02-15', undefined],
    ]);
  });
});
