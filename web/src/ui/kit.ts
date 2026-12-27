// Small building blocks of every screen: elements, icons (the app's own drawings), buttons, dialogs, sliders, colours.
import type { Field } from '../rules/style.ts';
import { format, normalize } from '../rules/style.ts';

type Child = Node | string | null | undefined | false;
export function el<K extends keyof HTMLElementTagNameMap = 'div'>(spec: string, ...children: Child[]): HTMLElementTagNameMap[K] {
  const [tag, ...cls] = spec.split('.');
  const e = document.createElement(tag || 'div');
  if (cls.length) e.className = cls.join(' ');
  e.append(...children.filter((c): c is Node | string => !!c || c === ''));
  return e as HTMLElementTagNameMap[K];
}
export const show = (e: HTMLElement, on: boolean): void => { if (e.hidden === on) e.hidden = !on; };
export const setText = (e: HTMLElement, t: string): void => { if (e.textContent !== t) e.textContent = t; };

// ---------------------------------------------------------------- icons on a 24 x 24 grid
type P = number[];
const at = (p: P, i: number): [number, number] => { const n = p.length / 2, k = ((i % n) + n) % n; return [p[k * 2]!, p[k * 2 + 1]!]; };
const line = (...p: P): string => 'M' + p.map((v, i) => (i % 2 ? v : (i ? 'L' : '') + v + ' ')).join('');
function corner(a: [number, number], b: [number, number], c: [number, number], r: number): string {
  const to = (q: [number, number]) => { const d = Math.hypot(q[0] - b[0], q[1] - b[1]) || 1, k = Math.min(r, d / 2) / d; return `${b[0] + (q[0] - b[0]) * k} ${b[1] + (q[1] - b[1]) * k}`; };
  return `L${to(a)}Q${b[0]} ${b[1]} ${to(c)}`;
}
const bend = (r: number, ...p: P): string => { let s = `M${p[0]} ${p[1]}`; for (let i = 1; i < p.length / 2 - 1; i++) s += corner(at(p, i - 1), at(p, i), at(p, i + 1), r); return s + `L${p.at(-2)} ${p.at(-1)}`; };
const shape = (r: number, ...p: P): string => { const a = at(p, -1), b = at(p, 0); let s = `M${(a[0] + b[0]) / 2} ${(a[1] + b[1]) / 2}`; for (let i = 0; i < p.length / 2; i++) s += corner(at(p, i - 1), at(p, i), at(p, i + 1), r); return s + 'Z'; };
const box = (x: number, y: number, w: number, h: number, r = 2.4): string => shape(r, x, y, x + w, y, x + w, y + h, x, y + h);
const ring = (x: number, y: number, r: number): string => `M${x + r} ${y}A${r} ${r} 0 1 1 ${x - r} ${y}A${r} ${r} 0 1 1 ${x + r} ${y}`;
const dot = (x: number, y: number): string => line(x, y - 0.1, x, y + 0.1);
const cc = (x: number): string => `M${x + 2.05} ${14.05}A2.9 2.9 0 1 1 ${x + 2.05} ${9.95}`;
const picture = bend(1.4, 3.5, 17, 9, 11, 14, 16, 17, 13, 20.5, 16.5), speaker = shape(1, 3, 9, 7, 9, 12.5, 4.5, 12.5, 19.5, 7, 15, 3, 15);
/** [lines, solid parts] */
const ICONS = {
  plus: [line(12, 5, 12, 19) + line(5, 12, 19, 12)], minus: [line(5, 12, 19, 12)], back: [line(14.5, 5.5, 8, 12, 14.5, 18.5)], next: [line(9.5, 5.5, 16, 12, 9.5, 18.5)],
  down: [line(5.5, 9.5, 12, 16, 18.5, 9.5)], swap: [line(4, 8, 19, 8) + line(15, 4, 19, 8, 15, 12) + line(20, 16, 5, 16) + line(9, 12, 5, 16, 9, 20)],
  volume: [speaker + line(16, 9, 17.5, 12, 16, 15) + line(19, 6, 21.5, 12, 19, 18)], mute: [speaker + line(16.5, 9.5, 21.5, 14.5) + line(21.5, 9.5, 16.5, 14.5)],
  close: [line(6, 6, 18, 18) + line(18, 6, 6, 18)], undo: [line(9, 4.5, 4, 9.5, 9, 14.5) + bend(5, 4, 9.5, 20, 9.5, 20, 19.5, 12, 19.5)], redo: [line(15, 4.5, 20, 9.5, 15, 14.5) + bend(5, 20, 9.5, 4, 9.5, 4, 19.5, 12, 19.5)],
  export: [line(12, 15, 12, 3.5) + line(7.5, 8, 12, 3.5, 16.5, 8) + bend(2.6, 4, 15, 4, 20.5, 20, 20.5, 20, 15)],
  trash: [line(4, 6.5, 20, 6.5) + bend(1.6, 9, 6.5, 9, 3.5, 15, 3.5, 15, 6.5) + bend(2.2, 6, 6.5, 7, 20.5, 17, 20.5, 18, 6.5) + line(10, 11, 10, 16) + line(14, 11, 14, 16)],
  canvas: [line(6.5, 2.5, 6.5, 17.5, 21.5, 17.5) + line(2.5, 6.5, 17.5, 6.5, 17.5, 21.5)], lock: [box(5, 10.5, 14, 10) + 'M8 10.5V7.5a4 4 0 0 1 8 0V10.5'], split: [line(12, 3, 12, 21) + line(4.5, 8, 8.5, 12, 4.5, 16) + line(19.5, 8, 15.5, 12, 19.5, 16)], duplicate: [box(8.5, 8.5, 12, 12) + bend(2.4, 5.5, 15.5, 3.5, 15.5, 3.5, 3.5, 15.5, 3.5, 15.5, 5.5)],
  captions: [box(2.5, 5, 19, 14) + cc(9) + cc(15.6)], style: [line(2.5, 19, 7.5, 5, 12.5, 19) + line(4.4, 14, 10.6, 14) + ring(17.2, 15.6, 3.2) + line(20.4, 11.5, 20.4, 19)],
  pick: [line(4, 20, 6, 18, 14, 10) + line(12, 8, 16, 12) + line(14, 10, 18, 6, 20, 6, 20, 4, 18, 4, 18, 6)],
  effects: [line(3.5, 20.5, 13, 11), shape(0.6, 16.5, 2.5, 17.7, 6.3, 21.5, 7.5, 17.7, 8.7, 16.5, 12.5, 15.3, 8.7, 11.5, 7.5, 15.3, 6.3) + shape(0.3, 7, 3, 7.7, 5.3, 10, 6, 7.7, 6.7, 7, 9, 6.3, 6.7, 4, 6, 6.3, 5.3) + shape(0.3, 19, 14.5, 19.6, 16.4, 21.5, 17, 19.6, 17.6, 19, 19.5, 18.4, 17.6, 16.5, 17, 18.4, 16.4)],
  transition: [box(2.5, 4.5, 19, 15), shape(0.6, 14.2, 4.5, 19.1, 4.5, 21.5, 6.9, 21.5, 17.1, 19.1, 19.5, 9.8, 19.5)],
  words: [box(1.8, 8, 5.8, 7, 1.8) + box(16.4, 8, 5.8, 7, 1.8) + line(9.6, 19, 14.4, 19), box(9.1, 8, 5.8, 7, 1.8)],
  spark: ['', shape(1.2, 10, 4, 12.4, 11.6, 20, 14, 12.4, 16.4, 10, 24, 7.6, 16.4, 0, 14, 7.6, 11.6) + shape(0.5, 19, 0, 20.2, 3.8, 24, 5, 20.2, 6.2, 19, 10, 17.8, 6.2, 14, 5, 17.8, 3.8)],
  templates: [box(3, 3, 7, 7) + box(14, 3, 7, 7) + box(3, 14, 7, 7) + box(14, 14, 7, 7)],
  play: ['', shape(2.2, 7, 3.5, 21, 12, 7, 20.5)], pause: ['', shape(1.4, 6, 4.5, 10, 4.5, 10, 19.5, 6, 19.5) + shape(1.4, 14, 4.5, 18, 4.5, 18, 19.5, 14, 19.5)],
  arrow: [line(4, 12, 20, 12) + line(14, 6, 20, 12, 14, 18)], arrowleft: [line(20, 12, 4, 12) + line(11, 5, 4, 12, 11, 19)],
  rewind: [line(4, 4.5, 4, 9.5, 9, 9.5) + bend(6.5, 4.5, 9.5, 6.5, 4.5, 20, 4.5, 20, 20, 6, 20, 4.5, 16)], shield: [shape(2, 12, 2.8, 20, 6, 20, 14.5, 12, 21.2, 4, 14.5, 4, 6)],
  book: [line(12, 7, 12, 20.5) + bend(2.5, 12, 7, 9, 4.5, 3, 4.5, 3, 18, 9, 18, 12, 20.5) + bend(2.5, 12, 7, 15, 4.5, 21, 4.5, 21, 18, 15, 18, 12, 20.5)],
  check: [line(4.5, 12.5, 9.5, 17.5, 19.5, 7)], more: [dot(5, 12) + dot(12, 12) + dot(19, 12)], video: [box(2.5, 6, 13, 12) + bend(1.4, 15.5, 10.5, 21.5, 7, 21.5, 17, 15.5, 13.5)],
  image: [box(3, 4, 18, 16) + picture], background: [box(3, 4, 18, 16) + picture + dot(16, 8.5)], audio: [line(9, 17.5, 9, 5.5, 20, 3.5, 20, 15.5) + ring(6.5, 17.5, 2.5) + ring(17.5, 15.5, 2.5)],
  warning: [shape(2.4, 12, 3, 22.5, 20.5, 1.5, 20.5) + line(12, 9.5, 12, 13.5) + dot(12, 17)], media: [box(3, 4, 18, 16) + line(3.5, 8.5, 20.5, 8.5), shape(0.8, 10, 11, 15.5, 14.2, 10, 17.4)],
} satisfies Record<string, readonly string[]>;
export type IconName = keyof typeof ICONS;
export const iconPaths = (name: IconName): readonly [Path2D, Path2D] => { const i = ICONS[name] as readonly string[]; return [new Path2D(i[0] ?? ''), new Path2D(i[1] ?? '')]; };
export function icon(name: IconName): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), [lines, solid] = ICONS[name] as readonly string[];
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.classList.add('icon');
  if (lines) { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', lines); s.append(p); }
  if (solid) { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', solid); p.classList.add('solid'); s.append(p); }
  return s;
}

// ---------------------------------------------------------------- buttons
export function button(text: string, act: () => void, cls = '', ic?: IconName): HTMLButtonElement {
  const b = el<'button'>('button.btn' + (cls ? '.' + cls.split(' ').join('.') : ''), ic && icon(ic), el('span', text));
  b.type = 'button';
  b.onclick = act;
  return b;
}
export function iconButton(tip: string, ic: IconName, act: () => void, cls = ''): HTMLButtonElement {
  const b = el<'button'>('button.btn.ico' + (cls ? '.' + cls.split(' ').join('.') : ''), icon(ic));
  b.type = 'button';
  b.title = tip;
  b.ariaLabel = tip;
  b.onclick = act;
  return b;
}
export const setIcon = (b: HTMLElement, ic: IconName, tip: string): void => {
  if (b.dataset['icon'] === ic) return;
  b.dataset['icon'] = ic;
  b.querySelector('svg')?.replaceWith(icon(ic));
  b.title = tip;
  b.ariaLabel = tip;
};
export interface Option<T> { value: T; label?: string; icon?: IconName; tip?: string }
/** A row of choices, one lit. */
export function choices<T>(options: readonly Option<T>[], get: () => T, pick: (v: T) => void, cls = 'pills'): HTMLElement & { refresh(): void } {
  const buttons = options.map(o => {
    const b = el<'button'>('button.opt', o.icon && icon(o.icon), o.icon && o.label ? el('span', o.label) : o.label);
    b.type = 'button';
    if (o.tip) { b.title = o.tip; b.ariaLabel = o.tip; }
    b.onclick = () => { pick(o.value); refresh(); };
    return b;
  });
  const refresh = () => { const v = get(); options.forEach((o, i) => { const on = o.value === v; buttons[i]!.classList.toggle('on', on); buttons[i]!.ariaPressed = String(on); }); };
  refresh();
  const box = el('div.' + cls.split(' ').join('.'), ...buttons);
  // a mouse wheel moves a line of chips sideways, and at its end the panel again
  if (cls.includes('chips')) box.addEventListener('wheel', e => { const was = box.scrollLeft; if (e.ctrlKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; box.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 16 : 1); if (box.scrollLeft !== was) { e.preventDefault(); e.stopPropagation(); } }, { passive: false });
  return Object.assign(box, { refresh });
}

// ---------------------------------------------------------------- dialogs
const modals: Modal[] = [];
export class Modal {
  readonly body = el('div.modal-body');
  readonly actions = el('div.modal-actions');
  readonly head = el('div.modal-head');
  onclose: () => void = () => {};
  private readonly dialog = el<'dialog'>('dialog.modal');
  readonly locked: boolean;
  constructor(title: string, locked = false, cls = '') {
    if (cls) this.dialog.classList.add(cls);
    this.locked = locked;
    this.head.append(el('h2', title));
    if (!locked) this.head.append(iconButton('Close', 'close', () => this.close()));
    this.dialog.append(this.head, this.body, this.actions);
    this.dialog.addEventListener('cancel', e => { e.preventDefault(); if (!locked) this.close(); });
    this.dialog.addEventListener('pointerdown', e => { if (e.target === this.dialog && !locked) this.close(); });
    document.body.append(this.dialog);
    this.dialog.showModal();
    modals.push(this);
  }
  close(): void {
    const i = modals.indexOf(this);
    if (i < 0) return;
    modals.splice(i, 1);
    this.dialog.close();
    this.dialog.remove();
    this.onclose();
  }
}
export const modalOpen = (): boolean => modals.length > 0;
export function notice(title: string, message: string): void {
  const m = new Modal(title);
  m.body.append(el('p.muted', message));
  const ok = button('Got it', () => m.close(), 'primary');
  m.actions.append(ok);
  ok.focus();
}
export function confirmBox(title: string, message: string, yes: string, act: () => void, danger = false): void {
  const m = new Modal(title);
  m.body.append(el('p.muted', message));
  m.actions.append(button('Cancel', () => m.close()), button(yes, () => { m.close(); act(); }, danger ? 'danger' : 'primary'));
}
/** A searchable list in a dialog. */
export function pickList<T>(title: string, items: readonly { value: T; title: string; sub?: string; lead?: string; key?: string; head?: string; extra?: HTMLElement }[], current: T | null, pick: (v: T) => void, search?: string): void {
  const m = new Modal(title), plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
  let head = '';
  const rows = items.map(i => {
    const r = el<'button'>('button.list-row' + (i.value === current ? '.on' : ''), i.lead !== undefined && el('span.lead', i.lead), el('span.names', el('b', i.title), i.sub && el('small', i.sub)), i.extra);
    r.type = 'button';
    r.onclick = () => { m.close(); pick(i.value); };
    if (i.head && i.head !== head) { head = i.head; m.body.append(el('div.list-head', head)); }
    m.body.append(r);
    return { r, key: plain([i.lead, i.title, i.sub, i.key, i.head].join(' ')) };
  });
  if (search) {
    const f = el<'input'>('input.field');
    f.type = 'search';
    f.placeholder = search;
    f.oninput = () => {
      const q = plain(f.value);
      for (const { r, key } of rows) show(r, key.includes(q));
      for (const h of m.body.querySelectorAll<HTMLElement>('.list-head')) show(h, !q);
    };
    m.head.after(f);
    if (matchMedia('(pointer: fine)').matches) f.focus();
  }
  rows.find((_, i) => items[i]!.value === current)?.r.scrollIntoView({ block: 'center' });
}
let toastTimer = 0;
export function toast(text: string, warn = false): void {
  document.querySelector('.toast')?.remove();
  const t = el('div.toast' + (warn ? '.warn' : ''), text);
  t.role = 'status';
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.remove(), 2400);
}

