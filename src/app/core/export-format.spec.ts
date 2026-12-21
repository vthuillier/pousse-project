import { describe, expect, it } from 'vitest';
import { buildArchive, collectMediaIds, EXPORT_FORMAT } from './export-format';
import { BookEvent, ChildProfile, EVENT_SCHEMA } from './model';

const child = { id: 'c1', firstName: 'Léa', photoMediaId: 'm0' } as ChildProfile;
const ev = (id: string, type: BookEvent['type'], payload: unknown): BookEvent =>
  ({ id, schema: EVENT_SCHEMA, childId: 'c1', type, occurredAt: '2026-01-01', occurredPrecision: 'day', recordedAt: 'x', authorId: 'a', section: 'memories', payload }) as BookEvent;

describe('export', () => {
  it('liste les médias des contenus, des corrections et de la photo de profil, sans doublon', () => {
    const ids = collectMediaIds(
      [
        ev('e1', 'photo', { mediaIds: ['m1', 'm2'] }),
        ev('e2', 'correction', { targetId: 'e1', payload: { mediaIds: ['m2', 'm3'] } }),
        ev('e3', 'measure', { weightKg: 3 }),
      ],
      child,
    );
    expect(ids.sort()).toEqual(['m0', 'm1', 'm2', 'm3']);
  });

  it('construit une archive versionnée', () => {
    const a = buildArchive({ child, events: [], media: [], missingMediaIds: [], eventSchema: 1, now: new Date('2026-12-21T10:00:00Z'), appVersion: '1.0.0' });
    expect(a).toMatchObject({ format: EXPORT_FORMAT, formatVersion: 1, eventSchema: 1, exportedAt: '2026-12-21T10:00:00.000Z' });
  });
});
