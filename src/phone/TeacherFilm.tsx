import React from "react";
import { Audio } from "@remotion/media";
import { AbsoluteFill, Easing, Sequence, getStaticFiles, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { StarBurst } from "../Film";
import { Mark } from "../Logo";
import { C, PEOPLE, RANKS, TEACHER, body, head, quran } from "../theme";
import { Approval, Create, SignIn, Verify } from "../parent/Account";
import { AWARD_OPEN, AWARD_PICK, EMAIL, EMAIL_T, INTRO_END, INTRO_TITLE, PASS_LEN, PASS_T, RANK_START, RANK_STEP, RANK_WIDE, REPLY, REPLY_T, S, VO, inOut, mix, out, p, toFilm, toPicture } from "../timeline";
import { RankCard } from "../ui/Pages2";
import { Box } from "../ui/Shell";
import { Attendance, Award, Dashboard, DiaryPop, HERO, Login, Messages, Points, Profile, Quran, Reports, Students } from "./Pages";
import vo from "./vo.json";
import { Bar, Drawer, Finger, Tabs, Tap, Wide } from "./Shell";

/* The teachers' film for phones. It runs on the same picture clock as the wide film, with its own voice. */
const G = Easing.bezier(0.5, 0, 0.6, 1);
/** Value that moves between keyframes given as [start, end, value]. */
const steps = (t: number, first: number, q: [a: number, b: number, v: number][]) => q.reduce((v, [a, b, to]) => mix(v, to, p(t, a, b, inOut)), first);
type Cam = [t: number, x: number, y: number, z: number, ry?: number];
/* ---------- the account opening, put in where the title slide leaves ---------- */
/* The pictures were timed to an earlier recording: its lengths are WAS. `warp` moves every moment so each picture stays on its words with the lengths in vo.json; pauses between lines keep their length. */
const WAS = [3.38, 3.91, 4.555, 4.065, 5.805, 4.185, 4.59, 3.5, 5.29, 3.255, 4.955], FROM = [0], TO = [0];
VO.forEach(([n, at], i) => { const start = TO[TO.length - 1] + at - FROM[FROM.length - 1]; FROM.push(at, at + WAS[i]); TO.push(start, start + (vo as Record<string, number>)[n]); });
const LAST = TO[TO.length - 1], TAIL = 1.4;
const warp = (f: number) => interpolate(f, [...FROM, FROM[FROM.length - 1] + 9], [...TO, LAST + 9]), unwarp = (f: number) => interpolate(f, [...TO, LAST + 9], [...FROM, FROM[FROM.length - 1] + 9]);
/** Each part is drawn on its own clock (`len`) and lasts as long as its voice line needs; new recordings only need new lengths in vo.json. */
const PRE = 0.3, X = warp(toFilm(INTRO_END)), part = (at: number, len: number, min: number, voice: number) => ({ at, len, dur: Math.max(min, PRE + voice + 0.32) });
const CREATE = part(X, 7.8, 7.2, vo.create), VERIFY = part(X + CREATE.dur, 6.2, 5.7, vo.verify), INS = CREATE.dur + VERIFY.dur;
export const PHONE_DURATION = LAST + TAIL + INS;
type Part = ReturnType<typeof part>;
const film = (s: Part, t: number) => s.at + (t * s.dur) / s.len, local = (s: Part, f: number) => ((f - s.at) * s.len) / s.dur;
/** Film seconds of a moment on the main picture clock. */
const late = (f: number) => (f < X ? f : f + INS);
const ACC_TAPS: Tap[] = ([[CREATE, 2.6, 236, 678], [CREATE, 3.7, 150, 363], [CREATE, 4.75, 150, 441], [CREATE, 5.75, 150, 551], [CREATE, 6.95, 195, 603], [VERIFY, 2.55, 195, 543], [VERIFY, 5.55, 112, 719]] as [Part, number, number, number][]).map(([s, a, x, y]) => ({ f: film(s, a), x, y }));
const ACC_CAM: Cam[] = [[X, 195, 422, 1.98], ...([[CREATE, 0.6, 430, 2.05], [CREATE, 2.3, 545, 2.5], [CREATE, 3.3, 430, 2.4], [CREATE, 5.8, 470, 2.6], [CREATE, 7, 475, 2.62], [CREATE, 7.8, 440, 2.3], [VERIFY, 0.7, 330, 2.4], [VERIFY, 2.4, 390, 2.5], [VERIFY, 2.9, 380, 2.25], [VERIFY, 3.9, 430, 2.45], [VERIFY, 5.6, 460, 2.5], [VERIFY, 6.2, 422, 1.98]] as [Part, number, number, number][]).map(([s, a, y, z]): Cam => [film(s, a), 195, y, z])];
const Account: React.FC<{ f: number }> = ({ f }) => {
  const c = local(CREATE, f), v = local(VERIFY, f), views: [number, React.ReactNode][] = [[-9, <SignIn t={-9} />], [film(CREATE, 2.8), <Create t={c - 3} email={EMAIL} />], [film(VERIFY, 0.05), <Verify t={v} email={EMAIL} />], [film(VERIFY, 2.75), <Approval t={v} email={EMAIL} />], [X + INS - 0.42, <SignIn t={-9} />]];
  const i = views.reduce((n, q, j) => (f >= q[0] ? j : n), 0), k = i ? p(f, views[i][0], views[i][0] + 0.42, inOut) : 1;
  return (<>{k < 1 && <>{views[i - 1][1]}<div style={{ position: "absolute", inset: 0, background: "#000", opacity: k * 0.25 }} /></>}<div key={i} style={{ position: "absolute", inset: 0, translate: `${(1 - k) * 390}px 0px` }}>{views[i][1]}</div></>);
};

/** Pages: when they appear, how they are opened (menu entry or bottom tab), and how they scroll. */
const PAGES: { at: number; El: React.FC<{ t: number }>; tab: number; menu?: number; scroll?: (t: number) => number }[] = [
  { at: S.dashboard, El: Dashboard, tab: 0, scroll: (t) => steps(t, 0, [[11.4, 12.4, 290]]) },
  { at: S.messages, El: Messages, tab: -1, menu: 1 },
  { at: S.students, El: Students, tab: 1 },
  { at: S.attendance, El: Attendance, tab: 2, scroll: (t) => steps(t, 0, [[26.1, 26.95, 70]]) },
  { at: S.quran, El: Quran, tab: -1, menu: 4, scroll: (t) => steps(t, 0, [[31.85, 32.75, 200], [34.0, 34.7, 292]]) },
  { at: S.reports, El: Reports, tab: 3, scroll: (t) => steps(t, 0, [[37.8, 38.6, 300], [39.45, 39.9, 0]]) },
  { at: S.points, El: Points, tab: -1, menu: 6, scroll: (t) => steps(t, 0, [[40.95, 41.35, 540]]) },
  { at: S.profile, El: Profile, tab: -1, scroll: (t) => steps(t, 0, [[47.75, 48.45, 600], [49.65, 50.0, 1040]]) },
];
const OPEN = 0.62;
const TAPS: Tap[] = ([[4.75, 180, 503], [6.1, 180, 581], [7.1, 195, 633], [13.05, 52, 72], [13.65, 130, 192], [14.75, 170, 357], [15.6, 200, 736], [17, 346, 736], [18.8, 117, 790], [20, 276, 440],
  [21.25, 69, 351], [22.5, 102, 495], [24.2, 288, 783], [25.6, 195, 790], [27.05, 267, 383], [27.6, 240, 459], [30.05, 52, 72], [30.65, 130, 324], [31.2, 195, 318], [31.7, 150, 416], [33.05, 247, 541], [36.25, 273, 790], [40.05, 195, 202], [40.4, 52, 72], [40.8, 130, 412], [AWARD_OPEN, 288, 300], [AWARD_PICK, 313, 465],
  [48.6, 65, 284], [48.95, 133, 284], [49.3, 102, 648], [49.6, 258, 648], [50.0, 130, 466], [50.85, 195, 543]] as [number, number, number][]).map(([f, x, y]) => ({ f, x, y }));

const MAIN_CAM: Cam[] = [
  [3.5, 195, 422, 1.98], [4.6, 195, 480, 2.55], [6.9, 195, 520, 2.72], [8.5, 195, 400, 2.05, -4], [9.6, 195, 380, 2.3], [10.7, 195, 340, 2.62], [11.4, 195, 344, 2.65], [12.6, 195, 380, 2.62], [13.05, 195, 384, 2.45],
  [14.3, 195, 410, 2.3], [15.3, 195, 500, 2.62], [18.2, 195, 510, 2.68], [18.85, 195, 480, 2.3, 3], [19.6, 195, 400, 2.5], [20.7, 195, 360, 2.6], [21.6, 195, 440, 2.62], [23.4, 195, 520, 2.68], [24.9, 195, 540, 2.72],
  [25.6, 195, 500, 2.35], [26.6, 195, 460, 2.5], [27.3, 195, 450, 2.72], [28.2, 195, 454, 2.76], [29.3, 195, 480, 2.6], [29.95, 195, 480, 2.62], [30.65, 195, 420, 2.3], [31.3, 195, 400, 2.62], [31.75, 195, 402, 2.64], [32.8, 195, 500, 2.74], [34.0, 195, 504, 2.8], [34.8, 195, 540, 2.66], [35.7, 195, 544, 2.7],
  [36.3, 195, 500, 2.3], [37.2, 195, 390, 2.6], [38.6, 195, 420, 2.62], [39.4, 195, 424, 2.65], [40.0, 195, 380, 2.4], [41.4, 195, 390, 2.45], [42.0, 195, 425, 2.66], [42.7, 195, 427, 2.7], [47.35, 195, 400, 2.2], [48.4, 195, 420, 2.6], [51.1, 195, 430, 2.68], [52, 195, 422, 2],
];
const camera = (t: number, CAM = MAIN_CAM) => {
  let i = 0; while (i < CAM.length - 2 && t >= CAM[i + 1][0]) i++;
  const a = CAM[i], b = CAM[i + 1], travel = Math.hypot(b[1] - a[1], b[2] - a[2]) > 12 || Math.abs(a[3] - b[3]) > 0.12, k = p(t, a[0], b[0], travel ? inOut : Easing.inOut(Easing.sin));
  return { x: mix(a[1], b[1], k), y: mix(a[2], b[2], k), z: Math.exp(mix(Math.log(a[3]), Math.log(b[3]), k)), ry: mix(a[4] ?? 0, b[4] ?? 0, k) };
};

const Screen: React.FC<{ t: number }> = ({ t }) => {
  if (t < 7.72) return <Login t={t} />;
  const i = PAGES.reduce((n, q, j) => (t >= q.at ? j : n), 0), now = PAGES[i], k = i ? p(t, now.at, now.at + 0.4) : 1, next = PAGES[i + 1];
  const opening = next?.menu !== undefined && t > next.at - OPEN ? next : now.menu !== undefined && t < now.at + 0.5 ? now : null;
  const d = opening ? p(t, opening.at - (opening.menu === 6 ? 0.42 : OPEN) + 0.02, opening.at - 0.2) - p(t, opening.at + 0.02, opening.at + 0.36, inOut) : 0;
  const dim = Math.max(p(t, 20.02, 20.4) * (t < S.attendance ? 1 : 0), p(t, AWARD_OPEN + 0.02, AWARD_OPEN + 0.38) * (t < RANK_START + 0.2 ? 1 : 0));
  return (<>
    <Box x={0} y={101} w={390} h={743} style={{ overflow: "hidden" }}><Box x={0} y={-(now.scroll?.(t) ?? 0)} w={390} h={2600} style={{ translate: `0px ${(1 - k) * 34}px`, opacity: i ? p(t, now.at, now.at + 0.16) : 1 }}><now.El t={t} /></Box></Box>
    <Bar /><Tabs on={now.tab} /><Drawer k={d} on={-1} pick={opening?.menu ?? 0} hot={opening ? p(t, opening.at - 0.08, opening.at) : 0} />
    {dim > 0 && <Box x={0} y={0} w={390} h={844} style={{ background: "rgba(0,0,0,.74)", opacity: dim, zIndex: 32 }} />}
    <Box x={0} y={0} w={390} h={844} style={{ zIndex: dim > 0 ? 33 : -1 }}><DiaryPop t={t} /><Award t={t} /></Box>
  </>);
};

const World: React.FC<{ t: number; f: number; acc: boolean; c: ReturnType<typeof camera> }> = ({ t, f, acc, c }) => {
  const g1 = p(t, 7.12, 7.6, G), g2 = p(t, 8.0, 8.75, inOut), size = 40 + g1 * 2600, fade = 1 - p(t, 8.75, 9, (x) => x), big = 116 / 24 / c.z, cx = c.x, cy = c.y - 45 / c.z;
  const box = t < 7.6 ? { left: 195 - size / 2, top: 633 - size / 2, width: size, height: size, borderRadius: size } : { left: mix(-900, HERO.x, g2), top: mix(-900, HERO.y, g2), width: mix(2200, HERO.w, g2), height: mix(2700, HERO.h, g2), borderRadius: mix(0, HERO.r, g2) };
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: 1170, height: 2532, transformOrigin: "0 0", transform: `translate(540px, 1040px) ${Math.abs(c.ry) < 0.01 ? "" : `perspective(2800px) rotateY(${c.ry}deg) `}scale(${c.z / 3}) translate(${-c.x * 3}px, ${-c.y * 3}px)` }}>
      <div style={{ position: "relative", width: 390, height: 844, zoom: 3, fontFamily: body }}>
        <div style={{ position: "absolute", inset: -11, borderRadius: 60, background: "#16181B", boxShadow: "0 50px 90px -34px rgba(80,55,15,.55), inset 0 0 0 1.5px #3A3F45" }} />
        <div style={{ position: "absolute", inset: 0, borderRadius: 49, overflow: "hidden", background: C.page, isolation: "isolate" }}>{acc ? <Account f={f} /> : <Screen t={t} />}<div style={{ position: "absolute", left: 143, top: 11, width: 104, height: 29, borderRadius: 20, background: "#0B0B0C", zIndex: 50 }} /></div>
        {t > 7.12 && t < 9 && <div style={{ position: "absolute", overflow: "hidden", background: C.green, opacity: fade, zIndex: 55, ...box }}><StarBurst t={t} x={cx - box.left} y={cy - box.top} u={1 / c.z} fade={1 - g2} /></div>}
        {t > 7.3 && t < 9 && <div style={{ position: "absolute", left: mix(cx - 83 * big, HERO.x + 20, g2), top: mix(cy - 24 * big, HERO.y + 24, g2), width: 340, transformOrigin: "0 0", scale: String(mix(big, 1, g2)), color: "#fff", whiteSpace: "nowrap", opacity: fade, zIndex: 56 }}>
          <div style={{ height: 16, overflow: "hidden" }}><div style={{ fontSize: 11, fontWeight: 600, letterSpacing: 1.8, opacity: 0.8, translate: `0px ${(1 - p(t, 7.36, 7.8)) * 17}px` }}>ASSALAMU ALAIKUM</div></div><div style={{ position: "absolute", left: 0, top: 19, height: 34, overflow: "hidden" }}><div style={{ fontFamily: head, fontWeight: 700, fontSize: 24, letterSpacing: "-.02em", translate: `0px ${(1 - p(t, 7.44, 7.92)) * 34}px` }}>{TEACHER.name}</div></div></div>}
        <Finger taps={acc ? ACC_TAPS : TAPS} f={acc ? f : t} z={c.z} />
      </div>
    </div>
  );
};

