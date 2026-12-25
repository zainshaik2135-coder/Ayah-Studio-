import { Easing, interpolate } from "remotion";
import { clamp, inOut, mix, p } from "../timeline";
import vo from "./vo.json";

/**
 * Each scene is drawn against its own clock, `len` seconds long. On film it lasts as long as its voice line needs
 * (never less than `min`), and the clock is stretched to fit. New recordings only need new lengths in vo.json.
 */
export type SceneId = "intro" | "create" | "verify" | "signin" | "menu" | "messages" | "diary" | "quran" | "attendance" | "leaderboard" | "invoices" | "courses" | "outro";
type Cam = [t: number, x: number, y: number, z: number, ry?: number, rx?: number];
type Tap = [t: number, x: number, y: number, press?: 0];
type Scene = { id: SceneId; voice: keyof typeof vo; len: number; min: number; pre: number; label?: string; labelFrom?: number; labelTo?: number; cam: Cam[]; taps: Tap[] };
const W: Cam = [0, 195, 422, 1.9];

export const SCENES: Scene[] = [
  { id: "intro", voice: "01-intro", len: 4.2, min: 4.1, pre: 0.6, cam: [[0, 195, 422, 1.75], [4.2, 195, 422, 1.8]], taps: [] },
  { id: "create", voice: "02-create", len: 4.8, min: 4.5, pre: 0.3, label: "1. Create your account", labelTo: 3.7,
    cam: [[0.9, 195, 430, 2.35], [3.4, 195, 470, 2.6], [4.4, 195, 475, 2.62], [4.8, 195, 440, 2.3]],
    taps: [[0.7, 150, 363], [1.75, 150, 441], [2.75, 150, 551], [3.95, 195, 603]] },
  { id: "verify", voice: "03-verify", len: 6.2, min: 5.7, pre: 0.35, label: "2. Verify and get approved", labelTo: 2.35,
    cam: [[0.7, 195, 330, 2.3], [2.4, 195, 390, 2.45], [2.9, 195, 380, 2.2], [3.9, 195, 430, 2.35], [5.6, 195, 470, 2.45], [6.2, 195, 440, 2.2]],
    taps: [[2.55, 195, 543], [5.55, 112, 719]] },
  { id: "signin", voice: "04-signin", len: 4.6, min: 4.3, pre: 0.2, label: "3. Sign in", labelTo: 1.95,
    cam: [[0.8, 195, 500, 2.4], [2.6, 195, 575, 2.55], [4.4, 195, 422, 1.9, -7, 3]], taps: [[0.6, 150, 503], [1.45, 150, 581], [2.35, 195, 633]] },
  { id: "menu", voice: "05-menu", len: 4.6, min: 4.1, pre: 0.3, label: "Everything in one menu", labelFrom: 0.5,
    cam: [[0.6, 195, 422, 1.9, -3, 2], [1.7, 170, 330, 2.35], [3.9, 165, 350, 2.45], [4.6, 195, 400, 2.05]], taps: [[1.35, 56, 72], [4.35, 90, 192]] },
  { id: "messages", voice: "06-messages", len: 4.2, min: 3.7, pre: 0.25, label: "Message the teacher",
    cam: [[0.6, 195, 422, 1.95, 5], [1.5, 195, 470, 2.55], [3.6, 195, 500, 2.6], [4.2, 195, 440, 2.1]], taps: [[1.05, 180, 741, 0], [1.75, 354, 741]] },
  { id: "diary", voice: "07-diary", len: 5.2, min: 4.5, pre: 0.3, label: "Daily diary and homework",
    cam: [[0.7, 195, 380, 2.2], [1.7, 195, 370, 2.4], [2.7, 195, 470, 2.4], [4.8, 195, 480, 2.55], [5.2, 195, 440, 2.1]], taps: [[0.05, 195, 806], [1.35, 195, 437]] },
  { id: "quran", voice: "08-quran", len: 5.2, min: 4.5, pre: 0.4, label: "Practise missed words", labelFrom: 0.7, labelTo: 1.9,
    cam: [[0.5, 195, 560, 2.15], [1.2, 195, 422, 1.95, -4], [2.3, 195, 480, 2.75], [3.7, 195, 500, 2.85], [4.5, 195, 500, 2.5], [5.2, 195, 440, 2.05]], taps: [[0.1, 351, 806], [0.65, 75, 690]] },
  { id: "attendance", voice: "09-attendance", len: 4.0, min: 3.5, pre: 0.25, label: "Attendance, all month", cam: [[0.6, 195, 400, 2.05, 6], [1.5, 195, 350, 2.45], [2.5, 195, 545, 2.5], [3.6, 195, 548, 2.56], [4, 195, 440, 2.05]], taps: [] },
  { id: "leaderboard", voice: "10-leaderboard", len: 5.0, min: 4.4, pre: 0.25, label: "Points, ranks and stars", cam: [[0.6, 195, 400, 2.05, -6], [1.6, 195, 330, 2.5], [2.5, 195, 340, 2.52], [3.5, 195, 470, 2.4], [4.6, 195, 480, 2.45], [5, 195, 440, 2.05]], taps: [] },
  { id: "invoices", voice: "11-invoices", len: 3.8, min: 3.4, pre: 0.25, label: "Clear invoices", cam: [[0.7, 195, 380, 2.15, 4], [1.8, 195, 340, 2.6], [3.4, 195, 390, 2.65], [3.8, 195, 440, 2.05]], taps: [[0.05, 273, 806]] },
  { id: "courses", voice: "12-courses", len: 5.8, min: 5.0, pre: 0.3, label: "Find a teacher and book", cam: [[0.7, 195, 400, 2.05, -5], [2.3, 195, 440, 2.3], [3.2, 195, 500, 2.4], [4.2, 195, 420, 2.2], [5.6, 195, 560, 2.5], [5.8, 195, 555, 2.4]], taps: [[3.15, 195, 622], [5.25, 195, 668]] },
  { id: "outro", voice: "13-outro", len: 6.6, min: 6.2, pre: 0.5, cam: [[0.7, 195, 422, 1.5, 0, 8], [6.6, 195, 422, 1.4]], taps: [] },
];
const GAP = 0.32, TAIL = 1.3;
let at = 0;
export const PLAN = SCENES.map((s) => {
  const need = s.pre + vo[s.voice] + (s.id === "outro" ? TAIL : GAP), dur = Math.max(s.min, need), start = at;
  at += dur;
  return { ...s, start, dur };
});
export const PARENT_DURATION = at;
export const sceneAt = (f: number) => PLAN.filter((s) => f >= s.start).pop() ?? PLAN[0];
/** Scene clock (seconds) for a film time; keeps running past the scene's end so exits can overlap. */
export const local = (id: SceneId, f: number) => { const s = PLAN.find((q) => q.id === id)!; return ((f - s.start) * s.len) / s.dur; };
export const film = (id: SceneId, t: number) => { const s = PLAN.find((q) => q.id === id)!; return s.start + (t * s.dur) / s.len; };

