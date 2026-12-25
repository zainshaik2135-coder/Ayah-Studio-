import React from "react";
import { Audio } from "@remotion/media";
import { AbsoluteFill, Easing, Sequence, getStaticFiles, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Lattice, Mark } from "../Logo";
import { C, body, head } from "../theme";
import { inOut, mix, out, p } from "../timeline";
import { Box, Sidebar } from "../ui/Shell";
import { Cue, Plan, between } from "./engine";

/** Orange outline that points at what the voice is explaining. */
export const Ring: React.FC<{ f: number; a: number; b: number; x: number; y: number; w: number; h: number; r?: number }> = ({ f, a, b, x, y, w, h, r = 14 }) => {
  const k = between(f, a, b, 0.32), g = 7 + (1 - p(f, a, a + 0.45)) * 16;
  return k <= 0 ? null : <div style={{ position: "absolute", left: x - g, top: y - g, width: w + g * 2, height: h + g * 2, borderRadius: r + g, boxSizing: "border-box", border: `3.5px solid ${C.orange}`, boxShadow: "0 0 0 5px rgba(255,149,0,.2)", opacity: k, zIndex: 40 }} />;
};

const Pointer: React.FC<{ plan: Plan; f: number; z: number; hide: number }> = ({ plan, f, z, hide }) => {
  const q = plan.taps;
  if (!q.length || f < q[0].f - 1) return null;
  const n = q.findIndex((x) => x.f > f), b = q[n < 0 ? q.length - 1 : n], a = n > 0 ? q[n - 1] : n < 0 ? b : { f: b.f - 1, x: b.x + 160, y: b.y + 150, press: false };
  const k = a === b ? 1 : p(f, Math.max(a.f + 0.12, b.f - 0.95), b.f - 0.04, Easing.bezier(0.6, 0, 0.2, 1)), arc = Math.sin(k * Math.PI) * Math.min(26, Math.hypot(b.x - a.x, b.y - a.y) * 0.06);
  const c = q.filter((x) => x.press && f >= x.f - 0.08 && f < x.f + 0.5).pop(), down = c ? p(f, c.f - 0.08, c.f) - p(f, c.f + 0.03, c.f + 0.2) : 0, ring = c ? p(f, c.f, c.f + 0.45) : 0, u = 1.75 / z;
  return (
    <div style={{ position: "absolute", left: mix(a.x, b.x, k), top: mix(a.y, b.y, k) - arc, opacity: p(f, q[0].f - 1, q[0].f - 0.7) * (1 - hide), zIndex: 50 }}>
      {ring > 0 && ring < 1 && <div style={{ position: "absolute", left: -26 * u, top: -26 * u, width: 52 * u, height: 52 * u, borderRadius: "50%", border: `${3 * u}px solid ${C.orange}`, boxSizing: "border-box", scale: String(0.25 + ring * 0.9), opacity: 1 - ring }} />}
      <svg width={30 * u} height={36 * u} viewBox="0 0 30 36" style={{ position: "absolute", left: -3 * u, top: -2 * u, scale: String(1 - down * 0.16), transformOrigin: "10% 6%", filter: `drop-shadow(0 ${2 * u}px ${2.5 * u}px rgba(0,0,0,.3))` }}><path d="M3 2l0 25 6.4-5.6 4.4 10.2 5-2.2-4.4-10 8.6-.8z" fill="#111" stroke="#fff" strokeWidth="2.2" strokeLinejoin="round" /></svg>
    </div>
  );
};

const Label: React.FC<{ plan: Plan; f: number }> = ({ plan, f }) => {
  let step = 0;
  return (<>{plan.plan.map((b) => {
    if (!b.label) return null;
    const n = ++step, a = b.start + 0.2, e = b.start + b.dur - 0.4;
    if (f < a || f > e + 0.35) return null;
    const k = p(f, a, a + 0.5, inOut), q = p(f, e, e + 0.35, inOut);
    return (
      <div key={b.n} style={{ position: "absolute", left: 80, bottom: 58, clipPath: `inset(0 ${(1 - k) * 100}% 0 ${q * 100}% round 14px)`, background: C.green, color: "#fff", borderRadius: 14, padding: "15px 36px 16px 16px", display: "flex", alignItems: "center", gap: 24, fontFamily: head, fontWeight: 700, fontSize: 44, letterSpacing: "-.02em", whiteSpace: "nowrap" }}>
        <span style={{ width: 62, height: 62, borderRadius: 11, background: C.orange, display: "grid", placeItems: "center", fontSize: 36 }}>{n}</span>
        <span style={{ display: "flex", gap: 11 }}>{b.label.split(" ").map((w, i) => <span key={i} style={{ display: "inline-block", translate: `0px ${(1 - p(f, a + 0.12 + i * 0.045, a + 0.62 + i * 0.045)) * 60}px` }}>{w}</span>)}</span>
      </div>
    );
  })}</>);
};