/** One rank card per beat, then all seven as a list. */
const Ranks: React.FC<{ t: number }> = ({ t }) => {
  if (t < RANK_START - 0.45 || t > S.profile + 0.5) return null;
  const inn = p(t, RANK_START - 0.45, RANK_START + 0.05, inOut), off = p(t, S.profile, S.profile + 0.45, inOut), people = [...PEOPLE].reverse();
  let pos = 0;
  for (let i = 1; i < 7; i++) pos += p(t, RANK_START + i * RANK_STEP - 0.16, RANK_START + i * RANK_STEP + 0.24, Easing.bezier(0.5, 0, 0.1, 1));
  return (
    <AbsoluteFill style={{ background: C.cream, clipPath: `inset(${(1 - inn) * 100}% 0 ${off * 100}% 0)`, fontFamily: body, overflow: "hidden" }}><Wide y={pos * 40} />
      <AbsoluteFill style={{ perspective: 2400, opacity: 1 - p(t, RANK_WIDE - 0.05, RANK_WIDE + 0.25) }}>{people.map((s, i) => { const d = i - pos, near = Math.max(0, 1 - Math.abs(d)), at = RANK_START + i * RANK_STEP; return Math.abs(d) > 1.9 ? null : <div key={s.n} style={{ position: "absolute", left: 540 - 340, top: 540, transform: `translate3d(${d * 790}px, 0px, ${-380 + near * 380}px) rotateY(${Math.max(-1, Math.min(1, d)) * -26}deg)`, zIndex: Math.round(10 - Math.abs(d) * 3) }}><RankCard i={i} name={s.n} pts={s.n === "Maryam Ali" ? 253 : s.pts} w={680} stars={p(t, at - 0.05, at + 0.7, out)} /></div>; })}</AbsoluteFill>
      {t > RANK_WIDE - 0.05 && RANKS.map((r, i) => { const k = p(t, RANK_WIDE + (6 - i) * 0.05, RANK_WIDE + 0.5 + (6 - i) * 0.05, out), dark = i === 6; return <div key={r.title} style={{ position: "absolute", left: 70, top: 1610 - i * 222, width: 940, height: 194, borderRadius: 38, padding: 6, boxSizing: "border-box", background: `linear-gradient(120deg, ${r.frame})`, opacity: Math.min(1, k * 1.6), translate: `0px ${(1 - k) * 110}px` }}><div style={{ height: "100%", borderRadius: 32, background: `linear-gradient(120deg, ${r.card})`, display: "flex", alignItems: "center", padding: "0 44px" }}><div style={{ flex: 1 }}><div style={{ fontFamily: head, fontWeight: 700, fontSize: 48, letterSpacing: "-.02em", color: dark ? "#FFFBEB" : C.ink }}>{r.title}</div><div dir="rtl" style={{ fontFamily: quran, fontSize: 34, lineHeight: "62px", textAlign: "left", color: r.accent }}>{r.ar}</div></div><div style={{ fontWeight: 800, fontSize: 74, color: r.accent }}>{r.min}{dark && "+"}</div></div></div>; })}
    </AbsoluteFill>
  );
};

