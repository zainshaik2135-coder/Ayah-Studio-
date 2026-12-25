import React from "react";
import { Audio } from "@remotion/media";
import { AbsoluteFill, Easing, Sequence, getStaticFiles, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Calendar, ChevronRight, FileText, LayoutDashboard, LayoutGrid, Users, X } from "lucide-react";
import { Lattice, Logo, Mark } from "../Logo";
import { StatusBar } from "../parent/Ui";
import { C, PEOPLE, TEACHER, body, head } from "../theme";
import { inOut, mix, out, p } from "../timeline";
import { Avatar, Box, NAV, card } from "../ui/Shell";
import { Cue, Plan, between } from "./engine";

/** Orange outline that points at what the voice is explaining. */
export const Ring: React.FC<{ f: number; a: number; b: number; x: number; y: number; w: number; h: number; r?: number }> = ({ f, a, b, x, y, w, h, r = 14 }) => {
  const k = between(f, a, b, 0.32), g = 5 + (1 - p(f, a, a + 0.45)) * 16;
  return k <= 0 ? null : <div style={{ position: "absolute", left: x - g, top: y - g, width: w + g * 2, height: h + g * 2, borderRadius: r + g, boxSizing: "border-box", border: `2.6px solid ${C.orange}`, boxShadow: "0 0 0 4px rgba(255,149,0,.2)", opacity: k, zIndex: 40 }} />;
};

/** Touch dot: fades in before a tap, glides between close ones, and lifts away. */
const Finger: React.FC<{ plan: Plan; f: number; z: number; hide: number }> = ({ plan, f, z, hide }) => {
  const q = plan.taps, n = q.findIndex((x) => x.f > f), b = n < 0 ? null : q[n], a = n > 0 ? q[n - 1] : n < 0 ? q[q.length - 1] : null;
  const near = Math.max(b ? p(f, b.f - 0.55, b.f - 0.28) : 0, a ? 1 - p(f, a.f + 0.25, a.f + 0.48) : 0) * (1 - hide);
  if (near <= 0 || (!a && !b)) return null;
  const gap = a && b ? b.f - a.f : 9, glide = gap < 1.25, k = glide ? p(f, a!.f + 0.1, b!.f - 0.06, Easing.bezier(0.5, 0, 0.2, 1)) : 0;
  const still = a && f - a.f < 0.5 ? a : b ?? a!, x = glide ? mix(a!.x, b!.x, k) : still.x, y = glide ? mix(a!.y, b!.y, k) : still.y;
  const c = q.filter((s) => s.press && f >= s.f - 0.08 && f < s.f + 0.5).pop(), down = c ? p(f, c.f - 0.08, c.f) - p(f, c.f + 0.04, c.f + 0.22) : 0, ring = c ? p(f, c.f, c.f + 0.45) : 0, u = 2.3 / z;
  return (
    <div style={{ position: "absolute", left: x, top: y, opacity: near, zIndex: 60 }}>
      {ring > 0 && ring < 1 && <div style={{ position: "absolute", left: -32 * u, top: -32 * u, width: 64 * u, height: 64 * u, boxSizing: "border-box", borderRadius: "50%", border: `${2.6 * u}px solid ${C.orange}`, scale: String(0.4 + ring * 0.75), opacity: 1 - ring }} />}
      <div style={{ position: "absolute", left: -15 * u, top: -15 * u, width: 30 * u, height: 30 * u, borderRadius: "50%", background: "rgba(30,30,30,.34)", border: `${2 * u}px solid rgba(255,255,255,.92)`, boxSizing: "border-box", boxShadow: "0 3px 10px rgba(0,0,0,.28)", scale: String(1 - down * 0.24) }} />
    </div>
  );
};

