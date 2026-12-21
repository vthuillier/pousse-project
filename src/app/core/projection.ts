// Calcul de la vue à partir des événements : corrections appliquées, suppressions retirées.
import { BookEvent, ContentType, CorrectionPayload, DeletionPayload, Entry } from './model';

export function project(events: BookEvent[]): Entry[] {
  // Ordre d'application : date de saisie, puis identifiant (uuid v7, croissant dans le temps).
  const ordered = [...events].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt) || a.id.localeCompare(b.id));
  const byId = new Map<string, Entry>();
  const deleted = new Set<string>();

  for (const ev of ordered) {
    if (ev.type === 'deletion') {
      const p = ev.payload as DeletionPayload;
      deleted.add(p.targetId);
      byId.delete(p.targetId);
    } else if (ev.type === 'correction') {
      const p = ev.payload as CorrectionPayload;
      const target = byId.get(p.targetId);
      if (!target || deleted.has(p.targetId)) continue;
      byId.set(p.targetId, {
        ...target,
        payload: p.payload,
        occurredAt: p.occurredAt ?? target.occurredAt,
        occurredPrecision: p.occurredPrecision ?? target.occurredPrecision,
        corrected: true,
      });
    } else if (!deleted.has(ev.id)) {
      byId.set(ev.id, {
        id: ev.id,
        childId: ev.childId,
        type: ev.type as ContentType,
        occurredAt: ev.occurredAt,
        occurredPrecision: ev.occurredPrecision,
        recordedAt: ev.recordedAt,
        authorId: ev.authorId,
        section: ev.section,
        payload: ev.payload as Entry['payload'],
        corrected: false,
      });
    }
  }

  return [...byId.values()].sort(
    (a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.recordedAt.localeCompare(a.recordedAt),
  );
}
