// Follow camera (web only): while an ayah is recited the camera goes close to the words being said, one after another, by
// their own times. It looks at the TEXT; the camera of the video is rules/camera.ts. Pure: preview and export are the same.
import { LINE_SHAPES, bend, onWall, reach, rowsOf, wallAxis, wallOf, wallRadius, type Curve, type Spot, type Wall } from './curve.ts';
import type { Effect } from './effects.ts';
import { between, type Shot } from './camera.ts';
import { ease } from './moves.ts';
import { clamp } from './timeline.ts';

/** A drawn word on the canvas (px), when it is said (seconds after the caption's start) and its line. */
export interface Word { x: number; y: number; w: number; h: number; line: number; start: number }
/** The words the camera shows together. */
export interface Stop { from: number; to: number; start: number; shot: Shot }
export interface Plan { stops: Stop[]; length: number; /** Seconds of the whole ayah at both ends. */ first: number; last: number; move: string; /** The moving film camera instead of stops. */ film?: Film }
export interface Look { shot: Shot; /** How far it is in: 0 = the whole ayah as it stands. */ on: number; /** How much each word is meant now, 0..1. */ lit: number[]; /** The stop it is at. */ stop: number; /** 0..1 since it left the one before. */ change: number; /** How much of the text shows (it comes and goes with the camera). */ alpha?: number; /** Words come out of the distance at this point of the canvas: above the line, so that none passes over another. */ deep?: [number, number]; /** The word that is stretched grows or glows, k = how much. */ hold?: { word: number; glow: boolean; k: number } }
export const WHOLE: Readonly<Shot> = { x: 0.5, y: 0.5, zoom: 1, angle: 0 };
/** Nothing is looked at for less: shorter words go together with their neighbour. */
const LEAST = 0.35, WIDE = 0.84, HIGH = 0.5, GLIDE = 0.55, JUMP = 0.16;
/** Where the words stand on the screen: a little above the middle, the translation is below. */
const EYE = 0.46;
export const FOLLOW_BY = ['Every word', '2 words', '3 words', 'Line by line'] as const;
export const FOLLOW_MOVE = ['Smooth', 'Quick', 'Always moving', 'Film camera'] as const;