/* ---------- the teachers portal on a phone ---------- */
const Bar: React.FC = () => (<>
  <Box x={0} y={0} w={390} h={101} style={{ background: "#fff", borderBottom: `1px solid ${C.line}`, zIndex: 19 }} /><StatusBar />
  <Box x={12} y={53} w={81} h={39} style={{ border: "2px solid #111", borderRadius: 8, background: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 12.5, letterSpacing: 1.2, color: "#111", zIndex: 20 }}>MENU</Box>
  <Box x={150} y={60} w={30} h={24} style={{ background: C.cream, zIndex: 20 }}><Logo w={30} /></Box><Box x={188} y={63} style={{ fontWeight: 600, fontSize: 14, color: C.ink, zIndex: 20 }}>ALNOOR</Box>
  <Box x={346} y={58} w={30} h={30} style={{ borderRadius: 30, background: "#E9EEE4", color: C.green, display: "grid", placeItems: "center", fontSize: 13, fontWeight: 500, zIndex: 20 }}>Y</Box>
</>);
const TABS = [["Dashboard", LayoutDashboard], ["Students", Users], ["Attendance", Calendar], ["Reports", FileText], ["More", LayoutGrid]] as const;
const Tabs: React.FC<{ on: number }> = ({ on }) => (
  <Box x={0} y={768} w={390} h={76} style={{ background: "#fff", borderRadius: "16px 16px 0 0", boxShadow: "0 -4px 18px rgba(15,23,42,.08)", zIndex: 20 }}>
    {TABS.map(([n, I], i) => <Box key={n} x={i * 78} y={9} w={78} style={{ textAlign: "center", color: i === on ? C.green : "#94A3B8", fontSize: 10.5, fontWeight: 600 }}><div style={{ width: 42, height: 28, borderRadius: 14, margin: "0 auto 3px", background: i === on ? C.tint : "transparent", display: "grid", placeItems: "center" }}><I size={19} strokeWidth={1.8} /></div>{n}</Box>)}
    <Box x={128} y={67} w={134} h={4.5} style={{ background: "#111", borderRadius: 4 }} />
  </Box>
);
/** Slide-out menu; an entry sits at y = 148 + 44 * index. */
const Drawer: React.FC<{ k: number; on: number; pick: number; hot: number }> = ({ k, on, pick, hot }) => k <= 0 ? null : (<>
  <Box x={0} y={0} w={390} h={844} style={{ background: "rgba(0,0,0,.5)", opacity: k, zIndex: 30 }} />
  <Box x={-288 * (1 - k)} y={0} w={288} h={844} style={{ background: "#fff", zIndex: 31 }}>
    <Box x={22} y={57} w={44} h={35} style={{ background: C.cream }}><Logo w={44} /></Box><Box x={76} y={55} style={{ fontFamily: head, fontWeight: 700, fontSize: 16.5, color: C.ink }}>ALNOOR</Box><Box x={76} y={78} style={{ fontSize: 12, color: C.mute }}>Attendance</Box><Box x={250} y={64}><X size={18} color="#555" /></Box><Box x={0} y={112} w={288} h={1} style={{ background: C.line }} />
    {NAV.map(([n, I], i) => { const g = i === pick ? hot : 0, me = i === on && hot < 0.3; return <Box key={n} x={16} y={128 + i * 44} w={256} h={40} style={{ borderRadius: 12, background: g > 0.02 ? `rgba(255,214,153,${g})` : me ? C.tint : "transparent", color: g > 0.3 ? "#B45309" : me ? C.green : "#475569", display: "flex", alignItems: "center", gap: 12, paddingLeft: 12, fontSize: 14.5, fontWeight: g > 0.3 ? 700 : 500 }}><I size={20} strokeWidth={1.8} />{n}{(me || g > 0.3) && <ChevronRight size={15} style={{ marginLeft: "auto", marginRight: 12 }} />}</Box>; })}
    <Box x={16} y={752} w={256} h={58} style={{ background: "#F8FAFC", borderRadius: 12, display: "flex", alignItems: "center", gap: 11, paddingLeft: 11 }}><Avatar n={TEACHER.name} size={37} bg="#E4E9DF" /><div><div style={{ fontSize: 13.5, fontWeight: 500, color: C.ink }}>{TEACHER.name}</div><div style={{ fontSize: 11.5, color: C.mute, marginTop: 2 }}>{TEACHER.email}</div></div></Box>
  </Box>
</>);
/** The dashboard, before the menu is opened. */
const Home: React.FC = () => (<>
  <Box x={16} y={16} w={358} h={268} style={{ background: C.green, borderRadius: 24, color: "#fff", overflow: "hidden" }}><Box x={256} y={-62} w={160} h={160} style={{ borderRadius: 200, background: "rgba(255,255,255,.07)" }} /><Box x={24} y={26} style={{ fontSize: 11, fontWeight: 600, letterSpacing: 1.8, opacity: 0.8 }}>ASSALAMU ALAIKUM</Box><Box x={24} y={46} style={{ fontFamily: head, fontWeight: 700, fontSize: 26, letterSpacing: "-.02em" }}>{TEACHER.name}</Box><Box x={24} y={84} style={{ fontSize: 12.5, opacity: 0.85 }}>ALNOOR QURAN ACADEMY ATTENDANCE</Box>
    {[["TOTAL STUDENTS", "7"], ["TODAY'S DATE", "Fri, Dec 25"]].map(([l, v], i) => <Box key={l} x={24} y={116 + i * 70} w={310} h={62} style={{ background: "rgba(255,255,255,.1)", border: "1px solid rgba(255,255,255,.12)", borderRadius: 14, padding: "9px 14px" }}><div style={{ fontSize: 10.5, opacity: 0.8 }}>{l}</div><div style={{ fontFamily: head, fontWeight: 700, fontSize: 18, marginTop: 4 }}>{v}</div></Box>)}</Box>
  <Box x={16} y={308} style={{ fontFamily: head, fontWeight: 700, fontSize: 18, color: C.ink }}>Recent Students</Box>
  {PEOPLE.slice(0, 5).map((q, i) => <Box key={q.n} x={16} y={344 + i * 74} w={358} h={64} style={{ ...card, border: "none", display: "flex", alignItems: "center", gap: 14, paddingLeft: 16, fontSize: 15.5, fontWeight: 500, color: C.ink }}><Avatar n={q.n} size={38} />{q.n}</Box>)}
</>);

