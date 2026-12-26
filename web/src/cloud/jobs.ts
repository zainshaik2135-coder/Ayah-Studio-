// What a client sends and what comes back. Fields, limits and steps are held by firebase/firestore.rules: change both together.
import {
  collection, deleteDoc, doc, getDoc, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where, type Timestamp,
} from 'firebase/firestore';
import { db } from './firebase.ts';
import { sendFile, type Phase } from './upload.ts';

export type Status = 'sending' | 'uploaded' | 'captioning' | 'ready' | 'sent' | 'approved' | 'change' | 'failed' | 'erasing';
export interface Person { name: string; page: string; lang: 'en' | 'ar'; email: string; approved: boolean; createdAt: Timestamp | null }
export interface Job {
  id: string; owner: string; title: string; fileName: string; type: string; size: number; seconds: number; note: string; rights: true; improve: boolean;
  status: Status; change?: string; createdAt: Timestamp | null; updatedAt: Timestamp | null;
}
export const MAX_BYTES = 500 * 1024 ** 2, MAX_SECONDS = 300;
type Fail = (e: Error) => void;

export const watchPerson = (uid: string, f: (p: Person | null) => void, fail: Fail): (() => void) =>
  onSnapshot(doc(db, 'users', uid), s => f(s.exists() ? (s.data({ serverTimestamps: 'estimate' }) as Person) : null), fail);
export const savePerson = (uid: string, email: string, p: Pick<Person, 'name' | 'page' | 'lang'>): Promise<void> =>
  setDoc(doc(db, 'users', uid), { name: p.name.trim().slice(0, 80), page: p.page.trim().slice(0, 200), lang: p.lang, email, approved: false, createdAt: serverTimestamp() });
export const speak = (uid: string, lang: 'en' | 'ar'): Promise<void> => updateDoc(doc(db, 'users', uid), { lang });

const toJob = (id: string, d: unknown): Job => ({ ...(d as Omit<Job, 'id'>), id });
export const watchMine = (uid: string, f: (jobs: Job[]) => void, fail: Fail): (() => void) =>
  onSnapshot(query(collection(db, 'jobs'), where('owner', '==', uid), orderBy('createdAt', 'desc')), s => f(s.docs.map(d => toJob(d.id, d.data({ serverTimestamps: 'estimate' })))), fail);

const EXT: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo', '3gp': 'video/3gpp',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', amr: 'audio/amr',
};
/** '' = not a sound or a video. Phones often give no type, or one with extras behind it. */
export function typeOf(f: { name: string; type: string }): string {
  const t = f.type.toLowerCase().split(';')[0]!.trim();
  return /^(audio|video)\/[-+.a-z0-9]+$/.test(t) ? t : EXT[f.name.toLowerCase().split('.').pop() ?? ''] ?? '';
}
export interface Draft { title: string; note: string; seconds: number; improve: boolean }
export async function newJob(uid: string, file: File, d: Draft): Promise<string> {
  const r = doc(collection(db, 'jobs'));
  await setDoc(r, {
    owner: uid, title: d.title.trim().slice(0, 100), fileName: file.name.slice(0, 200), type: typeOf(file), size: file.size, seconds: Math.round(d.seconds * 10) / 10, note: d.note.trim().slice(0, 1000),
    rights: true, improve: d.improve, status: 'sending', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  return r.id;
}
/** Also goes on with one that was interrupted. The helper then moves the job to 'uploaded'. */
export const upload = (id: string, owner: string, file: File, tell: (phase: Phase, part: number) => void, stop: AbortSignal): Promise<void> =>
  sendFile(id, { owner, job: id, kind: 'original', size: file.size, type: typeOf(file), name: file.name.slice(0, 200) }, file, tell, stop);
const step = (id: string, status: Status, more: object = {}): Promise<void> => updateDoc(doc(db, 'jobs', id), { status, updatedAt: serverTimestamp(), ...more });
export const approve = (id: string): Promise<void> => step(id, 'approved');
export const askChange = (id: string, change: string): Promise<void> => step(id, 'change', { change: change.trim().slice(0, 2000) });
export const drop = (id: string): Promise<void> => deleteDoc(doc(db, 'jobs', id));
/** The link to the finished video, or why there is none: its time is over, or the helper has to renew it. */
export async function finished(id: string): Promise<{ url: string } | { gone: boolean }> {
  const l = (await getDoc(doc(db, 'links', id))).data() as { final: string; until?: Timestamp; gone?: boolean } | undefined;
  return l?.final && (!l.until || l.until.toMillis() > Date.now()) ? { url: l.final } : { gone: !!l?.gone };
}
