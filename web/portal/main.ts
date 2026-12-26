// The client portal: sign in, wait for approval, send a recitation, watch the finished video, approve it or ask for a change.
import { ALL_FORMATS, BlobSource, Input } from 'mediabunny';
import { ready } from '../src/cloud/config.ts';
import type { User } from '../src/cloud/firebase.ts';
import type { Job, Person } from '../src/cloud/jobs.ts';
import { button, el, icon, toast } from '../src/ui/kit.ts';
import { apply, lang, setLang, t, type Word } from './words.ts';

const app = document.getElementById('app')!;
let fb: typeof import('../src/cloud/firebase.ts'), jobs: typeof import('../src/cloud/jobs.ts');
let user: User | null | undefined, person: Person | null | undefined, mine: Job[] | null = null, off: (() => void)[] = [];
type Page = { at: 'home' } | { at: 'new' } | { at: 'job'; id: string };
let page: Page = { at: 'home' }, joining = false;
/** An upload under way: it lives on while other pages are open. */
let going: { stop: AbortController; id: string; part: number; phase: 'waiting' | 'sending' | 'checking'; since: number } | null = null, paint = () => {};

const MESSAGE: Record<string, Word> = {
  'auth/invalid-credential': 'badLogin', 'auth/wrong-password': 'badLogin', 'auth/user-not-found': 'badLogin', 'auth/invalid-email': 'badEmail', 'auth/missing-email': 'needEmail', 'auth/weak-password': 'weak', 'auth/missing-password': 'weak',
  'auth/email-already-in-use': 'used', 'auth/too-many-requests': 'many', 'auth/popup-blocked': 'blocked', 'auth/network-request-failed': 'offline', unavailable: 'offline',
};
function fail(e: unknown): void {
  const c = fb ? fb.codeOf(e) : '';
  if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') return;
  console.error(e);
  toast(t((e as { why?: string }).why === 'full' ? 'full' : MESSAGE[c] ?? (navigator.onLine ? 'wrong' : 'offline')), true);
}
/** One press at a time; the button waits until it is done. */
const act = (text: Word, work: () => Promise<unknown>, cls = '', ic?: Parameters<typeof button>[3]): HTMLButtonElement => {
  const b = button(t(text), () => { b.disabled = true; void work().catch(fail).finally(() => { b.disabled = false; }); }, cls, ic);
  return b;
};
function field(label: Word, o: { type?: string; value?: string; max?: number; area?: boolean; place?: Word; auto?: string; dir?: string } = {}): { row: HTMLElement; get: () => string; box: HTMLInputElement | HTMLTextAreaElement } {
  const box = o.area ? el<'textarea'>('textarea.field') : el<'input'>('input.field');
  if (box instanceof HTMLInputElement) box.type = o.type ?? 'text';
  box.value = o.value ?? '';
  box.maxLength = o.max ?? 200;
  box.dir = o.dir ?? 'auto';
  if (o.place) box.placeholder = t(o.place);
  if (o.auto) box.autocomplete = o.auto as AutoFill;
  return { row: el<'label'>('label.entry', el('span', t(label)), box), get: () => box.value.trim(), box };
}
const form = (go: HTMLButtonElement, ...rows: HTMLElement[]): HTMLElement => { const f = el<'form'>('form.stack', ...rows, go); f.noValidate = true; go.type = 'submit'; f.onsubmit = e => e.preventDefault(); return f; };
const tick = (text: (Node | string)[]): { row: HTMLElement; box: HTMLInputElement } => { const box = el<'input'>('input'); box.type = 'checkbox'; return { row: el<'label'>('label.tick', box, el('span', ...text)), box }; };

function frame(...body: (HTMLElement | null)[]): void {
  const logo = el<'img'>('img'), other = lang === 'ar' ? 'English' : 'العربية';
  Object.assign(logo, { src: 'brand/mark.svg', alt: '' });
  const say = button(other, () => { setLang(lang === 'ar' ? 'en' : 'ar'); if (user && person) void jobs.speak(user.uid, lang).catch(() => {}); draw(); }, 'plain');
  say.lang = lang === 'ar' ? 'en' : 'ar';
  app.replaceChildren(el('main.portal', el('header.top', el('div.brand', logo, el('span', 'AYAH STUDIO')), el('div.grow'), say, user ? act('signOut', () => leave(), 'plain') : null), ...body));
}
async function leave(): Promise<void> { going?.stop.abort(); going = null; await fb.leave(); }

