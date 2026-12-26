// The admin's side: people to approve, clients' jobs, their looks; a job as a project of the editor, and the finished video back.
import { Bytes, collection, doc, getDoc, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, type Timestamp } from 'firebase/firestore';
import { Library } from '../media/library.ts';
import { store } from '../media/store.ts';
import { AUZU, BISMILLAH, MediaKind, newClip, newId, type Caption, type ProjectDocument, type ProjectElement } from '../model/document.ts';
import { quran } from '../quran/quran.ts';
import { Grouping, captionsFrom } from '../rules/captions.ts';
import { applyPreset, builtIn, capturePreset, type Preset } from '../rules/effects.ts';
import { detectAspect, layoutVideo } from '../rules/timeline.ts';
import { db } from './firebase.ts';
import { MAX_BYTES, type Job, type Person, type Status } from './jobs.ts';
import { sendFile, type Phase } from './upload.ts';

type Fail = (e: Error) => void;
export interface Client extends Person { uid: string }
export interface DeskJob extends Job { /** The helper made a copy every browser can play. */ work?: boolean }
export const isAdmin = async (uid: string): Promise<boolean> => (await getDoc(doc(db, 'admins', uid))).exists();
export const watchPeople = (f: (p: Client[]) => void, fail: Fail): (() => void) =>
  onSnapshot(query(collection(db, 'users'), orderBy('createdAt', 'desc')), s => f(s.docs.map(d => ({ ...(d.data({ serverTimestamps: 'estimate' }) as Person), uid: d.id }))), fail);
export const watchJobs = (f: (j: DeskJob[]) => void, fail: Fail): (() => void) =>
  onSnapshot(query(collection(db, 'jobs'), orderBy('createdAt', 'desc')), s => f(s.docs.map(d => ({ ...(d.data({ serverTimestamps: 'estimate' }) as Omit<DeskJob, 'id'>), id: d.id }))), fail);
export const allow = (uid: string, approved: boolean): Promise<void> => updateDoc(doc(db, 'users', uid), { approved, approvedAt: serverTimestamp() });
export const move = (id: string, status: Status): Promise<void> => updateDoc(doc(db, 'jobs', id), { status, updatedAt: serverTimestamp() });
export const problem = async (id: string): Promise<string> => String((await getDoc(doc(db, 'jobs', id, 'private', 'state'))).data()?.error ?? '');
/** The helper deletes the files, then the job itself. */
export const erase = (j: Job): Promise<void> => move(j.id, 'erasing');

// ---------------------------------------------------------------- a client's look
/** Pictures are kept with the look (at most 1 MB each there), so a bigger one is made smaller. */
async function small(b: Blob): Promise<Blob> {
  if (b.size < 900000) return b;
  const p = await createImageBitmap(b);
  for (let side = 1400; side >= 350; side /= 2) {
    const k = Math.min(1, side / Math.max(p.width, p.height)), c = new OffscreenCanvas(Math.max(1, Math.round(p.width * k)), Math.max(1, Math.round(p.height * k)));
    c.getContext('2d')!.drawImage(p, 0, 0, c.width, c.height);
    const out = await c.convertToBlob({ type: 'image/webp', quality: 0.92 });
    if (out.size < 900000) return out;
  }
  throw new Error('The logo is too large.');
}
interface Look { preset: Preset; /** Words in one caption, 0 = the whole ayah. */ size: number; logos: { element: ProjectElement; file: string; name: string; type: string }[] }
/** The look of this project for the client's next videos: a preset, and with it their own pictures, which a preset leaves out. */
export async function saveLook(d: ProjectDocument, lib: Library): Promise<void> {
  const owner = d.job!.owner, preset = capturePreset(d, d.job!.client), logos: Look['logos'] = [];
  for (const e of d.elements) {
    if (e.kind !== 'logo' || builtIn(e.mediaAssetId) || e.part === 'person') continue;
    const b = lib.blob(e.mediaAssetId), m = d.media.find(x => x.id === e.mediaAssetId);
    if (!b || !m) continue;
    const pic = await small(b);
    await setDoc(doc(db, 'templates', owner, 'pictures', m.id), { data: Bytes.fromUint8Array(new Uint8Array(await pic.arrayBuffer())) });
    logos.push({ element: e, file: m.id, name: m.fileName, type: pic.type || 'image/png' });
  }
  const caps = d.manualCaptions.filter(c => c.mediaId === d.activeCaptionMediaId);
  const look: Look = { preset, size: caps.length ? Grouping.sizeOf(quran.text, caps) : 1, logos };
  await setDoc(doc(db, 'templates', owner), { look: JSON.stringify(look), updatedAt: serverTimestamp() });
}
export const hasLook = async (owner: string): Promise<boolean> => (await getDoc(doc(db, 'templates', owner))).exists();
async function lookOf(owner: string): Promise<Look | null> { const s = await getDoc(doc(db, 'templates', owner)); return s.exists() ? (JSON.parse(String(s.data().look)) as Look) : null; }

