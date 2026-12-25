import { Easing, interpolate } from "remotion";
import { clamp, inOut, mix, p } from "../timeline";
import script from "./script.json";
import vo from "./vo.json";

export type Video = keyof typeof vo;
type Cam = [t: number, x: number, y: number, z: number, ry?: number];
type Tap = [t: number, x: number, y: number, press?: 0];
/** One spoken line. Times inside a beat are written for the script read at 2.45 words a second, and stretch with the recording. */
export type Beat = {  label?: string; cam?: Cam[]; taps?: Tap[]; hold?: number; /** Leaves the line out of the film; numbering stays as in the script. */ skip?: boolean };
export type Cue = [beat: number, t: number, file: string, volume: number];
const PRE = 0.3, GAP = 0.45;

export const build = (key: Video, beats: Beat[]) => {
  let from = 0;
  const plan = beats.map((b, i) => {
    const n = String(i + 1).padStart(2, "0"), voice = (vo[key] as Record<string, number>)[n], dur = b.skip ? 0 : PRE + voice + GAP + (b.hold ?? 0), start = from;
    from += dur;
    const len = (script[key] as Record<string, string>)[n].split(" ").length / 2.45 + 1.05;
    return { ...b, n, voice, start, dur, len };
  });
  /** Film time of second `s` inside beat `i` (1-based, as in the script). */
  const at = (i: number, s = 0) => plan[i - 1].start + (s * plan[i - 1].dur) / plan[i - 1].len;
  const cams: Cam[] = [[0, 195, 422, 1.98], ...plan.flatMap((b, i) => (b.cam ?? []).map(([t, ...r]): Cam => [at(i + 1, t), ...r]))];
  const camera = (f: number) => {
    let i = 0;
    while (i < cams.length - 2 && f >= cams[i + 1][0]) i++;
    const a = cams[i], b = cams[i + 1];
    const travel = Math.hypot(b[1] - a[1], b[2] - a[2]) > 25 || Math.abs(a[3] - b[3]) > 0.25;
    // Long waits between two framings: stay, then travel in the last second.
    const k = p(f, travel ? Math.max(a[0], b[0] - 1.1) : a[0], b[0], travel ? inOut : Easing.inOut(Easing.sin));
    return { x: mix(a[1], b[1], k), y: mix(a[2], b[2], k), z: Math.exp(mix(Math.log(a[3]), Math.log(b[3]), k)), ry: mix(a[4] ?? 0, b[4] ?? 0, k) };
  };
  const taps = plan.flatMap((b, i) => (b.taps ?? []).map(([t, x, y, q]) => ({ f: at(i + 1, t), x, y, press: q !== 0 })));
  return { key, plan, at, camera, taps, total: from };
};
export type Plan = ReturnType<typeof build>;
export const typedN = (f: number, a: number, b: number, n: number) => Math.floor(interpolate(f, [a, b], [0, n], clamp));
/** 1 between two film times, easing in and out. */
export const between = (f: number, a: number, b: number, d = 0.35) => p(f, a, a + d, inOut) - p(f, b, b + d, inOut);
export const press = (f: number, a: number) => p(f, a - 0.05, a) - p(f, a + 0.03, a + 0.22);
