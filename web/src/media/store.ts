// Everything the user makes stays in this browser (IndexedDB): projects, their media files, presets. Nothing is uploaded.
// A save is one transaction: it is written whole or not at all, and the version before it is kept.
import { newProject, openDocument, type Aspect, type ProjectDocument } from '../model/document.ts';
import type { Preset } from '../rules/effects.ts';

export interface ProjectEntry { id: string; name: string; aspectRatio: Aspect; updatedAtUnixMs: number }
interface Saved { id: string; doc: ProjectDocument; previous?: ProjectDocument }
interface MediaFile { key: string; project: string; blob: Blob }

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  return (opening ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('ayah-studio', 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      db.createObjectStore('projects', { keyPath: 'id' });
      db.createObjectStore('media', { keyPath: 'key' }).createIndex('project', 'project');
      db.createObjectStore('presets', { keyPath: 'id' });
      db.createObjectStore('peaks');
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => { r.result.close(); opening = null; };
      r.result.onclose = () => { opening = null; };
      ok(r.result);
    };
    r.onerror = () => { opening = null; no(r.error); };
    r.onblocked = () => no(new Error('Ayah Studio is open in another tab. Close it and try again.'));
  }));
}
type Store = 'projects' | 'media' | 'presets' | 'peaks';
async function run<T>(stores: Store[], mode: IDBTransactionMode, work: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  return new Promise<T>((ok, no) => {
    const t = db.transaction(stores, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
    const r = work(t);
    t.oncomplete = () => ok((r ? r.result : undefined) as T);
    t.onerror = t.onabort = () => no(friendly(t.error));
  });
}
const friendly = (e: unknown): Error => (e instanceof DOMException && e.name === 'QuotaExceededError'
  ? new Error('This device has no room left for Ayah Studio. Free some space, or delete a project, and try again.') : e instanceof Error ? e : new Error('The browser could not save.'));

export const mediaKey = (project: string, asset: string): string => project + '/' + asset;

export const store = {
  async list(): Promise<ProjectEntry[]> {
    const all = await run<Saved[]>(['projects'], 'readonly', t => t.objectStore('projects').getAll());
    return all.filter(s => s.doc?.metadata).map(s => ({ ...s.doc.metadata })).sort((a, b) => b.updatedAtUnixMs - a.updatedAtUnixMs);
  },
  async create(name: string): Promise<ProjectDocument> {
    const doc = newProject(name);
    await run(['projects'], 'readwrite', t => { t.objectStore('projects').put({ id: doc.metadata.id, doc }); });
    void navigator.storage?.persist?.().catch(() => false); // asks the browser not to clear it when space runs low
    return doc;
  },
  async open(id: string): Promise<ProjectDocument> {
    const s = await run<Saved | undefined>(['projects'], 'readonly', t => t.objectStore('projects').get(id));
    if (!s) throw new Error('This project is no longer on this device.');
    try { return openDocument(s.doc); } catch (e) { if (s.previous) return openDocument(s.previous); throw e; }
  },
  /** The project made from this client's job, if there is one on this device. */
  async ofJob(job: string): Promise<string | null> {
    return (await run<Saved[]>(['projects'], 'readonly', t => t.objectStore('projects').getAll())).find(s => s.doc?.job?.id === job)?.id ?? null;
  },
  async save(doc: ProjectDocument): Promise<void> {
    doc.metadata.updatedAtUnixMs = Date.now();
    const copy = structuredClone(doc);
    await run(['projects'], 'readwrite', t => {
      const s = t.objectStore('projects'), old = s.get(copy.metadata.id) as IDBRequest<Saved | undefined>;
      old.onsuccess = () => { s.put({ id: copy.metadata.id, doc: copy, previous: old.result?.doc }); };
    });
  },
  /** Deletes the project, its media files and their waveforms. */
  async remove(id: string): Promise<void> {
    await run(['projects', 'media', 'peaks'], 'readwrite', t => {
      t.objectStore('projects').delete(id);
      t.objectStore('peaks').delete(IDBKeyRange.bound(id + '/', id + '/\uffff'));
      const c = t.objectStore('media').index('project').openKeyCursor(IDBKeyRange.only(id));
      c.onsuccess = () => { const cur = c.result; if (cur) { t.objectStore('media').delete(cur.primaryKey); cur.continue(); } };
    });
  },
  putMedia: (project: string, asset: string, blob: Blob): Promise<void> =>
    run(['media'], 'readwrite', t => { t.objectStore('media').put({ key: mediaKey(project, asset), project, blob } satisfies MediaFile); }),
  async media(project: string, asset: string): Promise<Blob | null> {
    return (await run<MediaFile | undefined>(['media'], 'readonly', t => t.objectStore('media').get(mediaKey(project, asset))))?.blob ?? null;
  },
  presets: (): Promise<Preset[]> => run<Preset[]>(['presets'], 'readonly', t => t.objectStore('presets').getAll()),
  putPreset: (p: Preset): Promise<void> => run(['presets'], 'readwrite', t => { t.objectStore('presets').put(p); }),
  removePreset: (id: string): Promise<void> => run(['presets'], 'readwrite', t => { t.objectStore('presets').delete(id); }),
  peaks: (key: string): Promise<Float32Array | undefined> => run<Float32Array | undefined>(['peaks'], 'readonly', t => t.objectStore('peaks').get(key)),
  putPeaks: (key: string, v: Float32Array): Promise<void> => run(['peaks'], 'readwrite', t => { t.objectStore('peaks').put(v, key); }),
};