function signIn(): HTMLElement {
  const email = field('email', { type: 'email', auto: 'email', dir: 'ltr' }), pass = field(joining ? 'passwordNew' : 'password', { type: 'password', auto: joining ? 'new-password' : 'current-password', dir: 'ltr' });
  const go = act(joining ? 'signUp' : 'signIn', async () => {
    if (joining && pass.box.value.length < 8) { toast(t('weak'), true); return; }
    await (joining ? fb.register : fb.withEmail)(email.get(), pass.box.value);
  }, 'primary');
  const swap = button(t(joining ? 'signIn' : 'signUp'), () => { joining = !joining; draw(); }, 'plain');
  return el('section.card', el('h1', t(joining ? 'signUp' : 'signIn')), el('p.muted', t('tag')), act('google', () => fb.withGoogle()), el('p.or', t('or')), form(go, email.row, pass.row),
    joining ? null : act('forgot', async () => { if (!email.get()) { toast(t('needEmail'), true); return; } await fb.forgot(email.get()); toast(t('forgotSent')); }, 'plain'),
    el('p.swap', t(joining ? 'haveAccount' : 'noAccount'), swap));
}
function confirmEmail(u: User): HTMLElement {
  return el('section.card', el('h1', t('checkEmail')), el('p.muted', t('checkEmailText', u.email ?? '')),
    act('iConfirmed', async () => { if (await fb.confirmed(u)) enter(u); else toast(t('notYet'), true); }, 'primary'), act('sendAgain', async () => { await fb.confirmAgain(u); toast(t('sent')); }));
}
function about(u: User): HTMLElement {
  const name = field('name', { value: u.displayName ?? '', max: 80, auto: 'name' }), at = field('page', { max: 200, dir: 'ltr' });
  return el('section.card', el('h1', t('about')), form(act('save', async () => { if (!name.get()) { name.box.focus(); return; } await jobs.savePerson(u.uid, u.email ?? '', { name: name.get(), page: at.get(), lang }); }, 'primary'), name.row, at.row));
}