// ---------------------------------------------------------------- settings
export function slider(min: number, max: number, step: number, value: number, change: (v: number) => void): HTMLInputElement {
  const s = el<'input'>('input.slider');
  s.type = 'range';
  Object.assign(s, { min: String(min), max: String(max), step: String(step), value: String(value) });
  const paint = () => s.style.setProperty('--at', `${((Number(s.value) - min) / (max - min)) * 100}%`);
  s.addEventListener('input', () => { paint(); change(Number(s.value)); });
  s.addEventListener('set', paint);
  paint();
  return s;
}
/** Something is being dragged on the picture: panels wait with building themselves anew. */
export const hands = { dragging: false };
export const setSlider = (s: HTMLInputElement, v: number): void => { if (document.activeElement === s && s.matches(':active')) return; s.value = String(v); s.dispatchEvent(new Event('set')); };
export function row(label: string, ...content: Child[]): HTMLElement { return el('div.row', el('div.row-head', el('span.label', label)), ...content); }
export function numberRow(label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, text: (v: number) => string, cls = ''): HTMLElement & { refresh(): void } {
  const value = el('span.value', text(get())), s = slider(min, max, step, get(), v => { set(v); value.textContent = text(v); });
  s.ariaLabel = label;
  return Object.assign(el('div.row.number' + cls, el('span.label', label), s, value), { refresh: () => { setSlider(s, get()); setText(value, text(get())); } });
}
export function toggle(label: string, on: boolean, change: (on: boolean) => void): HTMLElement {
  const i = el<'input'>('input.switch');
  i.type = 'checkbox';
  i.role = 'switch';
  i.checked = on;
  i.onchange = () => change(i.checked);
  return el('label.row.row-toggle', el('span.label', label), i);
}
export function textRow(label: string, value: string, change: (v: string) => void, multiline = false, placeholder = ''): HTMLElement {
  const f = multiline ? el<'textarea'>('textarea.field') : el<'input'>('input.field');
  f.value = value;
  f.placeholder = placeholder;
  f.dir = 'auto';
  f.addEventListener('input', () => change(f.value));
  return el('label.row', el('span.label', label), f);
}
/** The control for one setting of the schema. */
export function fieldRow(f: Field, value: string, change: (v: string, rebuild: boolean) => void, own = false): HTMLElement {
  if (f.kind === 'number') return numberRow(f.label, f.min, f.max, f.step, () => Number(value), v => { value = format(v); change(value, false); }, v => format(v) + f.unit);
  if (f.kind === 'toggle') return toggle(f.label, value === '1', on => change(on ? '1' : '0', true));
  if (f.kind === 'color') return colourRow(f.label, value, hex => change(hex, false));
  if (f.options.join() === 'Off,On') return toggle(f.label, value === 'On', on => change(on ? 'On' : 'Off', true));
  const r = row(f.label, choices(f.options.map(o => ({ value: o, label: o })), () => value, v => { value = v; change(v, true); }));
  if (own) r.classList.add('own');
  return r;
}