/** Logo, then the title on the same cream: no green slides in the training videos. */
const Intro: React.FC<{ f: number; end: number; title: string }> = ({ f, end, title }) => {
  const cut = Math.min(2.75, end * 0.42), k = p(f, cut, cut + 0.5, inOut), q = p(f, end - 0.35, end + 0.25, inOut);
  if (q >= 1) return null;
  return (
    <AbsoluteFill style={{ background: C.cream, clipPath: `inset(0 0 ${q * 100}% 0)`, overflow: "hidden" }}>
      <div style={{ opacity: k }}><Lattice x={0} y={f * 10} /></div>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", translate: `0px ${-k * 150}px`, opacity: 1 - p(f, cut, cut + 0.35) }}><Mark t={f} at={0.15} w={560} /></AbsoluteFill>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", translate: `0px ${-q * 160}px` }}>
        <div style={{ overflow: "hidden" }}><div style={{ fontFamily: body, fontWeight: 600, fontSize: 46, lineHeight: "64px", color: C.green, translate: `0px ${(1 - p(f, cut + 0.25, cut + 0.9)) * 70}px` }}>Teacher training</div></div>
        <div style={{ overflow: "hidden", padding: "0 30px" }}><div style={{ fontFamily: head, fontWeight: 700, fontSize: 168, lineHeight: "214px", letterSpacing: "-.035em", color: C.ink, translate: `0px ${(1 - p(f, cut + 0.35, cut + 1.1)) * 220}px` }}>{title}</div></div>
        <div style={{ width: 160 * p(f, cut + 0.7, cut + 1.3, inOut), height: 9, borderRadius: 8, background: C.orange, marginTop: 10 }} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
/** Ends on the logo alone. */
const Outro: React.FC<{ f: number; from: number }> = ({ f, from }) => {
  const k = p(f, from, from + 0.55, inOut);
  return k <= 0 ? null : <AbsoluteFill style={{ background: C.cream, clipPath: `inset(${(1 - k) * 100}% 0 0 0)`, alignItems: "center", justifyContent: "center" }}><div style={{ scale: String(1 + 0.03 * p(f, from, from + 5, (x) => x)) }}><Mark t={f} at={from + 0.3} w={600} /></div></AbsoluteFill>;
};

