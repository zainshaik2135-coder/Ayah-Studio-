import { Easing, interpolate } from "remotion";

/** All timings are in seconds from the start of the film. */
export const DURATION = 52.6;
export const S = {
  login: 4.0, dashboard: 7.75, messages: 13.7, students: 18.85, attendance: 25.65,
  quran: 30.7, reports: 36.3, points: 40.85, profile: 47.35, outro: 51.35,
};
/** Voice lines, in real film seconds. */
export const VO: [string, number][] = [
  ["01-intro", 0.7], ["02-login", 4.38], ["03-dashboard", 8.59], ["04-messages", 13.45],
  ["05-students", 17.82], ["06-attendance", 23.93], ["07-quran", 28.41], ["08-reports", 33.3],
  ["09-points", 37.1], ["10-profile", 42.71], ["11-outro", 46.27],
];
export const inOut = Easing.bezier(0.7, 0, 0.18, 1);
export const out = Easing.bezier(0.16, 1, 0.3, 1);
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
/** 0..1 progress between two moments. */
export const p = (t: number, a: number, b: number, easing = out) =>
  interpolate(t, [a, b], [0, 1], { ...clamp, easing });
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

type Cam = { t: number; x: number; y: number; z: number; rx?: number; ry?: number };
/** x/y = the point of the portal window in the middle of the frame, z = zoom. */
export const CAM: Cam[] = [
  { t: 0, x: 668, y: 366, z: 1.62 }, { t: 3.5, x: 668, y: 366, z: 1.7 },
  { t: 4.7, x: 668, y: 420, z: 2.25 }, { t: 6.9, x: 668, y: 505, z: 2.5 },
  { t: 8.5, x: 668, y: 376, z: 1.2, rx: 3, ry: -5 }, { t: 9.5, x: 668, y: 376, z: 1.22, rx: 2, ry: -2 },
  { t: 10.7, x: 700, y: 190, z: 1.75 }, { t: 11.6, x: 720, y: 195, z: 1.8 },
  { t: 12.5, x: 800, y: 395, z: 1.85 }, { t: 13.1, x: 800, y: 398, z: 1.88 },
  { t: 13.65, x: 480, y: 330, z: 1.55 }, { t: 14.3, x: 690, y: 360, z: 1.4, ry: 3 },
  { t: 15.2, x: 950, y: 440, z: 1.75 }, { t: 18.2, x: 965, y: 462, z: 1.85 },
  { t: 18.8, x: 480, y: 330, z: 1.5 }, { t: 19.6, x: 690, y: 340, z: 1.4, ry: -3 },
  { t: 20.7, x: 668, y: 280, z: 1.8 }, { t: 22.6, x: 668, y: 380, z: 1.9 },
  { t: 24.0, x: 730, y: 520, z: 1.95 }, { t: 24.8, x: 730, y: 522, z: 1.99 },
  { t: 25.6, x: 480, y: 340, z: 1.5 }, { t: 26.5, x: 800, y: 400, z: 1.4, ry: 3 },
  { t: 27.3, x: 1010, y: 420, z: 2.05 }, { t: 28.2, x: 1010, y: 424, z: 2.1 },
  { t: 29.4, x: 780, y: 440, z: 1.4, rx: 4, ry: -4 }, { t: 30.1, x: 775, y: 440, z: 1.43, rx: 3, ry: -3 },
  { t: 30.65, x: 480, y: 360, z: 1.5 }, { t: 31.25, x: 760, y: 280, z: 1.6, ry: 2 }, { t: 31.75, x: 750, y: 285, z: 1.65, ry: 1 },
  { t: 32.8, x: 480, y: 400, z: 2.35 }, { t: 34.2, x: 486, y: 416, z: 2.42 },
  { t: 35.1, x: 960, y: 330, z: 1.8 }, { t: 35.75, x: 965, y: 330, z: 1.83 },
  { t: 36.25, x: 480, y: 380, z: 1.5 }, { t: 37.2, x: 800, y: 260, z: 1.7 },
  { t: 38.0, x: 815, y: 265, z: 1.75 }, { t: 39.0, x: 930, y: 520, z: 1.8 },
  { t: 39.5, x: 935, y: 522, z: 1.82 }, { t: 40.2, x: 1000, y: 240, z: 1.6 },
  { t: 40.8, x: 480, y: 390, z: 1.45 }, { t: 41.4, x: 700, y: 470, z: 1.55 },
  { t: 41.95, x: 668, y: 372, z: 2 }, { t: 42.5, x: 668, y: 376, z: 2.04 }, { t: 46.6, x: 700, y: 390, z: 1.6 },
  { t: 47.6, x: 740, y: 320, z: 1.4, ry: -4 }, { t: 48.6, x: 812, y: 330, z: 1.75 },
  { t: 49.7, x: 812, y: 420, z: 1.8 }, { t: 50.4, x: 812, y: 520, z: 1.85 }, { t: 51.0, x: 812, y: 522, z: 1.86 }, { t: 52.0, x: 668, y: 376, z: 0.85, rx: 6 }, { t: 58.6, x: 668, y: 376, z: 0.8, rx: 6 },
];
export const camera = (t: number) => {
  let i = 0;
  while (i < CAM.length - 2 && t >= CAM[i + 1].t) i++;
  const a = CAM[i], b = CAM[i + 1];
  // Short drifts between two close framings stay linear-ish, travelling moves ease.
  const travel = Math.hypot(b.x - a.x, b.y - a.y) > 40 || Math.abs(a.z - b.z) > 0.2;
  const k = p(t, a.t, b.t, travel ? inOut : Easing.inOut(Easing.sin));
  return {
    x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), z: Math.exp(mix(Math.log(a.z), Math.log(b.z), k)),
    rx: mix(a.rx ?? 0, b.rx ?? 0, k), ry: mix(a.ry ?? 0, b.ry ?? 0, k),
  };
};