const hsv = (h: number, s: number, v: number): string => {
  const f = (n: number) => { const k = (n + h * 6) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255); };
  return '#' + [f(5), f(3), f(1)].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
};
function toHsv(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number], mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  const h = !d ? 0 : mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, mx ? d / mx : 0, mx];
}
const HEX: Field = { key: '', label: '', group: '', kind: 'color', def: '', trDef: '', min: 0, max: 0, step: 1, unit: '', options: [], arabic: true, translation: true };
export function colourPicker(value: string, change: (hex: string) => void, extra?: HTMLElement): HTMLElement {
  let [h, s, v] = toHsv(value), pending = 0;
  const square = el('div.cp-square', el('i')), hue = el('div.cp-hue', el('i')), swatch = el('span.cp-swatch'), text = el<'input'>('input.field');
  text.maxLength = 7;
  text.ariaLabel = 'Colour code';
  const paint = () => {
    const c = hsv(h, s, v);
    square.style.setProperty('--hue', hsv(h, 1, 1));
    (square.firstChild as HTMLElement).style.cssText = `left:${s * 100}%;top:${(1 - v) * 100}%`;
    (hue.firstChild as HTMLElement).style.left = `${h * 100}%`;
    swatch.style.background = c;
    if (document.activeElement !== text) text.value = c;
  };
  const tell = () => { pending = 0; change(hsv(h, s, v)); };
  const drag = (e: HTMLElement, put: (x: number, y: number) => void) => {
    const move = (p: PointerEvent) => {
      const r = e.getBoundingClientRect();
      put(Math.min(1, Math.max(0, (p.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (p.clientY - r.top) / r.height)));
      paint();
      pending ||= window.setTimeout(tell, 50);
    };
    e.onpointerdown = p => { e.setPointerCapture(p.pointerId); e.onpointermove = move; move(p); };
    e.onpointerup = e.onpointercancel = () => { e.onpointermove = null; clearTimeout(pending); tell(); };
  };
  // Next to pure white (or a grey) the finger means exactly that.
  drag(square, (x, y) => { s = x < 0.05 ? 0 : x; v = y < 0.05 ? 1 : 1 - y; });
  drag(hue, x => { h = Math.min(x, 0.9999); });
  text.onchange = () => { const c = normalize(HEX, text.value.startsWith('#') ? text.value.trim() : '#' + text.value.trim()); if (c) { [h, s, v] = toHsv(c); change(c); } text.blur(); paint(); };
  paint();
  return el('div.cp', square, hue, el('div.cp-row', swatch, text, extra));
}

const openColours = new Set<string>();
/** A colour as one line; the picker opens under it. */
export function colourRow(label: string, value: string, change: (hex: string) => void, extra?: HTMLElement): HTMLElement {
  const swatch = el('span.cp-swatch'), code = el('span.value'), line = el<'button'>('button.colour-line', el('span.label', label), swatch, code, icon('down')), box = el('div.row.colour', el('div.colour-head', line, extra));
  let picker: HTMLElement | null = null;
  const paint = (hex: string) => { value = hex; swatch.style.background = hex; code.textContent = hex.toUpperCase(); };
  const open = (on: boolean) => {
    if (on) openColours.add(label); else openColours.delete(label);
    picker?.remove();
    picker = on ? colourPicker(value, hex => { paint(hex); change(hex); }) : null;
    if (picker) box.append(picker);
    line.classList.toggle('open', on);
    line.ariaExpanded = String(on);
  };
  line.type = 'button';
  line.onclick = () => { open(!picker); picker?.scrollIntoView({ block: 'nearest' }); };
  paint(value);
  open(openColours.has(label));
  return box;
}

/** A number of words: -, a bar, + and "Full ayah" (0). Half of the bar covers the small sizes most captions have. */
export function sizeBox(title: string, get: () => number, set: (n: number, first: boolean) => void, max: () => number): HTMLElement & { refresh(): void } {
  let last = 3, dragging = false;
  const count = el('b'), words = (p: number) => 1 + Math.round(p ** 2.4 * (Math.max(1, max()) - 1)), change = (n: number, drag = false) => {
    if (n === get()) return;
    if (get() > 0) last = get();
    const first = !drag || !dragging;
    dragging = drag;
    set(n, first);
    refresh();
  };
  const bar = slider(0, 1, 0.001, 0, v => change(words(v), true));
  bar.ariaLabel = title;
  bar.addEventListener('change', () => { dragging = false; refresh(); });
  const full = button('Full ayah', () => change(get() > 0 ? 0 : Math.min(last, max()))), less = iconButton('One word less', 'minus', () => change(get() > 0 ? get() - 1 : max()), 'sq'), more = iconButton('One word more', 'plus', () => change(Math.min(max(), get() + 1)), 'sq');
  const refresh = () => {
    const n = get(), m = Math.max(1, max());
    count.textContent = n ? String(n) : '';
    if (!dragging) setSlider(bar, n ? ((n - 1) / Math.max(1, m - 1)) ** (1 / 2.4) : 1);
    less.disabled = n === 1;
    more.disabled = !n || n >= m;
    full.classList.toggle('primary', n === 0);
  };
  return Object.assign(el('div.size', el('span.label', title), less, bar, more, count, full), { refresh });
}
