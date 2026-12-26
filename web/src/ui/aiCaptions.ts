// AI captions: Nano listens to the clip on this computer and gives every recited word, repeats included, with its time.
// Nothing to set: noise and echo are always cleaned for listening, the ayahs are found by themselves. Only when they are not
// recognised does it ask which surah this is. Computers only (user 2026-12-26): Nano is 531 MB and needs more than 1 GB of memory.
import { listenWords } from '../media/listen.ts';
import type { Recited } from '../finder/recite.ts';
import type { HeardWord } from '../model/document.ts';
import type { Range } from '../finder/search.ts';
import { nanoMissing } from '../finder/nanoFiles.ts';
import { quran } from '../quran/quran.ts';
import { clamp } from '../rules/timeline.ts';
import { Modal, button, confirmBox, el, notice, setText } from './kit.ts';
import { pickSurah } from './tapPanel.ts';

export interface AiJob { key: string; sound: Blob; from: number; to: number; /** Captions that would be replaced. */ replaces: number; /** The surah already chosen, 0 = none. */ surah: number; ayah: number }
export interface AiResult { words: Recited[]; left: HeardWord[]; again: boolean }

const phone = (): boolean => (navigator as { userAgentData?: { mobile: boolean } }).userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1); // an iPad says it is a Mac
export function aiCaptions(job: AiJob, done: (r: AiResult) => void): void {
  if (phone()) { notice('AI captions need a computer', 'Open Ayah Studio on a computer to use them. Here you can tap the words as they are recited.'); return; }
  const go = () => void nanoMissing().then(size => {
    if (!size) void listen(job, null, done);
    else confirmBox('Download Nano?', `AI captions use Nano, which listens on this computer; your sound is not sent anywhere. It is downloaded once from Hugging Face: ${Math.ceil(size / 1e6)} MB. Close other programs if this computer has little memory.`, 'Download', () => void listen(job, null, done));
  });
  if (job.replaces) confirmBox('Replace the captions?', job.replaces === 1 ? 'The caption on this media will be replaced.' : `The ${job.replaces} captions on this media will be replaced.`, 'Replace', go);
  else go();
}
function chooseAyahs(job: AiJob, wrote: string, done: (r: AiResult) => void): void {
  const m = new Modal('Which surah is this?'), number = (v: number) => { const f = el<'input'>('input.field.ayah'); f.inputMode = 'numeric'; f.value = String(v); return f; };
  let surah = job.surah || 1;
  const from = number(job.surah ? job.ayah : 1), to = number(quran.surah(surah)!.ayahCount), surahB = button('', () => pickSurah(surah, n => { surah = n; from.value = '1'; to.value = String(quran.surah(n)!.ayahCount); name(); }));
  const name = () => setText(surahB.lastElementChild as HTMLElement, quran.surah(surah)!.transliteration);
  from.ariaLabel = 'First ayah';
  to.ariaLabel = 'Last ayah';
  name();
  m.body.append(el('p.muted', 'The ayahs were not recognised. It will not listen again.'), ...(wrote ? [el('p.muted', 'Nano wrote:'), el('p.nano-wrote', wrote)] : []), el('div.nav.ai-range', surahB, el('span.label', 'Ayah'), from, el('span.label', 'to'), to));
  m.actions.append(button('Cancel', () => m.close()), button('Make captions', () => {
    const last = quran.surah(surah)!.ayahCount, a = clamp(Math.round(Number(from.value)) || 1, 1, last);
    m.close();
    void listen(job, { surah, from: a, to: clamp(Math.round(Number(to.value)) || last, a, last) }, done);
  }, 'primary', 'spark'));
}
async function listen(job: AiJob, range: Range | null, done: (r: AiResult) => void): Promise<void> {
  const m = new Modal('Making captions', true), bar = el('i'), words = el('p.muted', 'Reading the sound'), stop = new AbortController();
  m.body.append(el('div.progress', bar), words);
  m.actions.append(button('Cancel', () => stop.abort(new DOMException('Cancelled', 'AbortError'))));
  try {
    const r = await listenWords(job.key, job.sound, job.from, job.to, range, (p, w) => { bar.style.width = p * 100 + '%'; if (w) setText(words, `${w}  ${Math.floor(p * 100)}%`); }, stop.signal);
    m.close();
    if (r.ok) done({ words: r.words, left: r.left ?? [], again: !!r.again });
    else if (range) notice('No words recognised', 'These ayahs were not heard in this recording. Check the surah and ayahs.');
    else chooseAyahs(job, r.wrote ?? '', done);
  } catch (e) {
    m.close();
    if (!stop.signal.aborted) notice('AI captions stopped', (e as Error).message);
  }
}
