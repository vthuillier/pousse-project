import { describe, expect, it } from 'vitest';
import { ageParts, childSubtitle, formatAge, formatDateFr, formatDateTimeFr, formatDecimal, isoForPrecision, parseDecimal, relativeFromToday, todayIso } from './format';

describe('parseDecimal', () => {
  it('accepte la virgule et le point', () => {
    expect(parseDecimal('8,7')).toBe(8.7);
    expect(parseDecimal('8.7')).toBe(8.7);
    expect(parseDecimal(' 73 ')).toBe(73);
    expect(parseDecimal('44,5')).toBe(44.5);
  });
  it('refuse le texte et le vide', () => {
    expect(parseDecimal('')).toBeNull();
    expect(parseDecimal('abc')).toBeNull();
    expect(parseDecimal('8,7,1')).toBeNull();
    expect(parseDecimal('-3')).toBeNull();
  });
});

describe('formatDecimal', () => {
  it('utilise la virgule', () => {
    expect(formatDecimal(8.6)).toBe('8,6');
    expect(formatDecimal(72)).toBe('72');
  });
});

describe('formatAge', () => {
  it('formate par tranche', () => {
    expect(formatAge('2026-12-21', '2026-12-21')).toBe('Né aujourd’hui');
    expect(formatAge('2026-12-16', '2026-12-21')).toBe('5 jours');
    expect(formatAge('2026-12-01', '2026-12-21')).toBe('2 semaines');
    expect(formatAge('2026-02-12', '2026-12-21')).toBe('10 mois');
    expect(formatAge('2024-09-01', '2026-12-21')).toBe('2 ans et 3 mois');
    expect(formatAge('2022-12-21', '2026-12-21')).toBe('4 ans');
  });
  it('gère la fin de mois', () => {
    expect(ageParts('2026-01-31', '2026-02-28').totalMonths).toBe(0);
    expect(ageParts('2026-01-15', '2026-03-14').totalMonths).toBe(1);
  });
});

describe('dates', () => {
  const now = new Date(2026, 11, 21);
  it('formate selon la précision', () => {
    expect(formatDateFr('2026-12-09', 'day', { now })).toBe('9 déc.');
    expect(formatDateFr('2025-12-09', 'day', { now })).toBe('9 déc. 2025');
    expect(formatDateFr('2026-12', 'month', { now })).toBe('décembre 2026');
    expect(formatDateFr('2026', 'year', { now })).toBe('2026');
  });
  it('formate date et heure', () => {
    expect(formatDateTimeFr('2026-12-24T10:30', now)).toBe('Jeudi 24 décembre · 10 h 30');
    expect(formatDateTimeFr('2026-12-24T10:00', now)).toBe('Jeudi 24 décembre · 10 h');
  });
  it('relatif', () => {
    expect(relativeFromToday('2027-01-11', '2026-12-21')).toBe('Dans 3 semaines');
    expect(relativeFromToday('2026-12-22', '2026-12-21')).toBe('Demain');
    expect(relativeFromToday('2026-12-10', '2026-12-21')).toBe('Il y a 11 jours');
  });
  it('todayIso et précision', () => {
    expect(todayIso(now)).toBe('2026-12-21');
    expect(isoForPrecision('2026-12-21', 'month')).toBe('2026-12');
  });
});

describe('childSubtitle', () => {
  it('donne le mois de grossesse tant que l’enfant est attendu', () => {
    const c = { birthDate: '2027-05-14', expected: { pregnancyStart: '2026-08-21' } };
    expect(childSubtitle(c, '2026-08-21')).toBe('1er mois de grossesse');
    expect(childSubtitle(c, '2026-12-21')).toBe('5e mois de grossesse');
    expect(childSubtitle(c, '2027-06-01')).toBe('9e mois de grossesse');
  });
  it('donne l’âge une fois l’enfant né', () => {
    expect(childSubtitle({ birthDate: '2025-03-01' }, '2026-12-21')).toBe('21 mois');
  });
});
