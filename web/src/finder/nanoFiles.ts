// Nano's files: our public copy on Hugging Face, fixed versions (a changed file = its new commit here; browsers then fetch only that one).
const at = (commit: string, name: string, size: number) => ({ url: `https://huggingface.co/zain9981/cohere-transcribe-2.0-nano-onnx/resolve/${commit}/${name}`, size });
const NANO = '756ace9911ca50d4bf8dc70c144ba5139e3807d7', MFA = '34763244c28a7d63c8aa46d6c3d6e8b7a5165214';
export const NANO_CACHE = 'ayah-nano-1'; // public/sw.js keeps every cache that begins with ayah-nano
export const NANO_FILES: Record<string, { url: string; size: number }> = {
  'nano/nano_config.json': at(NANO, 'nano_config.json', 311),
  'nano/nano_mel.f32': at(NANO, 'nano_mel.f32', 131584),
  'nano/nano_vocab.txt': at(NANO, 'nano_vocab.txt', 240200),
  'nano/ctc_vocab.txt': at(NANO, 'ctc_vocab.txt', 184688),
  'nano/ctc_merges.txt': at(NANO, 'ctc_merges.txt', 186643),
  'mfa/mfa_dict.txt': at(MFA, 'mfa/mfa_dict.txt', 1017862),
  'mfa/mfa_ayahs.txt': at(MFA, 'mfa/mfa_ayahs.txt', 1576470),
  'mfa/mfa_rules.txt': at(MFA, 'mfa/mfa_rules.txt', 1819896),
  'mfa/mfa_model.bin': at(MFA, 'mfa/mfa_model.bin', 32778305),
  'decoder.onnx': at(NANO, 'decoder.onnx', 57838790),
  'encoder.onnx': at(NANO, 'encoder.onnx', 435759672),
};
export const NANO_SIZE = Object.values(NANO_FILES).reduce((a, b) => a + b.size, 0);
/** How much is still to be downloaded: 0 = all of it is on this computer. */
export async function nanoMissing(): Promise<number> {
  try { const c = await caches.open(NANO_CACHE), sizes = await Promise.all(Object.values(NANO_FILES).map(async f => ((await c.match(f.url)) ? 0 : f.size))); return sizes.reduce((a, b) => a + b, 0); } catch { return NANO_SIZE; }
}
