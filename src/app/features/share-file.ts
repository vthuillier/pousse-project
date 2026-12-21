// Partage d'un fichier généré sur l'appareil : feuille de partage du système (Capacitor) ou
// téléchargement sur le web. Le fichier temporaire est écrit dans le cache de l'app, jamais ailleurs.
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

/** Dossier du cache où vivent les fichiers non chiffrés le temps d'un partage. */
export const EXPORT_DIR = 'exports';

/**
 * Efface les fichiers en clair du cache de l'app : exports partagés et photos temporaires laissées
 * par l'appareil photo. Appelé avant chaque export et au démarrage.
 */
export async function purgeClearFiles(): Promise<void> {
  if (!isNative()) return;
  await Filesystem.rmdir({ path: EXPORT_DIR, directory: Directory.Cache, recursive: true }).catch(() => undefined);
  try {
    const { files } = await Filesystem.readdir({ path: '', directory: Directory.Cache });
    for (const f of files)
      if (f.type === 'file' && /\.(jpe?g|png|heic|heif|webp|pdf|json)$/i.test(f.name))
        await Filesystem.deleteFile({ path: f.name, directory: Directory.Cache }).catch(() => undefined);
  } catch {
    // Cache vide ou illisible : rien à faire.
  }
}

export async function shareFile(blob: Blob, fileName: string, title: string): Promise<void> {
  if (isNative()) {
    await purgeClearFiles();
    const written = await Filesystem.writeFile({ path: `${EXPORT_DIR}/${fileName}`, data: await blobToBase64(blob), directory: Directory.Cache, recursive: true });
    setTimeout(() => void purgeClearFiles(), 5 * 60 * 1000);
    try {
      await Share.share({ title, dialogTitle: title, files: [written.uri] });
    } catch (e) {
      // L'utilisateur a fermé la feuille de partage : pas une erreur.
      if (!/cancel/i.test(String((e as Error)?.message ?? e))) throw e;
    }
    return;
  }
  downloadBlob(blob, fileName);
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Impression depuis le navigateur (web). Sur mobile, passer par le partage. */
export function printBlob(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  frame.src = url;
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => {
      frame.remove();
      URL.revokeObjectURL(url);
    }, 60_000);
  };
  document.body.appendChild(frame);
}
