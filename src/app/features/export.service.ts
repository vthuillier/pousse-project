// Export complet d'un enfant en JSON et partage du fichier.
// L'export est déchiffré : le fichier partagé n'est plus protégé (l'écran doit le dire).
import { inject, Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { toBase64 } from '../core/crypto';
import { buildArchive, collectMediaIds, ExportedMedia, mediaMeta } from '../core/export-format';
import { EVENT_SCHEMA, MediaRef } from '../core/model';
import { CarnetService } from '../core/services';
import { EXPORT_DIR, purgeClearFiles } from './share-file';
import { ExportService } from './contracts';

const APP_VERSION = '1.0.0';


@Injectable()
export class PousseExportService extends ExportService {
  private readonly carnet = inject(CarnetService);

  async exportJson(childId: string): Promise<Blob> {
    const child = this.carnet.children().find((c) => c.id === childId);
    if (!child) throw new Error('Enfant introuvable');
    const events = await this.carnet.rawEvents(childId);

    const media: ExportedMedia[] = [];
    const missing: string[] = [];
    const withRef = this.carnet as CarnetService & { mediaRef?: (id: string) => Promise<MediaRef | null> };
    for (const id of collectMediaIds(events, child)) {
      try {
        const blob = await this.carnet.mediaBlob(id, 'original');
        const ref = withRef.mediaRef ? await withRef.mediaRef(id) : null;
        media.push({
          id,
          mime: ref?.mime ?? blob.type ?? 'application/octet-stream',
          ...mediaMeta(ref),
          dataBase64: await toBase64(new Uint8Array(await blob.arrayBuffer())),
        });
      } catch {
        missing.push(id);
      }
    }
    const archive = buildArchive({ child, events, media, missingMediaIds: missing, eventSchema: EVENT_SCHEMA, now: new Date(), appVersion: APP_VERSION });
    return new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' });
  }

  async share(blob: Blob, fileName: string, title: string): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return;
    }
    const safeName = fileName.replace(/[^\w.\-]+/g, '_');
    const data = await toBase64(new Uint8Array(await blob.arrayBuffer()));
    // Fichier non chiffré : dossier dédié du cache, purgé avant chaque export et peu après le partage.
    const purge = () => purgeClearFiles();
    await purge();
    const written = await Filesystem.writeFile({ path: `${EXPORT_DIR}/${safeName}`, directory: Directory.Cache, data, recursive: true });
    try {
      await Share.share({ title, files: [written.uri], dialogTitle: title });
    } finally {
      setTimeout(() => void purge(), 5 * 60 * 1000);
    }
  }
}
