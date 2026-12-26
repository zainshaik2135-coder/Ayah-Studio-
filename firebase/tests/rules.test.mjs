// npm test (needs Java 21+ and firebase-tools): what each kind of person may and may not do.
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { assertFails as no, assertSucceeds as yes, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, serverTimestamp as now, setDoc, updateDoc, where } from 'firebase/firestore';

const file = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
let env, amal, badr, newcomer, boss, nobody, unsure;
const as = (uid, email_verified = true) => { const c = env.authenticatedContext(uid, { email: uid + '@x.test', email_verified }); return { uid, db: c.firestore() }; };
const user = (over = {}) => ({ name: 'Amal', page: 'instagram.com/amal', lang: 'ar', email: 'amal@x.test', approved: false, createdAt: now(), ...over });
const job = (over = {}) => ({ owner: 'amal', title: 'Al-Mulk', fileName: 'a.mp4', type: 'video/mp4', size: 1000, seconds: 60, note: '', rights: true, improve: false, status: 'sending', createdAt: now(), updatedAt: now(), ...over });
const seed = work => env.withSecurityRulesDisabled(c => work(c.firestore()));
const at = (who, id = 'j1') => doc(who.db, 'jobs', id), put = (id, over) => seed(db => setDoc(doc(db, 'jobs', id), job(over)));

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-ayah', firestore: { rules: file('firestore.rules') } });
  [amal, badr, newcomer, boss] = ['amal', 'badr', 'newcomer', 'boss'].map(u => as(u)); unsure = as('amal', false);
  const c = env.unauthenticatedContext(); nobody = { db: c.firestore() };
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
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
  for (const bad of [{ rights: false }, { status: 'sent' }, { seconds: 302 }, { seconds: 0 }, { size: 524288001 }, { size: 0 }, { type: 'application/zip' }, { type: 'image/png' }, { title: '' }, { note: 'x'.repeat(1001) }, { price: 1 }]) await no(setDoc(at(amal), job(bad)));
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
  await put('j1'); for (const s of ['uploaded', 'captioning', 'ready', 'sent', 'approved', 'change']) await no(to(s)); // that it arrived is said by the helper, not by the client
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
const ticket = (over = {}) => ({ owner: 'amal', job: 'j1', kind: 'original', size: 1000, type: 'video/mp4', name: 'a.mp4', state: 'asked', createdAt: now(), ...over });
const up = (who, id = 'j1') => doc(who.db, 'uploads', id), open = (id, over) => seed(db => setDoc(doc(db, 'uploads', id), ticket({ state: 'open', parts: ['x'], ...over })));
test('sending a file: one per job, its owner, as announced', async () => {
  await no(setDoc(up(amal), ticket())); // no such job
  await put('j1'); await yes(getDoc(up(amal))); await no(getDoc(up(nobody))); // asking whether there is one already
  for (const w of [badr, newcomer, unsure, nobody]) await no(setDoc(up(w), ticket()));
  await no(setDoc(up(badr), ticket({ owner: 'badr' }))); await no(setDoc(up(amal, 'other'), ticket()));
  for (const bad of [{ size: 1001 }, { type: 'audio/mpeg' }, { state: 'open' }, { state: 'stored' }, { parts: ['x'] }, { kind: 'final' }, { owner: 'badr' }]) await no(setDoc(up(amal), ticket(bad)));
  await yes(setDoc(up(amal), ticket()));
  await put('j2', { status: 'uploaded' }); await no(setDoc(up(amal, 'j2'), ticket({ job: 'j2' })));
});
test('the links of an upload are for its sender; nobody writes them', async () => {
  await put('j1'); await open('j1');
  await no(getDoc(up(badr))); await no(getDoc(up(nobody))); await yes(getDoc(up(amal))); await yes(getDoc(up(boss)));
  await no(updateDoc(up(amal), { parts: ['y'] })); await no(updateDoc(up(amal), { state: 'stored' })); await no(updateDoc(up(amal), { state: 'done', size: 5 })); await no(updateDoc(up(badr), { state: 'done' })); await no(updateDoc(up(boss), { state: 'done' })); await no(deleteDoc(up(amal)));
  await yes(updateDoc(up(amal), { state: 'done' })); await no(updateDoc(up(amal), { state: 'asked' }));
  await open('j1'); await yes(updateDoc(up(amal), { state: 'asked' })); await open('j1', { state: 'refused' }); await yes(updateDoc(up(amal), { state: 'asked' })); await open('j1', { state: 'stored' }); await no(updateDoc(up(amal), { state: 'asked' }));
});
test('the finished video: sent by the admin, watched by its owner', async () => {
  await put('j1', { status: 'ready' }); const f = ticket({ kind: 'final', name: 'final.mp4' });
  await no(setDoc(up(amal, 'f1'), f)); await no(setDoc(up(boss, 'j1'), f)); await no(setDoc(up(boss, 'f1'), { ...f, owner: 'badr' })); await yes(setDoc(up(boss, 'f1'), f));
  await open('f1', { kind: 'final' }); await no(updateDoc(up(amal, 'f1'), { state: 'done' })); await yes(updateDoc(up(boss, 'f1'), { state: 'done' }));
  await seed(async db => { await setDoc(doc(db, 'links/j1'), { owner: 'amal', final: 'x' }); await setDoc(doc(db, 'status/helper'), { seen: now() }); await setDoc(doc(db, 'jobs/j1/private/links'), { source: 'x' }); });
  await yes(getDoc(doc(amal.db, 'links/j1'))); await yes(getDoc(doc(boss.db, 'links/j1'))); for (const w of [badr, nobody]) await no(getDoc(doc(w.db, 'links/j1')));
  for (const w of [amal, boss]) { await no(setDoc(doc(w.db, 'links/j1'), { owner: 'amal', final: 'y' })); await no(setDoc(doc(w.db, 'status/helper'), {})); }
  await yes(getDoc(doc(amal.db, 'status/helper'))); await no(getDoc(doc(nobody.db, 'status/helper'))); await no(getDoc(doc(amal.db, 'jobs/j1/private/links'))); await yes(setDoc(doc(boss.db, 'templates/amal/pictures/p'), {})); await no(getDoc(doc(amal.db, 'templates/amal/pictures/p')));
});
