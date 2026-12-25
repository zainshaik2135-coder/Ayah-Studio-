// What a client sends and what comes back. Fields, limits and steps are held by firebase/*.rules: change both together.
import {
  collection, deleteDoc, doc, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where, type Timestamp,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable, type UploadTask } from 'firebase/storage';
import { db, files } from './firebase.ts';

export type Status = 'sending' | 'uploaded' | 'captioning' | 'ready' | 'sent' | 'approved' | 'change' | 'failed';
export interface Person { name: string; page: string; lang: 'en' | 'ar'; email: string; approved: boolean; createdAt: Timestamp | null }
export interface Job {
  id: string; owner: string; title: string; fileName: string; type: string; size: number; seconds: number; note: string; rights: true; improve: boolean;
  status: Status; change?: string; createdAt: Timestamp | null; updatedAt: Timestamp | null;
}
export const MAX_BYTES = 1024 ** 3, MAX_SECONDS = 300;
export const pathOf = (j: Pick<Job, 'owner' | 'id'>, file: 'original' | 'work.mp4' | 'captions.json' | 'final.mp4'): string => `clients/${j.owner}/${j.id}/${file}`;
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
export async function newJob(uid: string, file: File, d: Draft): Promise<Pick<Job, 'id' | 'owner'>> {
  const r = doc(collection(db, 'jobs'));
  await setDoc(r, {
    owner: uid, title: d.title.trim().slice(0, 100), fileName: file.name.slice(0, 200), type: typeOf(file), size: file.size, seconds: Math.round(d.seconds * 10) / 10, note: d.note.trim().slice(0, 1000),
    rights: true, improve: d.improve, status: 'sending', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  return { id: r.id, owner: uid };
}
export const upload = (j: Pick<Job, 'id' | 'owner'>, file: File): UploadTask => uploadBytesResumable(ref(files, pathOf(j, 'original')), file, { contentType: typeOf(file) });
const step = (id: string, status: Status, more: object = {}): Promise<void> => updateDoc(doc(db, 'jobs', id), { status, updatedAt: serverTimestamp(), ...more });
export const uploaded = (id: string): Promise<void> => step(id, 'uploaded');
export const approve = (id: string): Promise<void> => step(id, 'approved');
export const askChange = (id: string, change: string): Promise<void> => step(id, 'change', { change: change.trim().slice(0, 2000) });
export const drop = (id: string): Promise<void> => deleteDoc(doc(db, 'jobs', id));
export const finished = (j: Job): Promise<string> => getDownloadURL(ref(files, pathOf(j, 'final.mp4')));