const Label: React.FC<{ plan: Plan; f: number }> = ({ plan, f }) => {
  let step = 0;
  return (<>{plan.plan.map((b) => {
    if (!b.label) return null;
    const n = ++step, a = b.start + 0.2, e = b.start + b.dur - 0.4;
    if (f < a || f > e + 0.35) return null;
    const k = p(f, a, a + 0.5, inOut), q = p(f, e, e + 0.35, inOut);
    return (
      <div key={b.n} style={{ position: "absolute", left: 0, right: 0, top: 58, display: "flex", justifyContent: "center", zIndex: 5 }}><div style={{ clipPath: `inset(0 ${(1 - k) * 100}% 0 ${q * 100}% round 14px)`, background: C.green, color: "#fff", borderRadius: 14, padding: "15px 36px 16px 16px", display: "flex", alignItems: "center", gap: 24, fontFamily: head, fontWeight: 700, fontSize: 44, letterSpacing: "-.02em", whiteSpace: "nowrap" }}>
        <span style={{ width: 62, height: 62, borderRadius: 11, background: C.orange, display: "grid", placeItems: "center", fontSize: 36 }}>{n}</span>
        <span style={{ display: "flex", gap: 11 }}>{b.label.split(" ").map((w, i) => <span key={i} style={{ display: "inline-block", translate: `0px ${(1 - p(f, a + 0.12 + i * 0.045, a + 0.62 + i * 0.045)) * 60}px` }}>{w}</span>)}</span>
      </div></div>
    );
  })}</>);
};

const Wide: React.FC<{ x?: number; y: number }> = ({ x = 0, y }) => <div style={{ position: "absolute", left: -420, top: 0 }}><Lattice h={3000} x={x} y={y} /></div>;
/** Logo, then the title on the same cream: no green slides in the training videos. */
const Intro: React.FC<{ f: number; end: number; title: string }> = ({ f, end, title }) => {
  const cut = Math.min(2.75, end * 0.42), k = p(f, cut, cut + 0.5, inOut), q = p(f, end - 0.35, end + 0.25, inOut);
  if (q >= 1) return null;
  return (
    <AbsoluteFill style={{ background: C.cream, clipPath: `inset(0 0 ${q * 100}% 0)`, overflow: "hidden" }}>
      <div style={{ opacity: k }}><Wide y={f * 10} /></div>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", translate: `0px ${-k * 150}px`, opacity: 1 - p(f, cut, cut + 0.35) }}><Mark t={f} at={0.15} w={560} /></AbsoluteFill>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", translate: `0px ${-q * 160}px` }}>
        <div style={{ overflow: "hidden" }}><div style={{ fontFamily: body, fontWeight: 600, fontSize: 52, lineHeight: "72px", color: C.green, translate: `0px ${(1 - p(f, cut + 0.25, cut + 0.9)) * 70}px` }}>Teacher training</div></div>
        <div style={{ overflow: "hidden", padding: "0 30px" }}><div style={{ fontFamily: head, fontWeight: 700, fontSize: 150, lineHeight: "196px", letterSpacing: "-.035em", color: C.ink, translate: `0px ${(1 - p(f, cut + 0.35, cut + 1.1)) * 220}px` }}>{title}</div></div>
        <div style={{ width: 160 * p(f, cut + 0.7, cut + 1.3, inOut), height: 9, borderRadius: 8, background: C.orange, marginTop: 10 }} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
