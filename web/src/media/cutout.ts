// Asks the worker (finder/cutter.ts) to cut the person out of a picture. Nothing leaves the device.
import type { Cut } from '../finder/cutter.ts';
/** The person alone, cut to its edges, as a PNG; null = the picture already has a see-through background. */
export async function cutOut(picture: Blob, progress: (part: number, words: string) => void, signal: AbortSignal): Promise<Blob | null> {
  const bitmap = await createImageBitmap(picture), w = new Worker(new URL('cutter.js', document.baseURI), { type: 'module' });
  try {
    return await new Promise<Blob | null>((ok, no) => {
      signal.addEventListener('abort', () => no(signal.reason as Error), { once: true });
      w.onerror = e => no(new Error(e.message || 'The cut-out could not start. Reload the page and try again.'));
      w.onmessage = (e: MessageEvent<Cut>) => { const m = e.data; if (m.progress !== undefined) progress(m.progress, m.words ?? ''); if (m.error) no(new Error(m.error)); else if (m.picture !== undefined) ok(m.picture); };
      w.postMessage(bitmap, [bitmap]);
    });
  } finally { w.terminate(); }
}