const LABELS: [number, number, string][] = [
  [4.05, 6.9, "3. Sign in"], [9.0, 13.0, "Everything for today, on one screen"], [14.05, 17.9, "Chat with every parent"], [19.4, 25.1, "A daily diary for every student"], [26.1, 29.95, "Attendance in one tap"],
  [32.0, 34.0, "Mark mistakes as they recite"], [36.8, 39.95, "Monthly reports, ready to print"], [42.9, 46.95, "Seven ranks to climb"], [47.9, 51.1, "Your teaching profile"],
];
const Label: React.FC<{ t: number; list?: typeof LABELS }> = ({ t, list = LABELS }) => (<>{list.filter(([a, b]) => t > a && t < b + 0.35).map(([a, b, l]) => { const k = p(t, a, a + 0.5, inOut), q = p(t, b, b + 0.35, inOut); return (
  <div key={l} style={{ position: "absolute", left: 0, right: 0, top: 58, display: "flex", justifyContent: "center" }}><div style={{ clipPath: `inset(0 ${(1 - k) * 100}% 0 ${q * 100}% round 18px)`, background: C.green, color: "#fff", borderRadius: 18, padding: "21px 38px 24px 30px", display: "flex", alignItems: "center", gap: 22, fontFamily: head, fontWeight: 700, fontSize: 48, letterSpacing: "-.02em", whiteSpace: "nowrap" }}><span style={{ width: 10, height: 48, borderRadius: 5, background: C.orange }} /><span style={{ display: "flex", gap: 12 }}>{l.split(" ").map((w, i) => <span key={i} style={{ display: "inline-block", translate: `0px ${(1 - p(t, a + 0.12 + i * 0.045, a + 0.62 + i * 0.045)) * 64}px` }}>{w}</span>)}</span></div></div>); })}</>);