// ---------------------------------------------------------------- a job in the editor
type Heard = { surah: number; ayah: number; word: number; start: number; end: number; doubt: boolean }[];
/** Nano's words (tools: PcNano.kt) as the editor's captions. Its ayah 0 = the Bismillah, below 0 = A'udhu; its words count from 1. */
export function heardCaptions(h: Heard, seconds: number, size: number): Caption[] {
  return captionsFrom(quran.text, h.map(w => ({
    book: w.ayah > 0 ? w.surah : w.ayah < 0 ? AUZU : BISMILLAH, ayah: Math.max(0, w.ayah), word: w.word - 1, start: w.start, end: w.end, doubt: w.doubt, letters: [],
  })), 0, seconds, size);
}
const picture = async (owner: string, l: Look['logos'][number]): Promise<File> => {
  const p = (await getDoc(doc(db, 'templates', owner, 'pictures', l.file))).data()?.data as Bytes | undefined;
  if (!p) throw new Error('A picture of the template is missing.');
  return new File([new Uint8Array(p.toUint8Array())], l.name, { type: l.type });
};
export type Say = (text: string) => void;
/** The project of this job: the one begun before, else a new one with the client's file, Nano's captions and the client's look. */
export async function openJob(j: DeskJob, client: string, say: Say): Promise<string> {
  const old = await store.ofJob(j.id);
  if (old) return old;
  say('Getting the file');
  const link = (await getDoc(doc(db, 'jobs', j.id, 'private', 'links'))).data() as { source?: string; until?: Timestamp } | undefined;
  if (!link?.source || (link.until && link.until.toMillis() < Date.now())) throw new Error("The client's file cannot be reached now. Start the Nano helper on your PC and try again in a minute. (3 days after approval it is deleted.)");
  const got = await fetch(link.source);
  if (!got.ok) throw new Error("The client's file could not be loaded (" + got.status + ').');
  const blob = await got.blob();
  say('Getting the captions');
  const heard = j.status === 'failed' || j.status === 'uploaded' ? null : (JSON.parse(String((await getDoc(doc(db, 'jobs', j.id, 'private', 'captions'))).data()?.words ?? '[]')) as Heard), look = await lookOf(j.owner);
  const d = await store.create(`${j.title} - ${client}`.slice(0, 60)), id = d.metadata.id;
  try {
    const lib = new Library(id), a = await lib.add(new File([blob], j.work ? j.fileName.replace(/\.\w+$/, '') + '.mp4' : j.fileName, { type: j.work ? 'video/mp4' : j.type })), c = newClip({ mediaAssetId: a.id, sourceOut: a.durationSeconds });
    d.job = { id: j.id, owner: j.owner, client };
    d.media.push(a);
    if (a.kind === MediaKind.Audio) d.audioClips.push(c);
    else { d.videoClips.push(c); layoutVideo(d); d.metadata.aspectRatio = detectAspect(a.pixelWidth, a.pixelHeight) ?? d.metadata.aspectRatio; }
    if (heard) { d.manualCaptions = heardCaptions(heard, a.durationSeconds, look?.size ?? 1).map(x => ({ ...x, mediaId: c.id })); d.activeCaptionMediaId = c.id; } // captions belong to the clip, not to its file
    if (look) {
      say("Putting on the client's look");
      applyPreset(d, look.preset);
      for (const l of look.logos) {
        const m = await lib.add(await picture(j.owner, l));
        d.media.push(m);
        d.elements.push({ ...l.element, id: newId(), mediaAssetId: m.id });
      }
    }
    await store.save(d);
    return id;
  } catch (e) { await store.remove(id).catch(() => {}); throw e; } // never half a project
}
/** The finished video to the client. The helper moves the job to 'sent' when all of it has arrived. */
export async function sendBack(job: NonNullable<ProjectDocument['job']>, video: Blob, name: string, tell: (phase: Phase, part: number) => void, stop: AbortSignal): Promise<void> {
  if (video.size > MAX_BYTES) throw new Error('The video is larger than 500 MB. Export it in 720p.');
  await sendFile(newId(), { owner: job.owner, job: job.id, kind: 'final', size: video.size, type: 'video/mp4', name: name.slice(0, 200) }, video, tell, stop);
}