/** Ends on the logo alone. */
const Outro: React.FC<{ f: number; from: number }> = ({ f, from }) => {
  const k = p(f, from, from + 0.55, inOut);
  return k <= 0 ? null : <AbsoluteFill style={{ background: C.cream, clipPath: `inset(${(1 - k) * 100}% 0 0 0)`, alignItems: "center", justifyContent: "center" }}><div style={{ scale: String(1 + 0.03 * p(f, from, from + 5, (x) => x)) }}><Mark t={f} at={from + 0.3} w={640} /></div></AbsoluteFill>;
};

type Props = {
  plan: Plan; title: string; cues: Cue[];
  /** When the menu opens, when an entry is tapped, and which one; the page shows from then on. */
  menu: { open: number; pick: number; item: number }; tab?: number; scroll?: (f: number) => number;
  /** y = 0 of the page is just under the header (screen y 101); pop-ups and marks use screen positions. */
  page: React.FC<{ f: number }>; modal?: React.FC<{ f: number }>; dim?: (f: number) => number; marks?: React.FC<{ f: number }>;
  /** Full-screen inserts that cover the phone, such as what parents see. */
  inserts?: { a: number; b: number; el: React.FC<{ f: number }> }[];
};
const SX = 540, SY = 1040;
export const SopFilm: React.FC<Props> = ({ plan, title, cues, menu, tab = -1, scroll, page: Page, modal: Modal, dim, marks: Marks, inserts = [] }) => {
  const { fps } = useVideoConfig(), f = useCurrentFrame() / fps, c = plan.camera(f), last = plan.plan[plan.plan.length - 1], d = dim?.(f) ?? 0;
  const have = new Set(getStaticFiles().map((q) => q.name)), at = (s: number) => Math.max(0, Math.round(s * fps));
  const cover = Math.max(0, ...inserts.map((i) => between(f, i.a, i.b, 0.4))), here = f >= menu.pick + 0.18, drawer = p(f, menu.open + 0.05, menu.open + 0.42) - p(f, menu.pick + 0.22, menu.pick + 0.55, inOut);
  return (
    <AbsoluteFill style={{ background: C.cream, overflow: "hidden" }}>
      <Wide x={(c.x - 195) * 0.3} y={(c.y - 422) * 0.3} />
      <div style={{ position: "absolute", left: 0, top: 0, width: 1170, height: 2532, transformOrigin: "0 0", transform: `translate(${SX}px, ${SY}px) ${Math.abs(c.ry) < 0.01 ? "" : `perspective(2800px) rotateY(${c.ry}deg) `}scale(${c.z / 3}) translate(${-c.x * 3}px, ${-c.y * 3}px)` }}>
        <div style={{ position: "relative", width: 390, height: 844, zoom: 3, fontFamily: body }}>
          <div style={{ position: "absolute", inset: -11, borderRadius: 60, background: "#16181B", boxShadow: "0 50px 90px -34px rgba(80,55,15,.55), inset 0 0 0 1.5px #3A3F45" }} />
          <div style={{ position: "absolute", inset: 0, borderRadius: 49, overflow: "hidden", background: C.page, isolation: "isolate" }}>
            <Box x={0} y={101} w={390} h={743} style={{ overflow: "hidden" }}><Box x={0} y={here && scroll ? -scroll(f) : 0} w={390} h={2600}>{here ? <Page f={f} /> : <Home />}</Box></Box>
            <Bar /><Tabs on={here ? tab : 0} /><Drawer k={drawer} on={0} pick={menu.item} hot={p(f, menu.pick - 0.06, menu.pick + 0.02)} />
            {d > 0 && <Box x={0} y={0} w={390} h={844} style={{ background: "rgba(0,0,0,.72)", opacity: d, zIndex: 32 }} />}
            {Modal && <Box x={0} y={0} w={390} h={844} style={{ zIndex: d > 0 ? 33 : -1 }}><Modal f={f} /></Box>}
            <div style={{ position: "absolute", left: 143, top: 11, width: 104, height: 29, borderRadius: 20, background: "#0B0B0C", zIndex: 50 }} />
          </div>
          {Marks && <Marks f={f} />}
          <Finger plan={plan} f={f} z={c.z} hide={cover} />
        </div>
      </div>
      {inserts.map(({ a, b, el: El }, i) => { const k = p(f, a, a + 0.55, inOut), q = p(f, b, b + 0.55, inOut); return k > 0 && q < 1 ? <AbsoluteFill key={i} style={{ background: C.cream, clipPath: `inset(${(1 - k) * 100}% 0 ${q * 100}% 0)`, overflow: "hidden" }}><Wide y={(f - a) * 8} /><El f={f} /></AbsoluteFill> : null; })}
      <Label plan={plan} f={f} />
      <Intro f={f} end={plan.plan[0].dur} title={title} />
      <Outro f={f} from={last.start - 0.1} />
      {plan.plan.filter((b) => !b.skip && have.has(`sop/${plan.key}/${b.n}.wav`)).map((b) => <Sequence key={b.n} name={`Voice ${b.n}`} from={at(b.start + 0.3)} layout="none"><Audio src={staticFile(`sop/${plan.key}/${b.n}.wav`)} /></Sequence>)}
      {plan.taps.filter((q) => q.press).map((q, i) => <Sequence key={`t${i}`} name="Sound click" from={at(q.f - 0.02)} durationInFrames={Math.ceil(fps)} layout="none"><Audio src={staticFile("sfx/click.wav")} volume={0.5} /></Sequence>)}
      {([[1, 0.2, "cloth", 0.3], [1, 1.15, "paper", 0.2], ...cues] as Cue[]).map(([b, t, n, v], i) => <Sequence key={i} name={`Sound ${n}`} from={at(plan.at(b, t))} durationInFrames={Math.ceil(fps * 1.2)} layout="none"><Audio src={staticFile(`sfx/${n}.wav`)} volume={v} /></Sequence>)}
      {[Math.min(2.75, plan.plan[0].dur * 0.42), plan.plan[0].dur - 0.3, last.start - 0.08, ...inserts.flatMap((i) => [i.a, i.b])].map((s, i) => <Sequence key={`c${i}`} name="Sound cloth" from={at(s)} durationInFrames={Math.ceil(fps * 1.2)} layout="none"><Audio src={staticFile(`sfx/cloth${i % 2 ? "" : "2"}.wav`)} volume={0.36} /></Sequence>)}
    </AbsoluteFill>
  );
};
/** Recorded key presses for text typed between two moments of a beat. */
export const typing = (beat: number, a: number, b: number, n: number): Cue[] => Array.from({ length: Math.min(n, Math.floor((b - a) / 0.085)) }).map((_, i, all): Cue => [beat, a + ((i + 0.5) / all.length) * (b - a), `key${1 + ((i * 5) % 7)}`, 0.34 + 0.08 * Math.sin(i * 3.1)]);