const LogoCard: React.FC<{ t: number; at: number }> = ({ t, at }) => <AbsoluteFill style={{ background: C.cream, alignItems: "center", justifyContent: "center" }}><div style={{ scale: String(1 + 0.03 * p(t, at, at + 3, (x) => x)) }}><Mark t={t} at={at} w={640} /></div></AbsoluteFill>;
/** "Teachers Portal" on its own cream slide. */
const Title: React.FC<{ t: number; at: number; end?: number }> = ({ t, at, end }) => {
  const k = p(t, at, at + 0.55, inOut), q = end ? p(t, end, end + 0.55, inOut) : 0;
  return k <= 0 || q >= 1 ? null : <AbsoluteFill style={{ background: C.cream, clipPath: `inset(${(1 - k) * 100}% 0 ${q * 100}% 0)`, overflow: "hidden" }}><Wide y={(t - at) * 14} /><AbsoluteFill style={{ alignItems: "center", justifyContent: "center", translate: `0px ${(1 - k) * 200 - q * 200}px` }}>{["Teachers", "Portal"].map((w, i) => <div key={w} style={{ overflow: "hidden", height: 226, padding: "0 24px" }}><div style={{ fontFamily: head, fontWeight: 700, fontSize: 196, lineHeight: "226px", letterSpacing: "-.04em", color: i ? C.green : C.ink, translate: `0px ${(1 - p(t, at + 0.22 + i * 0.1, at + 0.95 + i * 0.1, out)) * 230}px` }}>{w}</div></div>)}<div style={{ width: 180 * p(t, at + 0.45, at + 1.05, inOut), height: 10, borderRadius: 8, background: C.orange, marginTop: 40 }} /></AbsoluteFill></AbsoluteFill>;
};