/** Does the ayah (or a new breath) begin / end with this caption? Only there the camera comes and goes back; inside an ayah it stays close. */
export interface Ends { opens?: boolean; closes?: boolean }
/** size = how large the user made the text (1 = usual): the camera leaves it that large on the screen, it does not zoom it away. */
export function planOf(words: readonly Word[], length: number, W: number, H: number, e: Effect, size = 1, ends: Ends = {}): Plan {
  const by = e.raw('followBy'), many = by === FOLLOW_BY[1] ? 2 : by === FOLLOW_BY[2] ? 3 : 1, lines = by === FOLLOW_BY[3];
  // Words with one start are one recited word; then as many as asked for, never across a line.
  let groups: { from: number; to: number; start: number; count: number }[] = [];
  words.forEach((w, i) => {
    const g = groups.at(-1), same = !!g && words[g.from]!.line === w.line;
    if (g && same && (Math.abs(words[i - 1]!.start - w.start) < 1e-6 || lines || g.count < many)) { if (Math.abs(words[i - 1]!.start - w.start) >= 1e-6) g.count++; g.to = i; } else groups.push({ from: i, to: i, start: w.start, count: 1 });
  });
  const until = (i: number) => groups[i + 1]?.start ?? length;
  for (let i = 0; i < groups.length;) { // too short to look at: with the next one of its line, else with the one before
    const g = groups[i]!, next = groups[i + 1], prev = groups[i - 1], line = (x?: { from: number }) => x && words[x.from]!.line;
    if (until(i) - g.start >= LEAST) { i++; continue; }
    if (next && line(next) === line(g)) { groups.splice(i, 2, { from: g.from, to: next.to, start: g.start, count: g.count + next.count }); continue; }
    if (prev && line(prev) === line(g)) { groups.splice(i - 1, 2, { from: prev.from, to: g.to, start: prev.start, count: prev.count + g.count }); i = Math.max(0, i - 1); continue; }
    i++;
  }
  const sized = groups.map(({ from, to, start }): Stop => {
    const part = words.slice(from, to + 1), x0 = Math.min(...part.map(w => w.x)), x1 = Math.max(...part.map(w => w.x + w.w)), y0 = Math.min(...part.map(w => w.y)), y1 = Math.max(...part.map(w => w.y + w.h));
    const own = (W * 0.94) / Math.max(1, x1 - x0), zoom = Math.max(Math.min(1, own), Math.min(own, e.num('followZoom') / 100, (W * WIDE * size) / Math.max(1, x1 - x0), (H * HIGH * size) / Math.max(1, y1 - y0)));
    return { from, to, start, shot: { x: (x0 + x1) / 2 / W, y: (y0 + y1) / 2 / H + (0.5 - EYE) / zoom, zoom, angle: 0 } };
  });
  // One zoom for all stops: the camera goes along, it does not come and go with every word.
  const steady = Math.min(...sized.map(s => s.shot.zoom)), stops = sized.map(s => ({ ...s, shot: { ...s.shot, y: s.shot.y + (0.5 - EYE) * (1 / steady - 1 / s.shot.zoom), zoom: steady } }));
  const a = ends.opens === false ? 0 : e.num('followStart'), b = ends.closes === false ? 0 : e.num('followEnd'), k = a + b > length * 0.5 ? (length * 0.5) / (a + b) : 1;
  return { stops, length, first: a * k, last: b * k, move: e.raw('followMove') };
}
/** Where the camera is at a moment (seconds after the caption's start); null = nothing to follow. */
export function lookAt(p: Plan, t: number, words: number): Look | null {
  if (p.film) return filmAt(p.film, p.length, t);
  const { stops } = p, n = stops.length;
  if (!n) return null;
  const moving = p.move === FOLLOW_MOVE[2], end = (i: number) => stops[i + 1]?.start ?? p.length;
  // It leaves a little early, so that a word stands still when it is said; never before it has come to the last one.
  const glide = (i: number) => { const room = Math.min(stops[i]!.start - stops[i - 1]!.start, end(i) - stops[i]!.start); return p.move === FOLLOW_MOVE[1] ? Math.min(JUMP, room * 0.6) : Math.min(GLIDE, room * 0.8); };
  const leaves = (i: number) => stops[i]!.start - glide(i) * 0.6;
  let i = 0;
  while (i + 1 < n && t >= leaves(i + 1)) i++;
  const s = stops[i]!, long = i ? glide(i) : 0, change = i && long > 0 ? clamp((t - leaves(i)) / long, 0, 1) : 1, k = ease('Smooth', change);
  let shot = i ? between(stops[i - 1]!.shot, s.shot, k) : s.shot;
  if (moving) { // through the middle of each stop, never standing
    const mid = (q: number) => (stops[q]!.start + end(q)) / 2, q = t < mid(0) ? 0 : stops.findLastIndex((_, x) => mid(x) <= t), next = stops[q + 1];
    shot = t < mid(0) || !next ? stops[q]!.shot : between(stops[q]!.shot, next.shot, ease('Smooth', (t - mid(q)) / (mid(q + 1) - mid(q))));
  }
  // The whole ayah stands for a moment, then the camera comes (or has gone back before the end).
  const come = p.first > 0 ? ease('Smooth', (t - p.first * 0.35) / (p.first * 0.65)) : 1, back = p.last > 0 ? 1 - ease('Smooth', (t - (p.length - p.last)) / (p.last * 0.7)) : 1, on = clamp(Math.min(come, back), 0, 1);
  const lit = Array.from({ length: words }, (_, w) => (w >= s.from && w <= s.to ? k : i && w >= stops[i - 1]!.from && w <= stops[i - 1]!.to ? 1 - k : 0));
  return { shot: on >= 1 ? shot : between(WHOLE, shot, on), on, lit, stop: i, change: k };
}
/** The ready ones = the shapes of the line (user 2026-12-27: instead of Film, Calm, Focus, Energetic): they only set the settings. */
const FILM = { followZoom: '600', followMove: 'Film camera', followLine: 'On', followBack: 'Moves with the text', followDepth: '80', followWords: 'On', followBlur: '60', followEnd: '1', followTr: 'Hidden' };
/** In these one sees where the line goes, so the words still to come show faintly. */
const AHEAD = ['3D inward', '3D outward', 'Spiral', 'Floor', 'Dome'];
export const FOLLOWS: Record<string, Record<string, string>> = Object.fromEntries(LINE_SHAPES.map(n => [n, { ...FILM, followCurve: n, followOthers: AHEAD.includes(n) ? 'Dimmed' : 'Come when recited', ...(n === 'Layers' ? { followTr: 'At the bottom' } : {}) }]));
/** Its name; '' = an older style (Calm, Focus...) that is no longer offered but still works. */
export const followName = (e: Effect): string => (e.raw('follow') !== 'On' ? 'Off' : e.raw('followMove') === FOLLOW_MOVE[3] && e.raw('followLine') === 'On' ? e.raw('followCurve') : '');
/** What choosing one changes: everything the first time; from one to another only what belongs to the shape, the rest stays as the user has it. */
export function followChange(e: Effect, to: string): Record<string, string> {
  if (to === 'Off') return { follow: 'Off' };
  const now = FOLLOWS[followName(e)], next = FOLLOWS[to]!;
  return { follow: 'On', ...(now ? Object.fromEntries(Object.entries(next).filter(([k]) => k === 'followCurve' || (now[k] !== next[k] && e.raw(k) === now[k]))) : next) };
}

