// Enregistre ou partage un fichier généré sur l'appareil.
// API : saveFile(blob, fileName, title, exporter?) — utilise ExportService.share si fourni, sinon téléchargement local.
import type { ExportService } from '../features/contracts';

export async function saveFile(blob: Blob, fileName: string, title: string, exporter?: ExportService | null): Promise<void> {
  if (exporter) return exporter.share(blob, fileName, title);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