type Cue = [at: number, file: string, volume: number];
const typing = ([a, b]: readonly [number, number], n: number, v: number): Cue[] => { const m = Math.min(n, Math.floor((b - a) / 0.075)); return Array.from({ length: m }).map((_, i): Cue => [a + ((i + 0.5) / m) * (b - a), `key${1 + ((i * 5) % 7)}`, v * (0.8 + 0.2 * Math.abs(Math.sin(i * 3.1)))]); };
const CUES: Cue[] = [
  [0.2, "cloth", 0.3], [1.15, "paper", 0.22], [INTRO_TITLE + 0.05, "cloth2", 0.36], [INTRO_END + 0.05, "cloth", 0.36], ...typing(EMAIL_T, EMAIL.length, 0.5), ...typing(PASS_T, PASS_LEN, 0.5), ...typing(REPLY_T, REPLY.length, 0.36), ...typing([22.95, 23.8], 14, 0.3), ...typing([50.02, 50.6], 9, 0.3),
  ...TAPS.map((q): Cue => [q.f - 0.02, "click", 0.5]), [7.12, "sweep", 0.6], [7.42, "fan", 0.26], [7.62, "glass", 0.2], [8.02, "cloth2", 0.42], [8.68, "book", 0.24], ...PAGES.slice(1).map((q, i): Cue => [q.at + 0.03, i % 2 ? "page1" : "page2", 0.3]), ...[13.08, 30.08, 40.43].map((s): Cue => [s, "cloth2", 0.18]),
  [14.95, "tap", 0.28], [15.12, "tap2", 0.28], [15.32, "tap", 0.28], [17.05, "tap2", 0.36], [20.03, "paper", 0.32], [21.3, "slide1", 0.26], [22.55, "slide3", 0.26], [27.63, "tap", 0.36], [33.1, "pencil", 0.55], [34.45, "slide2", 0.34], [AWARD_OPEN + 0.03, "paper", 0.3], [AWARD_PICK + 0.05, "coins", 0.3], [RANK_START - 0.42, "cloth", 0.4],
  ...Array.from({ length: 6 }).map((_, i): Cue => [RANK_START + (i + 1) * RANK_STEP - 0.12, `slide${1 + (i % 4)}`, 0.38]), [RANK_WIDE, "fan", 0.4], [S.outro + 0.08, "cloth", 0.45],
];
const ACC_LABELS: typeof LABELS = [[film(CREATE, 0.5), film(CREATE, 7), "1. Create your account"], [film(VERIFY, 0.15), film(VERIFY, 5.4), "2. Verify and get approved"]];
const span = (s: Part, a: number, b: number) => [film(s, a), film(s, b)] as const;
const ACC_CUES: Cue[] = [
  ...ACC_TAPS.map((q): Cue => [q.f - 0.02, "click", 0.45]), [film(CREATE, 2.82), "page2", 0.3], ...typing(span(CREATE, 3.85, 4.6), EMAIL.length, 0.3), ...typing(span(CREATE, 4.9, 5.6), 10, 0.45), ...typing(span(CREATE, 5.9, 6.6), 10, 0.45),
  [film(VERIFY, 0.07), "page1", 0.3], [film(VERIFY, 0.5), "glass", 0.24], ...typing(span(VERIFY, 1.45, 2.3), 6, 0.5), [film(VERIFY, 2.77), "page2", 0.3], [X + INS - 0.4, "page1", 0.3],
];
export const TeacherPhoneFilm: React.FC = () => {
  const { fps } = useVideoConfig(), now = useCurrentFrame() / fps, acc = now >= X && now < X + INS, t = toPicture(unwarp(now < X ? now : Math.max(X, now - INS))), c = acc ? camera(now, ACC_CAM) : camera(t), have = new Set(getStaticFiles().map((q) => q.name)), up = p(t, S.outro + 0.05, S.outro + 0.6, inOut), f = (s: number) => Math.max(0, Math.round(s * fps));
  return (
    <AbsoluteFill style={{ background: C.cream, overflow: "hidden" }}><Wide x={(c.x - 195) * 0.3} y={(c.y - 422) * 0.3} /><World t={t} f={now} acc={acc} c={c} />
      {t < INTRO_TITLE + 0.6 && <LogoCard t={t} at={0.15} />}{now < X + 1 && <Title t={now < X ? t : INTRO_END + now - X} at={INTRO_TITLE} end={INTRO_END} />}<Ranks t={t} />{acc ? <Label t={now} list={ACC_LABELS} /> : <Label t={t} />}
      {up > 0 && <AbsoluteFill style={{ clipPath: `inset(${(1 - up) * 100}% 0 0 0)` }}><LogoCard t={t} at={S.outro + 0.35} /></AbsoluteFill>}
      {VO.filter(([n]) => have.has(`phone-vo/${n}.wav`)).map(([n, at]) => <Sequence key={n} name={`Voice ${n}`} from={f(late(warp(at)))} layout="none"><Audio src={staticFile(`phone-vo/${n}.wav`)} /></Sequence>)}
      {([["create", CREATE], ["verify", VERIFY]] as [string, Part][]).filter(([n]) => have.has(`phone-vo/${n}.wav`)).map(([n, s]) => <Sequence key={n} name={`Voice ${n}`} from={f(s.at + PRE)} layout="none"><Audio src={staticFile(`phone-vo/${n}.wav`)} /></Sequence>)}
      {ACC_CUES.map(([at, n, v], i) => <Sequence key={`a${i}`} name={`Sound ${n}`} from={f(at)} durationInFrames={Math.ceil(fps * 1.2)} layout="none"><Audio src={staticFile(`sfx/${n}.wav`)} volume={v} /></Sequence>)}
      {CUES.map(([at, n, v], i) => <Sequence key={i} name={`Sound ${n}`} from={f(late(warp(toFilm(at))))} durationInFrames={Math.ceil(fps * 1.2)} layout="none"><Audio src={staticFile(`sfx/${n}.wav`)} volume={v} /></Sequence>)}
    </AbsoluteFill>
  );
};