// ---------------------------------------------------------------- the film camera
// From the user's three reference videos (@f_ahmy2, 2026-12-27; looked at and measured): the ayah lies on one long line; the
// camera comes in slowly, glides along with the reciter at ONE zoom (user 2026-12-27) and pulls back only when the ayah ends; words come as they are
// said and stay; the background goes along (75-90 % as far); from phrase to phrase it flies through the letters.
interface FilmKey { t: number; /** Middle (parts of the canvas, along the straight line), ln(zoom) and how far it has left the curve to look at all of it. */ v: [number, number, number, number] }
export interface Film { keys: FilmKey[]; /** When each word begins to come. */ come: number[]; /** The caption before and after touch this one: the camera flies from one to the next. */ joined: [boolean, boolean]; /** How it comes in here and into the next one: true = the new words come from the front. */ front: [boolean, boolean]; fly: boolean; depth: number; blur: number; mid: number; half: number; first: number; eye: [number, number]; /** The bent line, how much the camera turns with it, and where it looks at the end. */ curve: Curve | null; turn: number; end: Spot; /** Starts further back and comes in slowly, in this many seconds; 0 = it is close already. */ slow: number; /** The line bent in depth, and ln(zoom) while it is read. */ wall: Wall | null; steady: number; /** Words come out of the distance; two layers of text. */ deep: boolean; layers: boolean; /** The words that are stretched: the camera has arrived and waits. */ holds: { word: number; from: number; to: number }[]; hold: string; much: number; canvas: [number, number]; midY: number; halfY: number }
/** Seconds of a flight; a word starts to come this long before it is said. */
export const FLIGHT = 0.5;
const EARLY = 0.32, SETTLE = 0.2, POP = 0.8;
/** What happens while the reciter stretches a word (user 2026-12-27: the camera looked stuck). Only the ones named so change the zoom. */
export const HOLDS = ['Still', 'Slow drift', 'Push in', 'Breathe', 'Sway', 'Float', 'Word grows', 'Word glows'];
/** How many letters' heights the steady view is wide; how far back it starts (ln), and in how many seconds it comes. */
const SEEN = 5.2, BACK = Math.log(0.7), COME = 2;
export interface Around extends Ends { before: boolean; after: boolean; /** Which caption this is, counted. */ turn: number; /** The user's text size (1 = usual), the part of the width it may fill, and where its middle stands on the screen. */ size?: number; width?: number; eye?: [number, number]; /** The size of the letters. */ em?: number }
export function filmOf(words: readonly Word[], all: { x: number; w: number }, length: number, W: number, H: number, e: Effect, near: Around): Film {
  const cap = e.num('followZoom') / 100, tall = Math.max(1, ...words.map(w => w.h)), wide = (a: number, b: number) => { const q = words.slice(a, b + 1), x0 = Math.min(...q.map(w => w.x)), x1 = Math.max(...q.map(w => w.x + w.w)); return { x0, x1, w: x1 - x0 }; };
  const size = near.size ?? 1, room = W * (near.width ?? 0.86), best = Math.min(cap, (H * 0.5) / (tall / size)), keys: FilmKey[] = [], mid = (q: { x0: number; x1: number }) => (q.x0 + q.x1) / 2 / W, y = words.length ? (Math.min(...words.map(w => w.y)) + Math.max(...words.map(w => w.y + w.h))) / 2 / H : 0.5;
  const shape = e.raw('followLine') === 'On' ? e.raw('followCurve') : LINE_SHAPES[0]!, letters = near.em ?? tall / 1.45;
  const curve = shape === 'Floor' && words.length ? rowsOf(words.map(w => w.x + w.w / 2), all.x + all.w / 2, y * H, tall * 1.2, letters) : e.raw('followLine') === 'On' ? bend(e.raw('followCurve'), e.num('followBend') / 100, all, y * H, near.em ?? tall / 1.45) : null, turn = curve?.round ? 1 : e.num('followTurn') / 100, ey = near.eye?.[1] ?? 0.5, high = H * Math.min(0.84, Math.max(0.35, 1.92 * Math.min(ey, 1 - ey))); // text that stands low or high on the picture has less room to bend
  const put = (t: number, x: number, zoom: number, off = 0) => { const last = keys.at(-1), v: FilmKey['v'] = [x, y, Math.log(Math.max(0.05, zoom)), off]; if (last && t - last.t < 0.12) { last.v = v; return; } keys.push({ t, v }); };
  const back = Math.min(e.num('followEnd'), length * 0.45);
  // One zoom for all of it (user 2026-12-27: "stay in one place"): about SEEN letters wide, no word wider than the picture. It goes by
  // the size of the letters, not by the words, so the next caption has the same; and no choice between numbers of words: that would
  // fall differently in a small preview and in the file.
  const right = words.length ? words[0]!.x + words[0]!.w : 0, em = near.em ?? tall / 1.45, view = (w: Word, z: number) => ({ x0: w.x, x1: Math.min(right, w.x + room / z) });
  let steady = Math.min(best, (room * size) / (SEEN * em), (W * 0.94) / Math.max(1, ...words.map(w => w.w)));
  if (curve && !curve.rows) { const free = steady; for (const w of words) { const q = view(w, free); steady = Math.min(steady, high / 1.1 / reach(curve, q.x0, q.x1, tall, curve.at(mid(q) * W).a * turn).h); } } // a bent line needs more height
  const wall = e.raw('followLine') === 'On' ? wallOf(e.raw('followCurve'), e.num('followBend') / 100) : null;
  const hold = e.raw('followHold'), much = e.num('followHoldMuch') / 100, holds: Film['holds'] = [];
  if (wall?.kind === 'spiral') { steady *= 0.72; wall.slope = (tall * steady * 1.6) / W / (2 * Math.PI * wallRadius(wall, 1)); }
  if (wall?.kind === 'dome') steady *= 0.9;
  if (wall?.kind === 'wall' && wall.way === 1) { // the sides come nearer, so they need more height than the middle
    const ay = wallAxis(near.eye ?? [0.5, 0.5])[1], more = onWall(wall, wallRadius(wall, 1), 0.33, 1)[1], half = Math.min((0.98 - ay) / more + ay - ey, (ay - 0.02) / more + ey - ay);
    steady = Math.min(steady, Math.max(steady * 0.35, (2 * half * H) / tall));
  }
  words.forEach((w, k) => {
    if (k && Math.abs(words[k - 1]!.start - w.start) < 1e-6 && k + 1 < words.length && Math.abs(words[k + 1]!.start - w.start) < 1e-6) return;
    const q = wall ? { x0: w.x, x1: w.x + w.w } : view(w, steady), at = k ? w.start + SETTLE : 0, next = words[k + 1]?.start ?? length - back;
    if (at > length - 0.1) return;
    put(at, mid(q), steady);
    if (next - at > 1.3) { // a long word: it stays with it, or goes on very slowly
      holds.push({ word: k, from: at, to: next - 0.45 });
      put(next - 0.45, mid(q) - (hold === HOLDS[1] ? (0.05 * much) / steady : 0), steady);
    }
  });
  const line = { x0: all.x, x1: all.x + all.w }, last = keys.at(-1);
  let end: Spot = { x: 0, y: 0, a: 0 };
  if (near.closes !== false && words.length > 1 && back > 0.25 && last) { const from = Math.max(last.t + 0.1, length - back); if (length - from > 0.25) { if (from - last.t > 0.5) put(from, last.v[0], Math.exp(last.v[2]));
    if (curve?.rows) put(length, last.v[0], Math.exp(last.v[2]) * 0.75);
    else if (curve) { // as much of the curve as stays large, upright (a circle: as it was read last)
      const a = curve.round ? curve.at(last.v[0] * W).a : 0, least = Math.exp(last.v[2]) * 0.5, look = (to: number) => { const r = reach(curve, line.x0, to, tall, a); return { ...r, zoom: Math.min(best, (W * 0.92) / r.w, high / r.h) }; };
      let to = line.x1;
      if (look(to).zoom < least) { let lo = line.x0 + 1; for (let i = 0; i < 24; i++) { const m = (lo + to) / 2; if (look(m).zoom < least) to = m; else lo = m; } }
      const r = look(to);
      end = { x: r.x, y: r.y, a };
      put(length, (line.x0 + to) / 2 / W, r.zoom, 1);
    } else { const near = Math.exp(last.v[2]), zoom = Math.max(near * 0.5, (wall ? 0.88 : 1) * Math.min(best, room / Math.max(1, all.w / size), (W * 0.94) / Math.max(1, ...words.map(w => w.w)))), seen = room / zoom; put(length, (seen < line.x1 - line.x0 ? line.x0 + seen / 2 : (line.x0 + line.x1) / 2) / W, zoom); } } } // a very long line: its end, never tiny
  if (keys.length === 1) keys.push({ t: Math.max(length, 0.2), v: [keys[0]!.v[0], keys[0]!.v[1], keys[0]!.v[2], 0] });
  const spots = keys.map(k => (!curve ? { x: k.v[0] * W, y: k.v[1] * H } : k.v[3] ? end : curve.at(k.v[0] * W))), ys = spots.map(p => p.y / H), top = Math.min(...ys), low = Math.max(...ys);
  const xs = spots.map(p => p.x / W), lo = Math.min(...xs), hi = Math.max(...xs), fly = e.raw('followFly') === 'On';
  return { keys, come: words.map((w, i) => (i ? w.start - (shape === 'From the depth' ? POP * 0.75 : EARLY) : -1)), joined: [near.before, near.after], front: [near.turn % 2 === 1, near.turn % 2 === 0], fly, depth: e.raw('followBack') === 'Still' ? 0 : e.raw('followBack') === 'A little depth' ? 0.2 : e.num('followDepth') / 100, blur: e.num('followBlur') / 100, mid: (lo + hi) / 2, half: Math.max(0.02, (hi - lo) / 2), first: Math.log(Math.max(0.05, steady)) + BACK, slow: near.opens === false || (fly && near.before) ? 0 : Math.min(COME, length * 0.45), eye: near.eye ?? [0.5, 0.5], curve, wall, deep: shape === 'From the depth', layers: shape === 'Layers', holds, hold, much, steady: Math.log(Math.max(0.05, steady)), turn, end, canvas: [W, H], midY: (top + low) / 2, halfY: (low - top) / 2 };
}
/** Through all keyframes without ever standing or shooting past one (monotone cubic). */
function through(keys: readonly FilmKey[], t: number): FilmKey['v'] {
  const n = keys.length, first = keys[0]!, last = keys[n - 1]!;
  if (t <= first.t || n < 2) return first.v;
  if (t >= last.t) return last.v;
  const i = keys.findIndex(k => k.t > t) - 1, a = keys[i]!, b = keys[i + 1]!, h = b.t - a.t, u = (t - a.t) / h;
  const slope = (j: number, c: number): number => (keys[j + 1]!.v[c]! - keys[j]!.v[c]!) / (keys[j + 1]!.t - keys[j]!.t);
  const lean = (j: number, c: number): number => { // the way it goes at keyframe j
    if (j === 0 || j === n - 1) return 0;
    const p = slope(j - 1, c), q = slope(j, c), h0 = keys[j]!.t - keys[j - 1]!.t, h1 = keys[j + 1]!.t - keys[j]!.t;
    return p * q <= 0 ? 0 : (3 * (h0 + h1)) / ((2 * h1 + h0) / p + (h1 + 2 * h0) / q);
  };
  const one = (c: number): number => { const m0 = lean(i, c), m1 = lean(i + 1, c), u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * a.v[c]! + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * b.v[c]! + (u3 - u2) * h * m1; };
  return [one(0), one(1), one(2), one(3)];
}
/** From the middle of the view to where the words stand in it, in parts of the canvas. */
function eyeOf(f: Film, a: number, zoom: number): [number, number] { const [W, H] = f.canvas, x = ((f.eye[0] - 0.5) * W) / zoom, y = ((f.eye[1] - 0.5) * H) / zoom; return [(x * Math.cos(a) - y * Math.sin(a)) / W, (x * Math.sin(a) + y * Math.cos(a)) / H]; }
/** t may go past the end: the way out, seen while the next caption already comes. */
export function filmAt(f: Film, length: number, t: number): Look {
  const [x, y, z, off] = through(f.keys, clamp(t, 0, length)), [W, H] = f.canvas, lit = f.come.map(c => ease('Smooth', (t - c) / (f.deep ? POP : EARLY)));
  const h = f.holds.find(q => t >= q.from && t < q.to + 0.45), on = h ? Math.min(ease('Smooth', (t - h.from) / 0.6), 1 - ease('Smooth', (t - h.to) / 0.45)) * f.much : 0, since = h ? t - h.from : 0; // on = how much of the animation shows
  let tilt = 0, dx = 0, dy = 0;
  let grow = f.slow > 0 && t < f.slow ? BACK * (1 - ease('Smooth', t / f.slow)) : 0, alpha = 1;
  if (t < FLIGHT) { const k = 1 - (1 - t / FLIGHT) ** 2; if (f.fly && f.joined[0]) { grow += (f.front[0] ? 1.5 : -0.75) * (1 - k); alpha *= ease('Smooth', t / (FLIGHT * 0.6)); } } // else the caption's own transition brings it (Captions > Transition)
  const over = t - length;
  if (f.fly && f.joined[1]) { if (over > 0) { const k = clamp(over / FLIGHT, 0, 1); grow += f.front[1] ? -0.7 * ease('Smooth', k) : 1.9 * k * k + 0.25 * k; alpha *= 1 - ease('Smooth', f.front[1] ? k * 1.3 : (k - 0.25) / 0.7); } }
  if (h && on > 0) {
    if (f.hold === 'Push in') grow += 0.14 * on * ease('Smooth', since / Math.max(0.6, h.to - h.from));
    else if (f.hold === 'Breathe') grow += 0.035 * on * Math.sin((since * 2 * Math.PI) / 2.8);
    else if (f.hold === 'Sway') tilt = 0.03 * on * Math.sin((since * 2 * Math.PI) / 3.2);
    else if (f.hold === 'Float') { dx = 0.02 * on * Math.sin((since * 2 * Math.PI) / 4); dy = 0.012 * on * Math.sin((since * 2 * Math.PI) / 2.6); }
  }
  const more: Partial<Look> = { ...(h && on > 0 && f.hold.startsWith('Word') ? { hold: { word: h.word, glow: f.hold === HOLDS[7], k: f.hold === HOLDS[7] ? on * (0.6 + 0.4 * Math.sin((since * 2 * Math.PI) / 1.8 - 1.2)) : on * ease('Smooth', since / Math.max(0.8, h.to - h.from)) } } : {}) };
  const zoom = Math.exp(z + grow);
  if (f.curve) { // along the bent line, turning with it
    const p = f.curve.at(x * W), a = p.a * f.turn, A = a + (f.end.a - a) * off + tilt, [ex, ey] = eyeOf(f, A, zoom);
    return { shot: { x: (p.x + (f.end.x - p.x) * off) / W - ex + dx / zoom, y: (p.y + (f.end.y - p.y) * off) / H - ey + dy / zoom, zoom, angle: (A * 180) / Math.PI }, ...more, on: 1, lit, stop: 0, change: 1, alpha };
  }
  const [ex, ey] = eyeOf(f, tilt, zoom);
  return { ...more, ...(f.deep ? { deep: [x * W, y * H - (0.3 * Math.max(H, W * 0.8)) / zoom] as [number, number] } : {}), shot: { x: x - ex + dx / zoom, y: y - ey + dy / zoom, zoom, angle: (tilt * 180) / Math.PI }, on: 1, lit, stop: 0, change: 1, alpha };
}
/** The view of the background that belongs to the camera on the text: it goes the same way, a little less far, and never past its edge. */
export function behind(f: Film, s: Shot): Shot {
  const zoom = clamp(1.28 * Math.exp((Math.log(s.zoom) - f.first) * f.depth * 0.8), 1.06, 3.4), room = 0.5 - 0.5 / zoom, go = Math.min(room, (f.depth * s.zoom * f.half) / zoom);
  if (f.curve && f.depth > 0) { // up and down and a little of the turn too (a whole circle would make the background spin)
    const [ex, ey] = eyeOf(f, (s.angle * Math.PI) / 180, s.zoom), up = Math.min(room, (f.depth * s.zoom * f.halfY) / zoom);
    return { x: 0.5 + clamp((s.x + ex - f.mid) / f.half, -1, 1) * go, y: 0.5 + clamp((s.y + ey - f.midY) / Math.max(0.02, f.halfY), -1, 1) * up, zoom, angle: f.curve.round ? 0 : s.angle * f.depth * 0.7 };
  }
  return f.depth <= 0 ? { ...WHOLE } : { x: 0.5 + clamp((s.x + (f.eye[0] - 0.5) / s.zoom - f.mid) / f.half, -1, 1) * go, y: 0.5, zoom, angle: 0 };
}
