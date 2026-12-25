// AI captions: Tajweed-v2 listens to the clip on this device and gives every recited word, repeats included, with the time
// of each letter. Nothing to set: noise and echo are always cleaned for listening, the ayahs are found by themselves. Only
// when they are not recognised does it ask which surah this is.
import { listenWords } from '../media/listen.ts';
import type { Recited } from '../finder/recite.ts';
import type { Range } from '../finder/search.ts';
import { quran } from '../quran/quran.ts';
import { clamp } from '../rules/timeline.ts';
import { Modal, button, confirmBox, el, notice, setText } from './kit.ts';
import { pickSurah } from './tapPanel.ts';

export interface AiJob { key: string; sound: Blob; from: number; to: number; /** Captions that would be replaced. */ replaces: number; /** The surah already chosen, 0 = none. */ surah: number; ayah: number }
export interface AiResult { words: Recited[] }

/** stopped: cancelled, or nothing came of it (the user has been told why). */
export function aiCaptions(job: AiJob, done: (r: AiResult) => void, stopped: () => void = () => {}): void {
  const go = () => void listen(job, null, done, stopped);
  if (job.replaces) confirmBox('Replace the captions?', job.replaces === 1 ? 'The caption on this media will be replaced.' : `The ${job.replaces} captions on this media will be replaced.`, 'Replace', go);
  else go();
}
function chooseAyahs(job: AiJob, done: (r: AiResult) => void, stopped: () => void): void {
  let going = false;
  const m = new Modal('Which surah is this?'), number = (v: number) => { const f = el<'input'>('input.field.ayah'); f.inputMode = 'numeric'; f.value = String(v); return f; };
  let surah = job.surah || 1;
  const from = number(job.surah ? job.ayah : 1), to = number(quran.surah(surah)!.ayahCount), surahB = button('', () => pickSurah(surah, n => { surah = n; from.value = '1'; to.value = String(quran.surah(n)!.ayahCount); name(); }));
  const name = () => setText(surahB.lastElementChild as HTMLElement, quran.surah(surah)!.transliteration);
  from.ariaLabel = 'First ayah';
  to.ariaLabel = 'Last ayah';
  name();
  m.body.append(el('p.muted', 'The ayahs were not recognised. It will not listen again.'), el('div.nav.ai-range', surahB, el('span.label', 'Ayah'), from, el('span.label', 'to'), to));
  m.onclose = () => { if (!going) stopped(); };
  m.actions.append(button('Cancel', () => m.close()), button('Make captions', () => {
    going = true;
    const last = quran.surah(surah)!.ayahCount, a = clamp(Math.round(Number(from.value)) || 1, 1, last);
    m.close();
    void listen(job, { surah, from: a, to: clamp(Math.round(Number(to.value)) || last, a, last) }, done, stopped);
  }, 'primary', 'spark'));
}
async function listen(job: AiJob, range: Range | null, done: (r: AiResult) => void, stopped: () => void): Promise<void> {
  const m = new Modal('Making captions', true), bar = el('i'), words = el('p.muted', 'Reading the sound'), stop = new AbortController();
  m.body.append(el('div.progress', bar), words);
  m.actions.append(button('Cancel', () => stop.abort(new DOMException('Cancelled', 'AbortError'))));
  try {
    const r = await listenWords(job.key, job.sound, job.from, job.to, { clean: true, range }, (p, w) => { bar.style.width = p * 100 + '%'; if (w) setText(words, `${w}  ${Math.floor(p * 100)}%`); }, stop.signal);
    m.close();
    if (r.ok) done({ words: r.words });
    else if (range) { stopped(); notice('No words recognised', 'These ayahs were not heard in this recording. Check the surah and ayahs.'); }
    else chooseAyahs(job, done, stopped);
  } catch (e) {
    m.close();
    stopped();
    if (!stop.signal.aborted) notice('AI captions stopped', (e as Error).message);
  }
}
