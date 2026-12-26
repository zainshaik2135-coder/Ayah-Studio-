import { Easing, interpolate } from "remotion";
export const FPS = 30;
/** When each scene begins, in seconds. Everything else hangs on these. */
export const S = { hook: 0, send: 3, rebuild: 9, upload: 15, words: 22, result: 26, any: 36, any2: 39, end: 42 };
export const DURATION = 45;
/** What stands on the screen. [from, to, text]; \n = new line. */
export const SAY: readonly [number, number, string][] = [
  [-1, 2.9, "You like\nthis style?"], [3.1, 8.8, "Send it\nto us."], [9.2, 14.8, "We rebuild it as\nyour template."],
  [15.2, 21.6, "Upload your\nown recitation."], [22, 25.7, "We caption and\ncheck every word."], [36.1, 41.8, "Any style.\nYour voice."],
];
/** Stand-in until the user says which contact to show. */
export const CONTACT = "Your contact here";
export const calm = Easing.bezier(0.22, 1, 0.36, 1), both = Easing.bezier(0.65, 0, 0.35, 1);
/** Value at t: from a to b, starting at `at`, taking `take` seconds. */
export const go = (t: number, at: number, take: number, a = 0, b = 1, easing = calm) => interpolate(t, [at, at + take], [a, b], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing });
export type Rect = { x: number; y: number; w: number; h: number; r: number };
/** A rectangle that moves on: [when, how long, where to]. */
export const move = (t: number, first: Rect, ...steps: [number, number, Rect][]): Rect => steps.reduce((a, [at, take, b]) => {
  const p = go(t, at, take, 0, 1, both), m = (x: number, y: number) => x + (y - x) * p;
  return { x: m(a.x, b.x), y: m(a.y, b.y), w: m(a.w, b.w), h: m(a.h, b.h), r: m(a.r, b.r) };
}, first);
/** As large as it goes inside, in the middle. */
export const fit = (a: Rect, ratio: number, r = 28): Rect => { const w = Math.min(a.w, a.h * ratio), h = w / ratio; return { x: a.x + (a.w - w) / 2, y: a.y + (a.h - h) / 2, w, h, r }; };
/** Two places beside each other, or one above the other for wide pictures in a tall room. */
export const pair = (a: Rect, ratio: number, gap = 32, label = 58): [Rect, Rect] => {
  const side = ratio < (a.w / a.h) * 1.5, w = side ? (a.w - gap) / 2 : a.w, h = side ? a.h - label : (a.h - gap) / 2 - label;
  const one = fit({ ...a, w, h }, ratio, 24), two = { ...one };
  if (side) { const x = a.x + (a.w - 2 * one.w - gap) / 2; one.x = x; two.x = x + one.w + gap; } else { const y = a.y + (a.h - 2 * (one.h + label) - gap) / 2; one.y = y; two.y = y + one.h + label + gap; }
  return [one, two];
};
export const C = { back: "#0D0D0F", surface: "#19191D", raised: "#222228", fill: "#2A2A30", text: "#F4F4F5", soft: "#A1A1AA", muted: "#7E7E88", accent: "#689677", head: "#8DBB9B" };
