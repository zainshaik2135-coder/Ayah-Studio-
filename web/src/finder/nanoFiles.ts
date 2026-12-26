// Nano's files: our public copy on Hugging Face, one fixed version (a new upload = the new commit here and a new cache name).
export const NANO_URL = 'https://huggingface.co/zain9981/cohere-transcribe-2.0-nano-onnx/resolve/756ace9911ca50d4bf8dc70c144ba5139e3807d7/';
export const NANO_CACHE = 'ayah-nano-1'; // public/sw.js keeps every cache that begins with ayah-nano
export const NANO_FILES: Record<string, number> = {
  'nano_config.json': 311,
  'nano_mel.f32': 131584,
  'nano_vocab.txt': 240200,
  'ctc_vocab.txt': 184688,
  'ctc_merges.txt': 186643,
  'decoder.onnx': 57838790,
  'encoder.onnx': 435759672,
};
export const NANO_SIZE = Object.values(NANO_FILES).reduce((a, b) => a + b, 0);
/** Is it all on this computer already? */
export async function nanoHere(): Promise<boolean> {
  try { const c = await caches.open(NANO_CACHE); return (await Promise.all(Object.keys(NANO_FILES).map(n => c.match(NANO_URL + n)))).every(Boolean); } catch { return false; }
}