/** Pointer path in window coordinates; click: true presses the button on arrival. */
export const POINTER: { t: number; x: number; y: number; click?: boolean }[] = [
  { t: 4.1, x: 900, y: 640 }, { t: 4.75, x: 610, y: 449, click: true }, { t: 5.85, x: 612, y: 451 },
  { t: 6.1, x: 600, y: 527, click: true }, { t: 6.75, x: 602, y: 529 }, { t: 7.1, x: 690, y: 579, click: true },
  { t: 8.6, x: 760, y: 330 }, { t: 11.6, x: 760, y: 330 }, { t: 12.4, x: 560, y: 404 }, { t: 13.05, x: 570, y: 408 },
  { t: 13.65, x: 122, y: 171, click: true }, { t: 14.1, x: 130, y: 178 }, { t: 14.75, x: 470, y: 271, click: true },
  { t: 15.3, x: 900, y: 700 }, { t: 15.6, x: 900, y: 700, click: true }, { t: 16.7, x: 904, y: 702 }, { t: 17.0, x: 1286, y: 702, click: true },
  { t: 18.1, x: 1260, y: 690 }, { t: 18.8, x: 116, y: 215, click: true }, { t: 19.2, x: 130, y: 222 }, { t: 20.0, x: 1196, y: 306, click: true },
  { t: 21.25, x: 372, y: 393, click: true }, { t: 21.7, x: 380, y: 398 }, { t: 22.5, x: 590, y: 482, click: true }, { t: 23.2, x: 600, y: 488 },
  { t: 24.2, x: 958, y: 648, click: true }, { t: 24.9, x: 940, y: 640 }, { t: 25.6, x: 118, y: 259, click: true }, { t: 26.2, x: 200, y: 280 },
  { t: 27.05, x: 1296, y: 364, click: true }, { t: 27.6, x: 1190, y: 428, click: true }, { t: 28.4, x: 1180, y: 520 }, { t: 30.0, x: 1000, y: 560 },
  { t: 30.65, x: 104, y: 303, click: true }, { t: 31.2, x: 740, y: 190, click: true }, { t: 31.7, x: 700, y: 285, click: true }, { t: 33.05, x: 701, y: 548, click: true }, { t: 33.35, x: 701, y: 549 }, { t: 33.95, x: 868, y: 560 },
  { t: 35.6, x: 868, y: 560 }, { t: 36.25, x: 112, y: 347, click: true }, { t: 37.0, x: 420, y: 420 }, { t: 39.3, x: 700, y: 480 },
  { t: 40.05, x: 1246, y: 62, click: true }, { t: 40.8, x: 106, y: 391, click: true }, { t: 41.4, x: 686, y: 560, click: true }, { t: 41.95, x: 836, y: 452, click: true }, { t: 42.7, x: 850, y: 470 },
  { t: 47.3, x: 700, y: 600 }, { t: 48.6, x: 478, y: 329, click: true }, { t: 48.95, x: 548, y: 329, click: true },
  { t: 49.3, x: 520, y: 439, click: true }, { t: 49.6, x: 672, y: 439, click: true }, { t: 50.0, x: 640, y: 552, click: true }, { t: 50.85, x: 812, y: 646, click: true }, { t: 51.6, x: 830, y: 660 },
];
export const EMAIL = "yusuf@example.com";
export const EMAIL_T = [4.9, 5.8] as const;
export const PASS_LEN = 10;
export const PASS_T = [6.2, 6.75] as const;
export const REPLY = "Maryam read beautifully today.";
export const REPLY_T = [15.65, 16.75] as const;
export const typed = (t: number, r: readonly [number, number], n: number) =>
  Math.floor(interpolate(t, [r[0], r[1]], [0, n], clamp));
/** Rank card moments. */
export const RANK_START = 43.05;
export const RANK_STEP = 0.42;
export const RANK_WIDE = RANK_START + RANK_STEP * 7;

/** Title slides: logo first, then "Teachers Portal" on its own. */
export const INTRO_TITLE = 2.45;
export const INTRO_END = 3.8;
export const OUTRO_TITLE = 53.65;

/** Picture time is stretched slightly per section so each picture lands on its voice line. */
const FILM = [0, 2.8, 3.95, 4.18, 7.29, 13.25, 17.62, 23.73, 28.21, 30.17, 33.1, 36.9, 39.22, 41.54, 42.56, 45.87, 47.97, 52.6];
const PIC = [0, INTRO_TITLE, INTRO_END, S.login, S.dashboard, S.messages, S.students, S.attendance, S.quran, 33.05, S.reports, S.points, RANK_START, RANK_WIDE, S.profile, S.outro, OUTRO_TITLE, 58.6];
export const toPicture = (film: number) => interpolate(film, FILM, PIC, clamp);
export const toFilm = (pic: number) => interpolate(pic, PIC, FILM, clamp);
export const AWARD_OPEN = 41.4;
export const AWARD_PICK = 41.95;
