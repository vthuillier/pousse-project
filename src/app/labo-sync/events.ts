// Format d'un événement du carnet (voir CLAUDE.md). Schéma JSON versionné à formaliser en v1.
import { v7 as uuidv7 } from 'uuid';

export const EVENT_SCHEMA = 1;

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

export interface BookEvent<P = unknown> {
  id: string;
  schema: number;
  childId: string;
  type: EventType;
  occurredAt: string;
  occurredPrecision: 'day' | 'month' | 'year';
  recordedAt: string;
  authorId: string;
  section: 'health' | 'memories';
  payload: P;
}

/** Mesure saisie par l'utilisateur. Aucune valeur par défaut : rien n'est inventé. */
export interface MeasurePayload {
  kind: 'weight' | 'height' | 'head';
  value: number;
  unit: 'kg' | 'cm';
}

export function newMeasureEvent(childId: string, authorId: string, payload: MeasurePayload): BookEvent<MeasurePayload> {
  const now = new Date();
  return {
    id: uuidv7(),
    schema: EVENT_SCHEMA,
    childId,
    type: 'measure',
    occurredAt: now.toISOString().slice(0, 10),
    occurredPrecision: 'day',
    recordedAt: now.toISOString(),
    authorId,
    section: 'health',
    payload,
  };
}

export function newId(): string {
  return uuidv7();
}
