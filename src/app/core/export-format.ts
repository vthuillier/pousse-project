// Archive d'export JSON d'un enfant (format ouvert, voir docs/format-v1.md). Fonctions pures.
import { BookEvent, ChildProfile, MediaRef } from './model';

export const EXPORT_FORMAT = 'pousse-export';
export const EXPORT_FORMAT_VERSION = 1;

export interface ExportedMedia {
  id: string;
  mime: string;
  width?: number;
  height?: number;
  createdAt?: string;
  section?: string;
  /** Octets du fichier (original recompressé) en base64 standard. */
  dataBase64: string;
}

export interface ExportArchive {
  format: typeof EXPORT_FORMAT;
  formatVersion: number;
  eventSchema: number;
  exportedAt: string;
  app: { name: 'Pousse'; version: string };
  child: ChildProfile;
  /** Tous les événements déchiffrés (contenus, corrections, suppressions), du plus ancien au plus récent. */
  events: BookEvent[];
  media: ExportedMedia[];
  /** Médias cités par les événements mais illisibles (détruits ou manquants). */
  missingMediaIds: string[];
}

/** Identifiants de médias cités dans les événements et le profil. */
export function collectMediaIds(events: BookEvent[], profile: ChildProfile): string[] {
  const ids = new Set<string>();
  const scan = (payload: unknown) => {
    const p = payload as { mediaIds?: string[] } | null;
    p?.mediaIds?.forEach((m) => ids.add(m));
  };
  for (const ev of events) {
    if (ev.type === 'correction') scan((ev.payload as { payload: unknown }).payload);
    else scan(ev.payload);
  }
  if (profile.photoMediaId) ids.add(profile.photoMediaId);
  return [...ids];
}

export function buildArchive(args: {
  child: ChildProfile;
  events: BookEvent[];
  media: ExportedMedia[];
  missingMediaIds: string[];
  eventSchema: number;
  now: Date;
  appVersion: string;
}): ExportArchive {
  return {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    eventSchema: args.eventSchema,
    exportedAt: args.now.toISOString(),
    app: { name: 'Pousse', version: args.appVersion },
    child: args.child,
    events: args.events,
    media: args.media,
    missingMediaIds: args.missingMediaIds,
  };
}

export function mediaMeta(ref: MediaRef | null): Pick<ExportedMedia, 'width' | 'height' | 'createdAt' | 'section'> {
  return ref ? { width: ref.width, height: ref.height, createdAt: ref.createdAt, section: ref.section } : {};
}
