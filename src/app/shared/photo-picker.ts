// Choix de photos : caméra ou galerie (Capacitor sur téléphone, champ fichier sur le web).
// API : pickPhotos('camera' | 'gallery', multiple) -> Promise<Blob[]> ([] si annulé ou refusé)
import { Capacitor } from '@capacitor/core';
import { Camera, MediaTypeSelection } from '@capacitor/camera';
import { Directory, Filesystem } from '@capacitor/filesystem';

export async function pickPhotos(source: 'camera' | 'gallery', multiple = false): Promise<Blob[]> {
  if (Capacitor.isNativePlatform()) {
    try {
      if (source === 'camera') {
        const r = await Camera.takePhoto({ quality: 85, correctOrientation: true });
        try {
          return await toBlobs([r.webPath ?? r.uri]);
        } finally {
          await deleteTempImages();
        }
      }
      const r = await Camera.chooseFromGallery({
        mediaType: MediaTypeSelection.Photo,
        allowMultipleSelection: multiple,
        quality: 85,
        correctOrientation: true,
      });
      try {
        return await toBlobs(r.results.map((x) => x.webPath ?? x.uri));
      } finally {
        await deleteTempImages();
      }
    } catch {
      return []; // annulé ou permission refusée
    }
  }
  return pickWithInput(source, multiple);
}

/**
 * La photo n'est gardée que chiffrée : les copies temporaires en clair laissées par le plugin à la racine
 * du cache de l'app sont effacées. L'original de la galerie, hors de ce cache, n'est jamais touché.
 */
async function deleteTempImages(): Promise<void> {
  try {
    const { files } = await Filesystem.readdir({ path: '', directory: Directory.Cache });
    for (const f of files)
      if (f.type === 'file' && /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name))
        await Filesystem.deleteFile({ path: f.name, directory: Directory.Cache }).catch(() => undefined);
  } catch {
    // Cache vide ou illisible : la purge au démarrage repassera.
  }
}

async function toBlobs(paths: (string | undefined)[]): Promise<Blob[]> {
  const out: Blob[] = [];
  for (const p of paths) {
    if (!p) continue;
    out.push(await (await fetch(Capacitor.convertFileSrc(p))).blob());
  }
  return out;
}

function pickWithInput(source: 'camera' | 'gallery', multiple: boolean): Promise<Blob[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = multiple;
    if (source === 'camera') input.setAttribute('capture', 'environment');
    input.addEventListener('change', () => resolve(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}