const minutes = (s: number): string => { const n = Math.round(s); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
function home(p: Person): HTMLElement[] {
  const list = mine ?? [], now = new Date(), sent = list.filter(j => j.status !== 'sending' && j.createdAt && j.createdAt.toDate().getMonth() === now.getMonth() && j.createdAt.toDate().getFullYear() === now.getFullYear()).reduce((n, j) => n + j.seconds, 0);
  const card = (j: Job) => {
    const b = el<'button'>('button.job', el('span.names', el('b', j.title), el('small', `${minutes(j.seconds)} · ${j.createdAt?.toDate().toLocaleDateString(lang, { month: 'short', day: 'numeric' }) ?? ''}`)), chip(j));
    b.type = 'button';
    b.onclick = () => { page = { at: 'job', id: j.id }; draw(); };
    return el('li', b);
  };
  return [el('h1', t('hello', p.name)), button(t('newVideo'), () => { page = { at: 'new' }; draw(); }, 'primary big', 'plus'), sending(),
    mine === null ? el('p.muted', '…') : list.length ? el('ul.jobs', ...list.map(card)) : el('div.none', el('span.none-icon', icon('media')), el('b', t('none')), el('small', t('noneText'))),
    el('p.muted.small', t('month', String(Math.ceil(sent / 60))))].filter((x): x is HTMLElement => !!x);
}
const chip = (j: Job): HTMLElement => el(`span.state.${j.status}`, going?.id === j.id ? t('sending') : t(`s_${j.status}`));
function sending(): HTMLElement | null {
  if (!going) return null;
  const bar = el('i'), n = el('b', '');
  const more = el('p.muted', '');
  paint = () => {
    if (!going) return;
    const p = going.part, long = going.phase === 'waiting' && Date.now() - going.since > 12000;
    bar.style.width = p * 100 + '%';
    n.textContent = going.phase === 'waiting' ? t('waitTurn') : going.phase === 'checking' ? t('checking') : `${t('sending')} ${Math.floor(p * 100)}%`;
    more.textContent = t(long ? 'waitText' : 'keepOpen');
  };
  paint();
  return el('section.card.sending', n, el('div.progress', bar), more, button(t('stop'), () => going?.stop.abort()));
}

/** How long it is. The container says it, else the browser's player. */
async function length(f: File): Promise<number> {
  const input = new Input({ source: new BlobSource(f), formats: ALL_FORMATS });
  try { const s = await input.computeDuration(); if (s > 0 && Number.isFinite(s)) return s; } catch { /* the player may know it */ } finally { input.dispose(); }
  return new Promise(ok => {
    const v = document.createElement('video'), url = URL.createObjectURL(f), end = (s: number) => { clearTimeout(late); URL.revokeObjectURL(url); ok(s > 0 && Number.isFinite(s) ? s : 0); }, late = setTimeout(() => end(0), 15000);
    v.preload = 'metadata'; v.onloadedmetadata = () => end(v.duration); v.onerror = () => end(0); v.src = url;
  });
}
function send(u: User): HTMLElement {
  let file: File | null = null, seconds = 0, turn = 0;
  const pick = el<'input'>('input'), name = field('title', { max: 100 }), note = field('note', { max: 1000, area: true, place: 'notePlace' }), terms = el<'a'>('a', t('termsLink'));
  Object.assign(terms, { href: `terms.html#${lang}`, target: '_blank' });
  const [before, after] = t('rights', '\0').split('\0'), rights = tick([before ?? '', terms, after ?? '']), improve = tick([t('improve')]), said = el('p.muted', t('drop'));
  Object.assign(pick, { type: 'file', accept: 'video/*,audio/*,.mov,.m4a,.aac,.opus,.flac', hidden: true });
  const zone = el('div.zone', button(t('choose'), () => pick.click(), '', 'media'), said, pick), rest = el('div.stack', name.row, note.row, rights.row, improve.row);
  rest.hidden = true;
  const go = act('send', async () => {
    if (!file || !rights.box.checked || going) return;
    await start(u, file, { title: name.get() || file.name, note: note.get(), seconds, improve: improve.box.checked });
  }, 'primary');
  const sync = () => { go.disabled = !file || !rights.box.checked || !!going; };
  rights.box.onchange = sync;
  const take = async (f: File | undefined) => {
    if (!f) return;
    const my = ++turn, no = (w: Word) => { file = null; rest.hidden = true; said.textContent = t(w); said.className = 'warn'; sync(); };
    if (!jobs.typeOf(f)) return no('wrongKind');
    if (!f.size) return no('empty');
    if (f.size > jobs.MAX_BYTES) return no('tooBig');
    said.className = 'muted'; said.textContent = t('reading') + '…';
    const s = await length(f);
    if (my !== turn) return;
    if (!s) return no('unread');
    if (s > jobs.MAX_SECONDS + 1) return no('tooLong');
    [file, seconds] = [f, s];
    said.textContent = `${f.name} · ${minutes(s)} · ${(f.size / 1e6).toFixed(1)} MB`;
    if (!name.get()) name.box.value = f.name.replace(/\.\w+$/, '').slice(0, 100);
    rest.hidden = false;
    sync();
  };
  pick.onchange = () => { void take(pick.files?.[0]); pick.value = ''; };
  zone.ondragover = e => { e.preventDefault(); zone.classList.add('over'); };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = e => { e.preventDefault(); zone.classList.remove('over'); void take(e.dataTransfer?.files[0]); };
  sync();
  return el('section.card', el('h1', t('newVideo')), zone, rest, el('div.acts', button(t('cancel'), toHome), go));
}
const toHome = () => { page = { at: 'home' }; draw(); };
async function start(u: User, file: File, d: { title: string; note: string; seconds: number; improve: boolean }): Promise<void> {
  carry(u, await jobs.newJob(u.uid, file, d), file);
}
/** A new upload, or one that was interrupted. */
function carry(u: User, id: string, file: File): void {
  const stop = new AbortController(), my: NonNullable<typeof going> = { stop, id, part: 0, phase: 'waiting', since: Date.now() }, slow = setInterval(() => paint(), 3000);
  going = my;
  toHome();
  void jobs.upload(id, u.uid, file, (phase, part) => { if (phase !== my.phase) my.since = Date.now(); [my.phase, my.part] = [phase, part]; paint(); }, stop.signal).then(() => toast(t('done')), async (e: unknown) => {
    if (stop.signal.aborted) { if (user) { await jobs.drop(id).catch(() => {}); toast(t('stopped')); } } else fail(e);
  }).finally(() => { clearInterval(slow); if (going === my) going = null; if (page.at !== 'new') draw(); });
}

function one(j: Job): HTMLElement {
  const box = el('section.card', el('div.job-head', el('h1', j.title), chip(j)));
  if (j.status === 'sending') { 
    if (going?.id === j.id) { box.append(sending()!); return box; }
    const pick = el<'input'>('input'), said = el('p.muted', t('unfinished') + ' ' + t('sameFile', j.fileName));
    Object.assign(pick, { type: 'file', hidden: true });
    pick.onchange = () => { const f = pick.files?.[0]; pick.value = ''; if (!f || !user || going) return; if (f.size !== j.size || f.name !== j.fileName) { said.textContent = t('otherFile', j.fileName); said.className = 'warn'; } else carry(user, j.id, f); };
    box.append(said, pick, el('div.acts', act('remove', async () => { await jobs.drop(j.id); toHome(); }), button(t('goOn'), () => pick.click(), 'primary')));
  }
  else if (j.status === 'sent' || j.status === 'approved' || j.status === 'change') {
    const v = el<'video'>('video'), save = el<'a'>('a.btn', t('download'));
    v.controls = v.playsInline = true;
    v.preload = 'metadata';
    const watch = el('div.stack', v, save);
    void jobs.finished(j.id).then(l => { if ('url' in l) { v.src = l.url; save.href = l.url; } else watch.replaceChildren(el('p.muted', t(l.gone ? 'gone' : 'later'))); }, () => toast(t('playFail'), true));
    v.onerror = () => toast(t('playFail'), true);
    box.append(watch);
    if (j.status === 'sent') {
      const what = field('whatChange', { max: 2000, area: true }), ask = form(act('ask', async () => { if (!what.get()) { what.box.focus(); return; } await jobs.askChange(j.id, what.get()); }, 'primary'), what.row);
      ask.hidden = true;
      box.append(el('div.acts', button(t('wantChange'), () => { ask.hidden = false; what.box.focus(); }), act('yes', () => jobs.approve(j.id), 'primary', 'check')), ask);
    } else box.append(el('p.muted', j.status === 'approved' ? t('thanks') : t('asked', j.change ?? '')));
  } else box.append(el('p.muted', t('working')));
  return box;
}

function draw(): void {
  apply();
  document.title = 'Ayah Studio';
  if (user === undefined) return;
  if (!user) return frame(signIn());
  if (!user.emailVerified) return frame(confirmEmail(user));
  if (person === undefined) return frame(el('p.muted', '…'));
  if (!person) return frame(about(user));
  if (!person.approved) return frame(el('section.card', el('h1', t('waiting')), el('p.muted', t('waitingText'))));
  if (page.at === 'new') return frame(send(user));
  const at = page, j = at.at === 'job' ? mine?.find(x => x.id === at.id) : undefined;
  if (j) return frame(el('div', button(t('back'), toHome, 'plain')), one(j));
  frame(...home(person));
}
function enter(u: User): void {
  off.forEach(f => f());
  off = []; person = undefined; mine = null; page = { at: 'home' };
  draw();
  if (!u.emailVerified) return;
  let jobsOn = false;
  off.push(jobs.watchPerson(u.uid, p => {
    const was = person;
    person = p;
    if (p?.approved && !jobsOn) { jobsOn = true; off.push(jobs.watchMine(u.uid, seen, fail)); }
    if (!was || !p || was.approved !== p.approved) draw();
  }, fail));
}
/** Redraws only for what is on screen: never while a form is being filled in, or the video on screen is playing. */
function seen(list: Job[]): void {
  const at = page, was = at.at === 'job' ? mine?.find(j => j.id === at.id) : null, now = at.at === 'job' ? list.find(j => j.id === at.id) : null;
  mine = list;
  if (at.at === 'home' || (at.at === 'job' && (was?.status !== now?.status || was?.title !== now?.title))) draw();
}
addEventListener('beforeunload', e => { if (going) e.preventDefault(); });

apply();
if (!ready) frame(el('section.card', el('h1', t('notSetUp'))));
else void Promise.all([import('../src/cloud/firebase.ts'), import('../src/cloud/jobs.ts')]).then(([a, b]) => {
  [fb, jobs] = [a, b];
  fb.onUser(u => { user = u; if (u) enter(u); else { off.forEach(f => f()); off = []; person = undefined; mine = null; joining = false; draw(); } });
}).catch(e => { console.error(e); frame(el('section.card', el('h1', t(navigator.onLine ? 'wrong' : 'offline')), button('↻', () => location.reload()))); });
