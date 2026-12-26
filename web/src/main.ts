// Start: load the Quran data, show the projects, open the editor.
import { ratioName, ratioOf } from './rules/timeline.ts';
import { CONFIG, local } from './cloud/config.ts';
import { quran, scriptOf } from './quran/quran.ts';
import { store, type ProjectEntry } from './media/store.ts';
import { Library } from './media/library.ts';
import { Editor } from './ui/editor.ts';
import { Modal, button, confirmBox, el, icon, iconButton, notice, toast } from './ui/kit.ts';

const app = document.getElementById('app')!;
let editor: Editor | null = null;
/** Signing in: on the published site always, on this computer with ?cloud in the address. Without it nothing of the cloud is loaded. */
const gate = !!CONFIG.projectId && !local || new URLSearchParams(location.search).has('cloud');
let account: { admin: boolean; leave: () => void; email: string } | null = null, stopDesk: (() => void) | null = null;

async function home(): Promise<void> {
  release();
  stopDesk?.();
  stopDesk = null;
  editor = null;
  document.title = 'Ayah Studio';
  let list: ProjectEntry[] = [], problem = '';
  try { list = await store.list(); } catch (e) { problem = (e as Error).message; }
  const card = (p: ProjectEntry) => {
    const r = ratioOf(p.aspectRatio), f = el('span.ratio', icon('play'));
    f.style.cssText = r >= 1 ? `width:40px;height:${40 / r}px` : `width:${36 * r}px;height:36px`;
    const open = el<'button'>('button.project-open', el('span.thumb', f), el('span.names', el('b', p.name), el('small', `${ratioName(p.aspectRatio)}  ${new Date(p.updatedAtUnixMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`)));
    open.type = 'button';
    open.onclick = () => void openProject(p.id);
    return el('li.project', open, iconButton('Delete ' + p.name, 'trash', () => confirmBox('Delete project?', `"${p.name}" and its media will be removed from this device. This cannot be undone.`, 'Delete project', () => void store.remove(p.id).then(home, (e: Error) => notice("Couldn't delete the project", e.message)), true)));
  };
  const logo = el<'img'>('img');
  Object.assign(logo, { src: 'brand/mark.svg', alt: '' });
  app.replaceChildren(el('main.home', el('div.brand', logo, el('span', 'AYAH STUDIO'), el('span.grow'), account ? button('Sign out', account.leave, 'plain') : null),
    button('New project', create, 'primary big', 'plus'), account?.admin ? button('Clients', () => void desk(), 'big clients') : null,
    el('h2', 'Your projects ', el('span.count', String(list.length))),
    problem ? el('p.muted', problem) : list.length ? el('ul.projects', ...list.map(card)) : el('div.none', el('span.none-icon', icon('media')), el('b', 'No projects yet'))));
}
function create(): void {
  const m = new Modal('Create a project'), f = el<'input'>('input.field'), form = el<'form'>('form', el('label.row', el('span.label', 'Project name'), f));
  f.maxLength = 60;
  f.placeholder = 'e.g. Surah Al-Mulk';
  f.required = true;
  const go = async () => {
    if (!f.value.trim()) { f.focus(); return; }
    m.close();
    try { await openProject((await store.create(f.value)).metadata.id); } catch (e) { notice("Couldn't create the project", (e as Error).message); }
  };
  form.onsubmit = e => { e.preventDefault(); void go(); };
  m.body.append(form);
  m.actions.append(button('Cancel', () => m.close()), button('Create project', () => void go(), 'primary'));
  f.focus();
}
async function desk(): Promise<void> {
  try {
    const d = (await import('./ui/desk.ts')).deskScreen(() => void home(), openProject);
    stopDesk?.();
    stopDesk = d.stop;
    document.title = 'Clients - Ayah Studio';
    app.replaceChildren(d.root);
  } catch (e) { console.error(e); notice('Clients could not be opened', 'Check your internet connection and try again.'); }
}
/** Shows the sign-in until someone is signed in, then the projects. */
async function enter(): Promise<void> {
  const [fb, ui] = await Promise.all([import('./cloud/firebase.ts'), import('./ui/account.ts')]);
  let joining = false, who = '';
  const signIn = () => app.replaceChildren(ui.signInPage(joining, () => { joining = !joining; signIn(); }));
  const inside = async (u: import('./cloud/firebase.ts').User) => {
    let admin = false;
    try { admin = await (await import('./cloud/desk.ts')).isAdmin(u.uid); } catch { /* offline: the editor works, clients need the internet */ }
    if (who !== u.uid) return;
    account = { admin, leave: () => void fb.leave(), email: u.email ?? '' };
    await home();
  };
  fb.onUser(u => {
    if (u && who === u.uid) return;
    who = u?.uid ?? '';
    account = null;
    if (!u) { void editor?.save(); editor?.close(); release(); stopDesk?.(); stopDesk = null; editor = null; signIn(); } else if (!u.emailVerified) app.replaceChildren(ui.confirmPage(u, () => void inside(u))); else void inside(u);
  });
}
let opening = false, release = (): void => {};
/** A project is open in one tab at a time: two would write over each other's changes. False = another tab has it. */
async function claim(id: string): Promise<boolean> {
  release();
  if (!navigator.locks) return true;
  return new Promise(ok => {
    navigator.locks.request('ayah-project/' + id, { signal: AbortSignal.timeout(1500) }, () => new Promise<void>(done => { release = done; ok(true); })).catch(() => ok(false)); // a tab that was just closed or reloaded lets go within that time
  });
}
async function openProject(id: string): Promise<void> {
  if (opening) return; // a double click: one editor
  opening = true;
  try {
    if (!(await claim(id))) { notice('Open in another tab', 'This project is open in another tab. Go on there, or close it there first: changes in one would overwrite the other.'); return; }
    const doc = await store.open(id), lib = new Library(id);
    stopDesk?.();
    stopDesk = null;
    await Promise.all([lib.open(doc), quran.loadScript(scriptOf(doc.captionScript)), doc.captionLook.translationId ? quran.loadTranslation(doc.captionLook.translationId).catch(() => toast('The translation could not be loaded. Check your internet connection.', true)) : null]);
    editor = new Editor(doc, lib, () => void home());
    document.title = doc.metadata.name + ' - Ayah Studio';
    app.replaceChildren(editor.root);
    editor.relayout();
  } catch (e) { console.error(e); notice("Couldn't open the project", (e as Error).message); release(); } finally { opening = false; }
}
// A file dropped beside the editor (the projects, a dialog): the browser would leave the app and open it.
for (const k of ['dragover', 'drop'] as const) addEventListener(k, e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
Object.defineProperty(window, 'ayah', { get: () => editor }); // for the automated tests

quran.load().then(() => (gate ? enter() : home())).catch((e: Error) => {
  app.replaceChildren(el('main.home', el('h2', 'Ayah Studio could not start'), el('p.muted', e.message), button('Try again', () => location.reload(), 'primary')));
});
if ('serviceWorker' in navigator && location.protocol === 'https:') void navigator.serviceWorker.register('sw.js').catch(() => {});