const CAM = [W, ...PLAN.flatMap((s) => s.cam.map((c): Cam => [film(s.id, c[0]), c[1], c[2], c[3], c[4], c[5]]))].sort((a, b) => a[0] - b[0]);
export const camera = (f: number) => {
  let i = 0;
  while (i < CAM.length - 2 && f >= CAM[i + 1][0]) i++;
  const a = CAM[i], b = CAM[i + 1];
  const travel = Math.abs(b[2] - a[2]) > 45 || Math.abs(a[3] - b[3]) > 0.18 || Math.abs((a[4] ?? 0) - (b[4] ?? 0)) > 2;
  const k = b[0] <= a[0] ? 1 : p(f, a[0], b[0], travel ? inOut : Easing.inOut(Easing.sin));
  return { x: mix(a[1], b[1], k), y: mix(a[2], b[2], k), z: Math.exp(mix(Math.log(a[3]), Math.log(b[3]), k)), ry: mix(a[4] ?? 0, b[4] ?? 0, k), rx: mix(a[5] ?? 0, b[5] ?? 0, k) };
};
export const TAPS = PLAN.flatMap((s) => s.taps.map(([t, x, y, press]) => ({ f: film(s.id, t), x, y, press: press !== 0 })));
export const typedN = (t: number, a: number, b: number, n: number) => Math.floor(interpolate(t, [a, b], [0, n], clamp));

/** Invented family. */
export const PARENT = { name: "Ali Hassan", email: "ali@example.com" };
export const CHILD = "Maryam Ali";
export const CODE = "482916";
export const ASK = "How was today's class?";
