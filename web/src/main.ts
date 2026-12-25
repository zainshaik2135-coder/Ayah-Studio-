// Start: load the Quran data, show the projects, open the editor.
import { ratioName, ratioOf } from './rules/timeline.ts';
import { quran, scriptOf } from './quran/quran.ts';
import { store, type ProjectEntry } from './media/store.ts';
import { Library } from './media/library.ts';
import { ACCEPT, Editor } from './ui/editor.ts';
import { Modal, button, confirmBox, el, icon, iconButton, notice, toast } from './ui/kit.ts';

const app = document.getElementById('app')!;
let editor: Editor | null = null;

async function home(): Promise<void> {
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
  app.replaceChildren(el('main.home', el('div.brand', logo, el('span', 'AYAH STUDIO')), el('div.begin', button('Make a video', make, 'primary big guided', 'spark'), button('New project', create, 'primary big', 'plus')),
    el('h2', 'Your projects ', el('span.count', String(list.length))),
    problem ? el('p.muted', problem) : list.length ? el('ul.projects', ...list.map(card)) : el('div.none', el('span.none-icon', icon('media')), el('b', 'No projects yet'))));
}
/** The short way, on phones: files first, then ui/guide.ts. */
function make(): void {
  const i = el<'input'>('input');
  Object.assign(i, { type: 'file', multiple: true, accept: ACCEPT });
  i.onchange = async () => {
    const files = [...(i.files ?? [])], plain = (files.find(f => f.type.startsWith('audio')) ?? files[0])?.name.replace(/\.\w+$/, '').trim() ?? '';
    if (!files.length) return;
    const name = !plain || /^(vid|img|pxl|mov|dsc|screen|[\d\W_]+)/i.test(plain) ? 'Video ' + new Date().toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : plain.slice(0, 60);
    try { await openProject((await store.create(name)).metadata.id); } catch (e) { notice("Couldn't create the project", (e as Error).message); return; }
    await editor?.startGuide(files);
  };
  i.click();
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
async function openProject(id: string): Promise<void> {
  try {
    const doc = await store.open(id), lib = new Library(id);
    await Promise.all([lib.open(doc), quran.loadScript(scriptOf(doc.captionScript)), doc.captionLook.translationId ? quran.loadTranslation(doc.captionLook.translationId).catch(() => toast('The translation could not be loaded. Check your internet connection.', true)) : null]);
    editor = new Editor(doc, lib, () => void home());
    document.title = doc.metadata.name + ' - Ayah Studio';
    app.replaceChildren(editor.root);
    editor.relayout();
  } catch (e) { console.error(e); notice("Couldn't open the project", (e as Error).message); }
}
Object.defineProperty(window, 'ayah', { get: () => editor }); // for the automated tests

quran.load().then(home, (e: Error) => {
  app.replaceChildren(el('main.home', el('h2', 'Ayah Studio could not start'), el('p.muted', e.message), button('Try again', () => location.reload(), 'primary')));
});
if ('serviceWorker' in navigator && location.protocol === 'https:') void navigator.serviceWorker.register('sw.js').catch(() => {});