type Props = {
  plan: Plan; title: string; cues: Cue[];
  /** Menu highlight; page content; pop-up (dims the whole window); marks on top of it. */
  nav: (f: number) => number; page: React.FC<{ f: number }>; modal?: React.FC<{ f: number }>; dim?: (f: number) => number; marks?: React.FC<{ f: number }>;
  /** Full-screen inserts that cover the window, such as what parents see. */
  inserts?: { a: number; b: number; el: React.FC<{ f: number }> }[];
};
export const SopFilm: React.FC<Props> = ({ plan, title, cues, nav, page: Page, modal: Modal, dim, marks: Marks, inserts = [] }) => {
  const { fps } = useVideoConfig(), f = useCurrentFrame() / fps, c = plan.camera(f), last = plan.plan[plan.plan.length - 1], d = dim?.(f) ?? 0;
  const have = new Set(getStaticFiles().map((q) => q.name)), at = (s: number) => Math.max(0, Math.round(s * fps));
  const cover = Math.max(0, ...inserts.map((i) => between(f, i.a, i.b, 0.4)));
  return (
    <AbsoluteFill style={{ background: C.cream, overflow: "hidden" }}>
      <Lattice x={(c.x - 668) * 0.22} y={(c.y - 376) * 0.22} />
      <div style={{ position: "absolute", left: 0, top: 0, width: 2672, height: 1504, transformOrigin: "0 0", transform: `translate(960px, 500px) ${Math.abs(c.ry) < 0.01 ? "" : `perspective(2600px) rotateY(${c.ry}deg) `}scale(${c.z / 2}) translate(${-c.x * 2}px, ${-c.y * 2}px)` }}>
        <div style={{ position: "relative", width: 1336, height: 752, zoom: 2, fontFamily: body }}>
          <div style={{ position: "absolute", inset: 0, isolation: "isolate", borderRadius: 18, overflow: "hidden", background: C.page, boxShadow: "0 40px 90px -30px rgba(80,55,15,.38), 0 0 0 1px rgba(80,55,15,.08)" }}>
            <div style={{ position: "absolute", inset: 0, clipPath: "inset(0 0 0 288px)" }}><Page f={f} /></div><Sidebar t={0} pos={nav(f)} />
            {d > 0 && <Box x={0} y={0} w={1336} h={752} style={{ background: "rgba(0,0,0,.72)", opacity: d }} />}
            {Modal && <Modal f={f} />}
          </div>
          {Marks && <Marks f={f} />}
          <Pointer plan={plan} f={f} z={c.z} hide={cover} />
        </div>
      </div>
      {inserts.map(({ a, b, el: El }, i) => { const k = p(f, a, a + 0.55, inOut), q = p(f, b, b + 0.55, inOut); return k > 0 && q < 1 ? <AbsoluteFill key={i} style={{ background: C.cream, clipPath: `inset(${(1 - k) * 100}% 0 ${q * 100}% 0)`, overflow: "hidden" }}><Lattice x={0} y={(f - a) * 8} /><El f={f} /></AbsoluteFill> : null; })}
      <Label plan={plan} f={f} />
      <Intro f={f} end={plan.plan[0].dur} title={title} />
      <Outro f={f} from={last.start - 0.1} />
      {plan.plan.filter((b) => have.has(`sop/${plan.key}/${b.n}.wav`)).map((b) => <Sequence key={b.n} name={`Voice ${b.n}`} from={at(b.start + 0.3)} layout="none"><Audio src={staticFile(`sop/${plan.key}/${b.n}.wav`)} /></Sequence>)}
      {plan.taps.filter((q) => q.press).map((q, i) => <Sequence key={`t${i}`} name="Sound click" from={at(q.f - 0.02)} durationInFrames={Math.ceil(fps)} layout="none"><Audio src={staticFile("sfx/click.wav")} volume={0.5} /></Sequence>)}
      {([[1, 0.2, "cloth", 0.3], [1, 1.15, "paper", 0.2], ...cues] as Cue[]).map(([b, t, n, v], i) => <Sequence key={i} name={`Sound ${n}`} from={at(plan.at(b, t))} durationInFrames={Math.ceil(fps * 1.2)} layout="none"><Audio src={staticFile(`sfx/${n}.wav`)} volume={v} /></Sequence>)}
      {[Math.min(2.75, plan.plan[0].dur * 0.42), plan.plan[0].dur - 0.3, last.start - 0.08, ...inserts.flatMap((i) => [i.a, i.b])].map((s, i) => <Sequence key={`c${i}`} name="Sound cloth" from={at(s)} durationInFrames={Math.ceil(fps * 1.2)} layout="none"><Audio src={staticFile(`sfx/cloth${i % 2 ? "" : "2"}.wav`)} volume={0.36} /></Sequence>)}
    </AbsoluteFill>
  );
};
/** Recorded key presses for text typed between two moments of a beat. */
export const typing = (beat: number, a: number, b: number, n: number): Cue[] => Array.from({ length: Math.min(n, Math.floor((b - a) / 0.085)) }).map((_, i, all): Cue => [beat, a + ((i + 0.5) / all.length) * (b - a), `key${1 + ((i * 5) % 7)}`, 0.34 + 0.08 * Math.sin(i * 3.1)]);

/** Phone frame for "what parents see"; h = height on the 1080 frame. */
export const PhoneShell: React.FC<{ x: number; y: number; h: number; children: React.ReactNode }> = ({ x, y, h, children }) => (
  <div style={{ position: "absolute", left: x, top: y }}><div style={{ position: "relative", width: 390, height: 844, zoom: h / 844, fontFamily: body }}>
    <div style={{ position: "absolute", inset: -11, borderRadius: 60, background: "#16181B", boxShadow: "0 40px 70px -30px rgba(80,55,15,.55), inset 0 0 0 1.5px #3A3F45" }} />
    <div style={{ position: "absolute", inset: 0, borderRadius: 49, overflow: "hidden", background: "#fff", isolation: "isolate" }}>{children}<div style={{ position: "absolute", left: 143, top: 11, width: 104, height: 29, borderRadius: 20, background: "#0B0B0C", zIndex: 50 }} /></div>
  </div></div>
);
/** Heading beside an insert. */
export const Side: React.FC<{ f: number; a: number; title: string; lines: string[] }> = ({ f, a, title, lines }) => (
  <div style={{ position: "absolute", left: 150, top: 300, width: 900 }}>
    <div style={{ overflow: "hidden" }}><div style={{ fontFamily: head, fontWeight: 700, fontSize: 92, lineHeight: "112px", letterSpacing: "-.03em", color: C.ink, translate: `0px ${(1 - p(f, a + 0.35, a + 1.05, out)) * 120}px` }}>{title}</div></div>
    <div style={{ marginTop: 34, display: "grid", gap: 20 }}>{lines.map((l, i) => { const k = p(f, a + 0.8 + i * 0.35, a + 1.35 + i * 0.35, out); return <div key={l} style={{ display: "flex", gap: 22, alignItems: "center", fontFamily: body, fontWeight: 500, fontSize: 42, color: C.text, opacity: k, translate: `${(1 - k) * -40}px 0px` }}><span style={{ width: 16, height: 16, borderRadius: 5, background: C.orange, flexShrink: 0 }} />{l}</div>; })}</div>
  </div>
);
