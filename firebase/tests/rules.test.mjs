// npm test (needs Java 21+ and firebase-tools): what each kind of person may and may not do.
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { assertFails as no, assertSucceeds as yes, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, serverTimestamp as now, setDoc, updateDoc, where } from 'firebase/firestore';
import { deleteObject, getBytes, listAll, ref, uploadBytes } from 'firebase/storage';

const file = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8'), bytes = new Uint8Array([1, 2, 3]);
let env, amal, badr, newcomer, boss, nobody, unsure;
const as = (uid, email_verified = true) => { const c = env.authenticatedContext(uid, { email: uid + '@x.test', email_verified }); return { uid, db: c.firestore(), st: c.storage() }; };
const user = (over = {}) => ({ name: 'Amal', page: 'instagram.com/amal', lang: 'ar', email: 'amal@x.test', approved: false, createdAt: now(), ...over });
const job = (over = {}) => ({ owner: 'amal', title: 'Al-Mulk', fileName: 'a.mp4', type: 'video/mp4', size: 1000, seconds: 60, note: '', rights: true, improve: false, status: 'sending', createdAt: now(), updatedAt: now(), ...over });
const seed = work => env.withSecurityRulesDisabled(c => work(c.firestore(), c.storage()));
const at = (who, id = 'j1') => doc(who.db, 'jobs', id), put = (id, over) => seed(db => setDoc(doc(db, 'jobs', id), job(over)));

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-ayah', firestore: { rules: file('firestore.rules') }, storage: { rules: file('storage.rules') } });
  [amal, badr, newcomer, boss] = ['amal', 'badr', 'newcomer', 'boss'].map(u => as(u)); unsure = as('amal', false);
  const c = env.unauthenticatedContext(); nobody = { db: c.firestore(), st: c.storage() };
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore(); await env.clearStorage();
  await seed(async db => {
    await setDoc(doc(db, 'admins/boss'), {});
    await setDoc(doc(db, 'users/amal'), user({ approved: true })); await setDoc(doc(db, 'users/badr'), user({ approved: true, email: 'badr@x.test' }));
    await setDoc(doc(db, 'users/newcomer'), user({ email: 'newcomer@x.test' }));
  });
});

