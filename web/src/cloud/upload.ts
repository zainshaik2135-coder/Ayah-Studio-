// A file to the storage, in parts of 10 MB. The helper on the PC answers with a link for each part (Tools/nano-helper): this
// page never has a key. A lost connection costs one part; the same file chosen again later goes on where it was.
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc, type Timestamp } from 'firebase/firestore';
import { db } from './firebase.ts';

export interface Ticket { owner: string; job: string; kind: 'original' | 'final'; size: number; type: string; name: string }
interface Upload extends Ticket { state: 'asked' | 'open' | 'done' | 'stored' | 'refused'; why?: 'full' | 'gone' | 'incomplete'; parts?: string[]; part?: number; multi?: string }
/** waiting = the helper has not answered yet. */
export type Phase = 'waiting' | 'sending' | 'checking';
export class Refused extends Error { readonly why: string; constructor(why: string) { super('The file was not accepted: ' + why); this.why = why; } }
class Expired extends Error {}

const memory = (id: string, multi: string) => {
  const key = 'ayah-upload.' + id;
  let done = new Set<number>();
  try { const m = JSON.parse(localStorage.getItem(key) ?? 'null') as { multi: string; done: number[] } | null; if (m?.multi === multi) done = new Set(m.done); } catch { /* private window: it starts over */ }
  return { done, add(n: number) { done.add(n); try { localStorage.setItem(key, JSON.stringify({ multi, done: [...done] })); } catch { /* as above */ } }, forget() { try { localStorage.removeItem(key); } catch { /* as above */ } } };
};
const pause = (ms: number, stop: AbortSignal) => new Promise<void>((ok, no) => { const t = setTimeout(ok, ms); stop.addEventListener('abort', () => { clearTimeout(t); no(stop.reason as Error); }, { once: true }); });

function put(url: string, body: Blob, moved: (bytes: number) => void, stop: AbortSignal): Promise<void> {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest(), end = () => stop.removeEventListener('abort', cut), cut = () => x.abort();
    let last = Date.now();
    const still = setInterval(() => { if (Date.now() - last > 60000) x.abort(); }, 5000); // a dead connection does not always say so
    x.open('PUT', url);
    x.upload.onprogress = e => { last = Date.now(); moved(e.loaded); };
    x.onload = () => { if (x.status >= 200 && x.status < 300) ok(); else no(x.status === 403 || x.status === 404 ? new Expired() : new Error('Storage answered ' + x.status)); };
    x.onerror = () => no(new Error('No connection'));
    x.onabort = () => no(stop.aborted ? (stop.reason as Error) : new Error('No connection'));
    x.onloadend = () => { clearInterval(still); end(); };
    stop.addEventListener('abort', cut, { once: true });
    x.send(body);
  });
}
async function parts(id: string, u: Upload, file: Blob, tell: (phase: Phase, part: number) => void, stop: AbortSignal): Promise<void> {
  const size = u.part!, urls = u.parts!, m = memory(id, u.multi!), on = new Map<number, number>(), left = urls.map((_, n) => n).filter(n => !m.done.has(n)), bytes = (n: number) => Math.min(size, file.size - n * size);
  const say = () => tell('sending', ([...m.done].reduce((s, n) => s + bytes(n), 0) + [...on.values()].reduce((a, b) => a + b, 0)) / file.size);
  say();
  const one = async () => {
    for (let n = left.shift(); n !== undefined; n = left.shift()) {
      for (let tries = 0; ; tries++) {
        try { await put(urls[n]!, file.slice(n * size, n * size + bytes(n)), b => { on.set(n!, b); say(); }, stop); break; } catch (e) {
          on.delete(n); say();
          if (stop.aborted) throw stop.reason;
          if (e instanceof Expired && tries > 0) throw e;
          await pause(Math.min(30000, 1000 * 2 ** tries), stop); // for as long as the page is open
        }
      }
      on.delete(n); m.add(n); say();
    }
  };
  await Promise.all([one(), one()]);
}
/** Begins the upload `id`, or goes on with it. Ends when the helper has seen that all of it arrived. */
export async function sendFile(id: string, ticket: Ticket, file: Blob, tell: (phase: Phase, part: number) => void, stop: AbortSignal): Promise<void> {
  const r = doc(db, 'uploads', id), old = await getDoc(r);
  if (!old.exists()) await setDoc(r, { ...ticket, state: 'asked', createdAt: serverTimestamp() });
  else if ((old.data() as Upload).state === 'refused') await updateDoc(r, { state: 'asked' });
  await new Promise<void>((ok, no) => {
    let busy = false, again = 0;
    const cut = () => end(() => no(stop.reason as Error)), off = onSnapshot(r, s => { if (!s.metadata.hasPendingWrites) void step(s.data() as Upload | undefined).catch(e => end(() => no(e as Error))); }, e => end(() => no(e)));
    const end = (f: () => void) => { off(); stop.removeEventListener('abort', cut); f(); };
    stop.addEventListener('abort', cut, { once: true });
    async function step(u: Upload | undefined): Promise<void> {
      if (busy) return;
      if (!u) throw new Refused('gone');
      if (u.state === 'asked') tell('waiting', 0);
      else if (u.state === 'done') tell('checking', 1);
      else if (u.state === 'stored') { memory(id, u.multi ?? '').forget(); end(ok); } else if (u.state === 'refused') {
        if (u.why === 'incomplete' && again++ < 2) { memory(id, u.multi ?? '').forget(); await updateDoc(r, { state: 'asked' }); } else throw new Refused(u.why ?? 'gone');
      } else {
        busy = true;
        try { await parts(id, u, file, tell, stop); tell('checking', 1); busy = false; await updateDoc(r, { state: 'done' }); } catch (e) {
          busy = false;
          if (!(e instanceof Expired) || again++ > 2) throw e;
          await updateDoc(r, { state: 'asked' }); // links too old: new ones for the same parts
        }
      }
    }
  });
}
/** Whether the helper was there in the last minutes. */
export async function helperThere(): Promise<boolean> { const t = (await getDoc(doc(db, 'status', 'helper'))).data()?.seen as Timestamp | undefined; return !!t && Date.now() - t.toMillis() < 150000; }