/** Phone frame for "what parents see", centred; h = height on the 1920 frame. */
export const PhoneShell: React.FC<{ y?: number; h?: number; children: React.ReactNode }> = ({ y = 640, h = 1300, children }) => (
  <div style={{ position: "absolute", left: 540 - (h / 844) * 195, top: y }}><div style={{ position: "relative", width: 390, height: 844, zoom: h / 844, fontFamily: body }}>
    <div style={{ position: "absolute", inset: -11, borderRadius: 60, background: "#16181B", boxShadow: "0 40px 70px -30px rgba(80,55,15,.55), inset 0 0 0 1.5px #3A3F45" }} />
    <div style={{ position: "absolute", inset: 0, borderRadius: 49, overflow: "hidden", background: "#fff", isolation: "isolate" }}>{children}<div style={{ position: "absolute", left: 143, top: 11, width: 104, height: 29, borderRadius: 20, background: "#0B0B0C", zIndex: 50 }} /></div>
  </div></div>
);
/** Heading above an insert. */
export const Side: React.FC<{ f: number; a: number; title: string; lines: string[] }> = ({ f, a, title, lines }) => (
  <div style={{ position: "absolute", left: 90, right: 90, top: 222 }}>
    <div style={{ overflow: "hidden" }}><div style={{ fontFamily: head, fontWeight: 700, fontSize: 86, lineHeight: "108px", letterSpacing: "-.03em", color: C.ink, whiteSpace: "nowrap", translate: `0px ${(1 - p(f, a + 0.35, a + 1.05, out)) * 120}px` }}>{title}</div></div>
    <div style={{ marginTop: 22, display: "grid", gap: 14 }}>{lines.map((l, i) => { const k = p(f, a + 0.8 + i * 0.35, a + 1.35 + i * 0.35, out); return <div key={l} style={{ display: "flex", gap: 22, alignItems: "center", fontFamily: body, fontWeight: 500, fontSize: 44, lineHeight: "58px", whiteSpace: "nowrap", color: C.text, opacity: k, translate: `${(1 - k) * -40}px 0px` }}><span style={{ width: 17, height: 17, borderRadius: 5, background: C.orange, flexShrink: 0 }} />{l}</div>; })}</div>
  </div>
);
