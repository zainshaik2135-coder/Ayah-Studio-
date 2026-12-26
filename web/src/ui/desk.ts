// Clients (admin only): who waits for approval, what is to do, what was sent.
import { allow, erase, hasLook, move, openJob, problem, watchJobs, watchPeople, type Client, type DeskJob } from '../cloud/desk.ts';
import type { Status } from '../cloud/jobs.ts';
import { Modal, button, choices, confirmBox, el, iconButton, notice, setText, toast } from './kit.ts';

const LABEL: Record<Status, string> = { sending: 'Client is uploading', uploaded: 'Waits for Nano', captioning: 'Nano is listening', ready: 'Ready to edit', change: 'Change asked', failed: 'Nano failed', sent: 'Waits for the client', approved: 'Approved', erasing: 'Being deleted' };
const VIEWS = { todo: ['change', 'ready', 'failed', 'captioning', 'uploaded', 'sending'], sent: ['sent'], done: ['approved', 'erasing'] } as const satisfies Record<string, readonly Status[]>;
type View = keyof typeof VIEWS | 'people';
const clock = (s: number): string => { const n = Math.round(s); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const day = (t: { toDate(): Date } | null): string => t?.toDate().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) ?? '';

export function deskScreen(back: () => void, open: (project: string) => Promise<void>): { root: HTMLElement; stop: () => void } {
  let view: View = 'todo', people: Client[] = [], jobs: DeskJob[] = [], got = 0;
  const list = el('div.desk-list'), root = el('main.home.desk'), problems = new Map<string, string>(), fail = (e: Error) => { console.error(e); notice('Clients could not be loaded', e.message); };
  const act = (what: Promise<unknown>) => void what.catch((e: Error) => { console.error(e); notice('That did not work', e.message); });
  const tabs = choices<View>([{ value: 'todo', label: 'To do' }, { value: 'sent', label: 'Sent' }, { value: 'done', label: 'Approved' }, { value: 'people', label: 'People' }], () => view, v => { view = v; draw(); });
  root.append(el('div.desk-head', iconButton('Back to projects', 'back', back), el('h2', 'Clients')), tabs, list);

  const nameOf = (uid: string) => people.find(p => p.uid === uid)?.name ?? 'Someone';
  async function edit(j: DeskJob): Promise<void> {
    const m = new Modal('Opening ' + j.title, true), words = el('p.muted', 'One moment');
    m.body.append(words);
    try { const id = await openJob(j, nameOf(j.owner), t => setText(words, t)); m.close(); await open(id); } catch (e) { m.close(); console.error(e); notice("Couldn't open this job", (e as Error).message); }
  }
  const tell = (j: DeskJob) => {
    const p = people.find(x => x.uid === j.owner), text = p?.lang === 'ar' ? `السلام عليكم ${p.name}، مقطع "${j.title}" جاهز. تجده في بوابة Ayah Studio.` : `Assalamu alaikum ${p?.name ?? ''}, your video "${j.title}" is ready. You will find it in the Ayah Studio portal.`;
    act(navigator.clipboard.writeText(text).then(() => toast('Message copied')));
  };
  function row(j: DeskJob): HTMLElement {
    const acts = el('div.desk-acts');
    if (j.status === 'ready' || j.status === 'change' || j.status === 'sent') acts.append(button('Open in editor', () => void edit(j), j.status === 'sent' ? '' : 'primary'));
    if (j.status === 'failed') {
      acts.append(button('Try again', () => { problems.delete(j.id); act(move(j.id, 'uploaded')); }, 'primary'), button('Open without captions', () => void edit(j)));
      if (!problems.has(j.id)) { problems.set(j.id, ''); act(problem(j.id).then(t => { problems.set(j.id, t); draw(); })); }
    }
    if (j.status === 'sent') acts.append(button('Copy message', () => tell(j)));
    if (j.status !== 'erasing') acts.append(iconButton('Delete this job', 'trash', () => confirmBox('Delete this job?', `"${j.title}" by ${nameOf(j.owner)}: their file, the captions and the finished video are deleted for both of you. This cannot be undone. The Nano helper does it when it is running.`, 'Delete', () => act(erase(j)), true)));
    return el('div.desk-row', el('div.names', el('b', j.title), el('small', `${nameOf(j.owner)} · ${clock(j.seconds)} · ${day(j.createdAt)}`)), el(`span.desk-state.${j.status}`, LABEL[j.status]),
      j.note ? el('p', 'Note: ' + j.note) : null, j.status === 'change' && j.change ? el('p.desk-change', 'Change: ' + j.change) : null, j.status === 'failed' && problems.get(j.id) ? el('p.desk-change', problems.get(j.id)!) : null, acts);
  }
  function person(p: Client): HTMLElement {
    const now = new Date(), s = jobs.filter(j => { const d = j.createdAt?.toDate(); return j.owner === p.uid && j.status !== 'sending' && d?.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); }).reduce((n, j) => n + j.seconds, 0);
    const look = el('small', '');
    if (p.approved) act(hasLook(p.uid).then(y => setText(look, y ? 'Has a template' : 'No template yet')));
    return el('div.desk-row', el('div.names', el('b', p.name), el('small', [p.email, p.page].filter(Boolean).join(' · ')), look), el('span.desk-state', p.approved ? `${Math.ceil(s / 60)} min this month` : 'Waits for you'),
      el('div.desk-acts', p.approved ? button('Block', () => confirmBox('Block this client?', `${p.name} can no longer send videos. What they sent stays.`, 'Block', () => act(allow(p.uid, false)), true)) : button('Approve', () => act(allow(p.uid, true)), 'primary')));
  }
  function draw(): void {
    tabs.refresh();
    const wait = people.filter(p => !p.approved).length, todo = jobs.filter(j => (VIEWS.todo as readonly Status[]).includes(j.status)).length, b = tabs.querySelectorAll('button');
    setText(b[0]!.lastElementChild as HTMLElement ?? b[0]!, `To do ${todo || ''}`.trim());
    setText(b[3]!.lastElementChild as HTMLElement ?? b[3]!, wait ? `People, ${wait} new` : 'People');
    if (got < 2) { list.replaceChildren(el('p.muted', 'Loading')); return; }
    const at = view, rows = at === 'people' ? [...people].sort((x, y) => Number(x.approved) - Number(y.approved)).map(person)
      : jobs.filter(j => (VIEWS[at] as readonly Status[]).includes(j.status)).sort((x, y) => (VIEWS[at] as readonly Status[]).indexOf(x.status) - (VIEWS[at] as readonly Status[]).indexOf(y.status)).map(row);
    list.replaceChildren(...(rows.length ? rows : [el('div.none', el('b', at === 'people' ? 'Nobody has signed up yet' : 'Nothing here'))]));
  }
  let a = true, c = true;
  const off = [watchPeople(p => { people = p; if (a) { a = false; got++; } draw(); }, fail), watchJobs(j => { jobs = j; if (c) { c = false; got++; } draw(); }, fail)];
  draw();
  return { root, stop: () => off.forEach(f => f()) };
}
