// Scan de QR code via la caméra de la WebView (getUserMedia) et zxing-wasm.
// Pas de ML Kit : ses conditions prévoient l'envoi de métriques d'usage à Google.
// Le .wasm est servi par l'app (angular.json, dossier wasm/) : aucun appel à un CDN.
import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill';

let prepared = false;

function prepare(): void {
  if (prepared) return;
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? `wasm/${path}` : prefix + path),
    },
  });
  prepared = true;
}

/** Démarre la caméra dans `video` et résout avec le premier QR code lu. */
export async function scanQr(video: HTMLVideoElement, signal: AbortSignal): Promise<string> {
  prepare();
  const detector = new BarcodeDetector({ formats: ['qr_code'] });
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  try {
    video.srcObject = stream;
    await video.play();
    while (!signal.aborted) {
      const codes = await detector.detect(video);
      if (codes.length > 0) return codes[0].rawValue;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error('Scan annulé');
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  }
}
