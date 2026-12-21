// Traitement des images avant chiffrement : miniature (~512 px) et original recompressé (2048 px max).
// Le redimensionnement passe par un canvas (WebView) ; la logique de calcul des dimensions est pure.

export const THUMB_MAX = 512;
export const ORIGINAL_MAX = 2048;
export const ORIGINAL_QUALITY = 0.85;
export const THUMB_QUALITY = 0.8;

/** Dimensions qui tiennent dans un carré `max` (côté long = max), sans jamais agrandir. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= max) return { width, height };
  const ratio = max / long;
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

export interface ProcessedImage {
  thumb: Uint8Array;
  original: Uint8Array;
  width: number;
  height: number;
  mime: 'image/jpeg';
}

async function encode(bitmap: ImageBitmap, max: number, quality: number): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const { width, height } = fitWithin(bitmap.width, bitmap.height, max);
  let blob: Blob | null;
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponible');
    ctx.drawImage(bitmap, 0, 0, width, height);
    blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponible');
    ctx.drawImage(bitmap, 0, 0, width, height);
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  }
  if (!blob) throw new Error('Encodage JPEG impossible');
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
}

/**
 * Décode l'image (l'orientation EXIF est appliquée par le navigateur) et produit miniature + original.
 * Renvoie null si le fichier n'est pas une image décodable (PDF, par exemple).
 */
export async function processImage(blob: Blob): Promise<ProcessedImage | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    return null;
  }
  try {
    const original = await encode(bitmap, ORIGINAL_MAX, ORIGINAL_QUALITY);
    const thumb = await encode(bitmap, THUMB_MAX, THUMB_QUALITY);
    return { thumb: thumb.bytes, original: original.bytes, width: original.width, height: original.height, mime: 'image/jpeg' };
  } finally {
    bitmap.close();
  }
}
