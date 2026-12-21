import { describe, expect, it } from 'vitest';
import { BookEvent, EVENT_SCHEMA } from './model';
import { project } from './projection';

const ev = (over: Partial<BookEvent> & Pick<BookEvent, 'id' | 'type' | 'payload'>): BookEvent => ({
  schema: EVENT_SCHEMA,
  childId: 'c1',
  occurredAt: '2026-01-10',
  occurredPrecision: 'day',
  recordedAt: '2026-01-10T10:00:00Z',
  authorId: 'a',
  section: 'health',
  ...over,
});

describe('projection', () => {
  it('applique une correction (contenu et date)', () => {
    const entries = project([
      ev({ id: 'e1', type: 'measure', payload: { weightKg: 3 } }),
      ev({ id: 'e2', type: 'correction', recordedAt: '2026-01-11T10:00:00Z', payload: { targetId: 'e1', payload: { weightKg: 3.2 }, occurredAt: '2026-01-09' } }),
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ id: 'e1', payload: { weightKg: 3.2 }, occurredAt: '2026-01-09', corrected: true });
  });

  it('retire une entrée supprimée, même corrigée avant', () => {
    const entries = project([
      ev({ id: 'e1', type: 'measure', payload: { weightKg: 3 } }),
      ev({ id: 'e2', type: 'correction', recordedAt: '2026-01-11T10:00:00Z', payload: { targetId: 'e1', payload: { weightKg: 4 } } }),
      ev({ id: 'e3', type: 'deletion', recordedAt: '2026-01-12T10:00:00Z', payload: { targetId: 'e1' } }),
    ]);
    expect(entries).toEqual([]);
  });

  it('ignore une correction dont la cible a disparu (détruite par crypto-shredding)', () => {
    const entries = project([ev({ id: 'e2', type: 'correction', payload: { targetId: 'absent', payload: { weightKg: 4 } } })]);
    expect(entries).toEqual([]);
  });

  it('trie de la plus récente à la plus ancienne (date vécue, puis saisie), quel que soit l’ordre d’arrivée', () => {
    const a = ev({ id: 'a', type: 'memory', section: 'memories', occurredAt: '2026-03-01', payload: { title: 'A' } });
    const b = ev({ id: 'b', type: 'memory', section: 'memories', occurredAt: '2026-05-01', payload: { title: 'B' } });
    const c = ev({ id: 'c', type: 'memory', section: 'memories', occurredAt: '2026-05-01', recordedAt: '2026-05-02T00:00:00Z', payload: { title: 'C' } });
    expect(project([a, b, c]).map((e) => e.id)).toEqual(['c', 'b', 'a']);
    expect(project([c, a, b]).map((e) => e.id)).toEqual(['c', 'b', 'a']);
  });

  it('ne tient pas compte de l’ordre de livraison pour appliquer corrections et suppressions', () => {
    const base = ev({ id: 'e1', type: 'measure', payload: { weightKg: 3 } });
    const corr = ev({ id: 'e2', type: 'correction', recordedAt: '2026-01-11T10:00:00Z', payload: { targetId: 'e1', payload: { weightKg: 5 } } });
    expect(project([corr, base])[0].payload).toEqual({ weightKg: 5 });
  });
});