test('signing up: only for oneself, never approved', async () => {
  const x = as('zed'), z = (o, id = 'zed') => setDoc(doc(x.db, 'users', id), user({ email: 'zed@x.test', ...o }));
  await no(z({ approved: true })); await no(z({ email: 'amal@x.test' })); await no(z({}, 'other')); await no(z({ role: 'admin' })); await no(z({ name: '' }));
  await yes(z({}));
});
test('nobody approves themselves or becomes an admin', async () => {
  await no(updateDoc(doc(newcomer.db, 'users/newcomer'), { approved: true }));
  for (const w of [amal, newcomer, boss, nobody]) { await no(setDoc(doc(w.db, 'admins/amal'), {})); await no(setDoc(doc(w.db, 'admins/newcomer'), {})); }
  await no(deleteDoc(doc(amal.db, 'admins/boss'))); await no(getDoc(doc(amal.db, 'admins/boss')));
  await yes(getDoc(doc(boss.db, 'admins/boss'))); await yes(getDoc(doc(amal.db, 'admins/amal')));
  await yes(updateDoc(doc(newcomer.db, 'users/newcomer'), { name: 'New name' }));
  await yes(updateDoc(doc(boss.db, 'users/newcomer'), { approved: true, approvedAt: now() }));
});
test('people are private', async () => {
  await no(getDoc(doc(amal.db, 'users/badr'))); await no(getDocs(collection(amal.db, 'users'))); await no(getDoc(doc(nobody.db, 'users/amal')));
  await yes(getDoc(doc(amal.db, 'users/amal'))); await yes(getDocs(collection(boss.db, 'users')));
});
test('sending a job: approved people only, for themselves, within the limits', async () => {
  await no(setDoc(at(newcomer), job({ owner: 'newcomer' }))); await no(setDoc(at(unsure), job())); await no(setDoc(at(nobody), job())); await no(setDoc(at(badr), job()));
  for (const bad of [{ rights: false }, { status: 'sent' }, { seconds: 302 }, { seconds: 0 }, { size: 1073741825 }, { size: 0 }, { type: 'application/zip' }, { type: 'image/png' }, { title: '' }, { note: 'x'.repeat(1001) }, { price: 1 }]) await no(setDoc(at(amal), job(bad)));
  await yes(setDoc(at(amal), job()));
});
test('jobs of others stay hidden', async () => {
  await put('j1', { status: 'sent' });
  await no(getDoc(at(badr))); await no(getDoc(at(nobody))); await no(getDocs(collection(badr.db, 'jobs'))); await no(getDocs(query(collection(badr.db, 'jobs'), where('owner', '==', 'amal'))));
  await no(updateDoc(at(badr), { status: 'approved', updatedAt: now() })); await no(deleteDoc(at(badr)));
  await yes(getDoc(at(amal))); await yes(getDocs(query(collection(amal.db, 'jobs'), where('owner', '==', 'amal'), orderBy('createdAt', 'desc')))); await yes(getDocs(collection(boss.db, 'jobs')));
});
test('a client takes only their own steps', async () => {
  const to = (status, more = {}) => updateDoc(at(amal), { status, updatedAt: now(), ...more });
  await put('j1'); for (const s of ['captioning', 'ready', 'sent', 'approved', 'change']) await no(to(s));
  await no(to('uploaded', { title: 'Other' })); await no(to('uploaded', { owner: 'badr' })); await yes(to('uploaded'));
  for (const s of ['uploaded', 'captioning', 'ready', 'failed']) { await put('j1', { status: s }); await no(to('approved')); await no(to('sent')); await no(to('sending')); await no(deleteDoc(at(amal))); }
  await put('j1', { status: 'sent' }); await no(to('change')); await no(to('change', { change: '' })); await yes(to('change', { change: 'Bigger text' }));
  await put('j1', { status: 'sent' }); await no(to('approved', { seconds: 1 })); await yes(to('approved')); await no(to('change', { change: 'again' }));
  await put('j1'); await yes(deleteDoc(at(amal)));
});
test('the admin moves jobs on; notes and looks are not for clients', async () => {
  await put('j1', { status: 'uploaded' });
  await yes(updateDoc(at(boss), { status: 'ready', updatedAt: now() })); await no(updateDoc(at(boss), { owner: 'badr' })); await no(updateDoc(at(boss), { improve: true }));
  await yes(setDoc(doc(boss.db, 'jobs/j1/private/state'), { error: 'x' })); await no(getDoc(doc(amal.db, 'jobs/j1/private/state')));
  await yes(setDoc(doc(boss.db, 'templates/amal'), { look: 1 })); await no(getDoc(doc(amal.db, 'templates/amal'))); await no(setDoc(doc(amal.db, 'templates/amal'), {}));
});
test('files: the original once, by its owner, while the job waits', async () => {
  const up = (who, path, type = 'video/mp4') => uploadBytes(ref(who.st, path), bytes, { contentType: type }), o = 'clients/amal/j1/original';
  await no(up(amal, o)); // no such job
  await put('j1');
  await no(up(badr, o)); await no(up(nobody, o)); await no(up(unsure, o)); await no(up(badr, 'clients/badr/j1/original')); await no(up(amal, 'clients/amal/j1/final.mp4')); await no(up(amal, 'clients/amal/j1/other')); await no(up(amal, 'elsewhere/x'));
  await no(up(amal, o, 'application/zip')); await no(up(amal, o, 'text/html'));
  await yes(up(amal, o)); await no(up(amal, o)); await no(deleteObject(ref(amal.st, o)));
  await put('j2', { status: 'uploaded' }); await no(up(amal, 'clients/amal/j2/original'));
  await put('j3', { owner: 'newcomer' }); await no(up(newcomer, 'clients/newcomer/j3/original'));
});
test('files: read only by the owner, the finished one only once it was sent', async () => {
  const f = 'clients/amal/j1/', read = (who, x) => getBytes(ref(who.st, f + x));
  await put('j1', { status: 'ready' });
  await seed(async (_, st) => { for (const x of ['original', 'final.mp4', 'captions.json', 'work.mp4']) await uploadBytes(ref(st, f + x), bytes); await uploadBytes(ref(st, 'templates/amal/logo'), bytes); });
  await yes(read(amal, 'original')); await no(read(amal, 'final.mp4')); await no(read(amal, 'captions.json')); await no(read(amal, 'work.mp4')); await no(getBytes(ref(amal.st, 'templates/amal/logo')));
  for (const s of ['sent', 'approved', 'change']) { await put('j1', { status: s }); await yes(read(amal, 'final.mp4')); }
  for (const w of [badr, nobody]) for (const x of ['original', 'final.mp4', 'captions.json']) await no(read(w, x));
  await no(listAll(ref(badr.st, f))); await no(listAll(ref(badr.st, 'clients')));
  for (const x of ['original', 'final.mp4', 'captions.json']) await yes(read(boss, x)); await yes(uploadBytes(ref(boss.st, f + 'final.mp4'), bytes, { contentType: 'video/mp4' }));
});
