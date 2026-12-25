import React from "react";
import { AbsoluteFill, Easing, useCurrentFrame, useVideoConfig } from "remotion";
import { StarBurst } from "../Film";
import { Lattice, Mark } from "../Logo";
import { C, body, head } from "../theme";
import { inOut, mix, out, p } from "../timeline";
import { Approval, Create, SignIn, Verify } from "./Account";
import { PARENT, PLAN, SceneId, TAPS, camera, film, local } from "./engine";
import { AttendancePage, Courses, Dash, Diary, HERO, Invoices, Leaderboard, Messages, QuranPage } from "./Pages";
import { MoreSheet } from "./Ui";
import { ParentSound } from "./ParentSound";

const SX = 540, SY = 1035;
type View = [id: string, scene: SceneId, from: number, El: React.FC<{ t: number }>, how: "rise" | "slide" | "cut"];
/** What the phone shows, in order; `from` is on the scene's own clock. */
const VIEWS: View[] = [
  ["create", "create", -1, Create, "cut"], ["verify", "verify", 0.05, Verify, "slide"], ["approval", "verify", 2.75, Approval, "slide"], ["signin", "signin", 0, SignIn, "slide"],
  ["home", "signin", 3, () => <Dash t={0} />, "cut"], ["menu", "menu", 0, Dash, "cut"], ["messages", "messages", 0, Messages, "rise"], ["diary", "diary", 0.08, Diary, "rise"],
  ["quran", "quran", 0.72, QuranPage, "rise"], ["attendance", "attendance", 0, AttendancePage, "slide"], ["leaderboard", "leaderboard", 0, Leaderboard, "slide"], ["invoices", "invoices", 0.08, Invoices, "rise"], ["courses", "courses", 0, Courses, "slide"],
];
const START = VIEWS.map(([, s, from]) => film(s, from));

const Screen: React.FC<{ f: number }> = ({ f }) => {
  let i = 0;
  START.forEach((s, j) => { if (f >= s) i = j; });
  const [id, scene, , El, how] = VIEWS[i], k = how === "cut" ? 1 : p(f, START[i], START[i] + 0.42, inOut), prev = k < 1 && i ? VIEWS[i - 1] : null;
  const mt = local("quran", f), sheet = f >= film("quran", 0) - 0.01 && mt < 1.2;
  return (<>
    {prev && React.createElement(prev[3], { t: local(prev[1], f) })}
    {prev && how === "slide" && <div style={{ position: "absolute", inset: 0, background: "#000", opacity: k * 0.25 }} />}
    <div key={id} style={{ position: "absolute", inset: 0, translate: how === "slide" ? `${(1 - k) * 390}px 0px` : `0px ${(1 - k) * 40}px`, opacity: how === "rise" ? Math.min(1, k * 2.2) : 1 }}><El t={local(scene, f)} /></div>
    {sheet && <MoreSheet t={mt} at={0.12} end={0.68} />}
  </>);
};

const Finger: React.FC<{ f: number; z: number }> = ({ f, z }) => {
  const n = TAPS.findIndex((q) => q.f > f), b = TAPS[n < 0 ? TAPS.length - 1 : n], a = n > 0 ? TAPS[n - 1] : n < 0 ? b : null;
  // The touch dot fades in shortly before each tap and out after it, like a real thumb.
  const near = Math.max(b ? p(f, b.f - 0.5, b.f - 0.25) * (f <= b.f ? 1 : 0) : 0, a ? 1 - p(f, a.f + 0.22, a.f + 0.42) : 0);
  if (near <= 0) return null;
  const gap = a && b ? b.f - a.f : 9, glide = a && gap > 0.3 && gap < 1.1;
  const from = a && (f - a.f < 0.42 && b.f - f > 0.45) ? a : b, close = glide ? p(f, a.f + 0.1, b.f - 0.08, Easing.bezier(0.5, 0, 0.2, 1)) : 1;
  const x = glide ? mix(a.x, b.x, close) : from.x, y = glide ? mix(a.y, b.y, close) : from.y;
  const hit = [a, b].find((q) => q && f >= q.f - 0.1 && f < q.f + 0.45), down = hit ? p(f, hit.f - 0.1, hit.f) - p(f, hit.f + 0.05, hit.f + 0.25) : 0, ring = hit ? p(f, hit.f, hit.f + 0.42) : 0, u = 2.2 / z;
  return (
    <div style={{ position: "absolute", left: x, top: y, opacity: near, zIndex: 60 }}>
      {ring > 0 && ring < 1 && <div style={{ position: "absolute", left: -34 * u, top: -34 * u, width: 68 * u, height: 68 * u, boxSizing: "border-box", borderRadius: "50%", border: `${2.6 * u}px solid ${C.orange}`, scale: String(0.4 + ring * 0.75), opacity: 1 - ring }} />}
      <div style={{ position: "absolute", left: -17 * u, top: -17 * u, width: 34 * u, height: 34 * u, borderRadius: "50%", background: "rgba(30,30,30,.32)", border: `${2 * u}px solid rgba(255,255,255,.9)`, boxSizing: "border-box", boxShadow: "0 3px 10px rgba(0,0,0,.28)", scale: String(1 - down * 0.22) }} />
    </div>
  );
};

const Phone: React.FC<{ f: number }> = ({ f }) => {
  const c = camera(f), t = local("signin", f), flat = Math.abs(c.ry) < 0.01 && Math.abs(c.rx) < 0.01;
  const g1 = p(t, 2.4, 2.85, Easing.bezier(0.5, 0, 0.6, 1)), g2 = p(t, 3.4, 4.15, inOut), size = 40 + g1 * 2600, fade = 1 - p(t, 4.15, 4.4, (x) => x);
  const box = t < 2.85 ? { left: 195 - size / 2, top: 633 - size / 2, width: size, height: size, borderRadius: size } : { left: mix(-900, HERO.x, g2), top: mix(-900, HERO.y, g2), width: mix(2200, HERO.w, g2), height: mix(2700, HERO.h, g2), borderRadius: mix(0, HERO.r, g2) };
  const big = 116 / 24 / c.z, cx = c.x + (540 - SX) / c.z, cy = c.y + (930 - SY) / c.z;
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: 1170, height: 2532, transformOrigin: "0 0", transform: `translate(${SX}px, ${SY}px) ${flat ? "" : `perspective(2800px) rotateX(${c.rx}deg) rotateY(${c.ry}deg) `}scale(${c.z / 3}) translate(${-c.x * 3}px, ${-c.y * 3}px)` }}>
      <div style={{ position: "relative", width: 390, height: 844, zoom: 3, fontFamily: body }}>
        <div style={{ position: "absolute", inset: -11, borderRadius: 60, background: "#16181B", boxShadow: "0 50px 90px -34px rgba(80,55,15,.55), inset 0 0 0 1.5px #3A3F45" }} />
        <div style={{ position: "absolute", left: -13.5, top: 190, width: 3, height: 58, borderRadius: 2, background: "#23262A" }} /><div style={{ position: "absolute", right: -13.5, top: 214, width: 3, height: 86, borderRadius: 2, background: "#23262A" }} />
        <div style={{ position: "absolute", inset: 0, borderRadius: 49, overflow: "hidden", background: "#fff", isolation: "isolate" }}><Screen f={f} /><div style={{ position: "absolute", left: 143, top: 11, width: 104, height: 29, borderRadius: 20, background: "#0B0B0C", zIndex: 50 }} /></div>
        {t > 2.4 && t < 4.4 && <div style={{ position: "absolute", overflow: "hidden", background: C.green, opacity: fade, zIndex: 55, ...box }}><StarBurst t={t + 4.75} x={cx - box.left} y={cy - box.top} u={1 / c.z} fade={1 - g2} /></div>}
        {t > 2.6 && t < 4.4 && (
          <div style={{ position: "absolute", left: mix(cx - 76 * big, HERO.x + 20, g2), top: mix(cy - 24 * big, HERO.y + 24, g2), width: 340, transformOrigin: "0 0", scale: String(mix(big, 1, g2)), color: "#fff", whiteSpace: "nowrap", opacity: fade, zIndex: 56 }}>
            <div style={{ height: 16, overflow: "hidden" }}><div style={{ fontSize: 11, fontWeight: 600, letterSpacing: 1.8, opacity: 0.8, translate: `0px ${(1 - p(t, 2.65, 3.1)) * 17}px` }}>ASSALAMU ALAIKUM</div></div>
            <div style={{ position: "absolute", left: 0, top: 19, height: 34, overflow: "hidden" }}><div style={{ fontFamily: head, fontWeight: 700, fontSize: 24, letterSpacing: "-.02em", translate: `0px ${(1 - p(t, 2.75, 3.2)) * 34}px` }}>{PARENT.name}</div></div>
          </div>
        )}
        <Finger f={f} z={c.z} />
      </div>
    </div>
  );
};

const Label: React.FC<{ f: number }> = ({ f }) => (<>{PLAN.filter((s) => s.label).map((s) => {
  const a = film(s.id, s.labelFrom ?? 0.15), b = s.labelTo ? film(s.id, s.labelTo) : a + 1.75;
  if (f < a || f > b + 0.32) return null;
  const k = p(f, a, a + 0.5, inOut), q = p(f, b, b + 0.32, inOut);
  return (
    <div key={s.id} style={{ position: "absolute", left: 0, right: 0, top: 84, display: "flex", justifyContent: "center" }}>
      <div style={{ clipPath: `inset(0 ${(1 - k) * 100}% 0 ${q * 100}% round 20px)`, background: C.green, borderRadius: 20, padding: "24px 40px 27px 34px", display: "flex", alignItems: "center", gap: 24, color: "#fff", fontFamily: head, fontWeight: 700, fontSize: 56, letterSpacing: "-.025em", whiteSpace: "nowrap" }}>
        <span style={{ width: 11, height: 54, borderRadius: 6, background: C.orange }} />
        <span style={{ display: "flex", gap: 14 }}>{s.label!.split(" ").map((w, i) => <span key={i} style={{ display: "inline-block", translate: `0px ${(1 - p(f, a + 0.1 + i * 0.045, a + 0.6 + i * 0.045)) * 72}px` }}>{w}</span>)}</span>
      </div>
    </div>
  );
})}</>);

const LogoCard: React.FC<{ t: number; at: number }> = ({ t, at }) => <AbsoluteFill style={{ background: C.cream, alignItems: "center", justifyContent: "center" }}><div style={{ scale: String(1 + 0.03 * p(t, at, at + 3, (x) => x)) }}><Mark t={t} at={at} w={620} /></div></AbsoluteFill>;
const TitleCard: React.FC<{ t: number; at: number; end?: number; lines?: string[] }> = ({ t, at, end, lines }) => {
  const k = p(t, at, at + 0.55, inOut), q = end ? p(t, end, end + 0.55, inOut) : 0;
  if (k <= 0 || q >= 1) return null;
  return (
    <AbsoluteFill style={{ background: C.green, clipPath: `inset(${(1 - k) * 100}% 0 ${q * 100}% 0)` }}>
      <div style={{ position: "absolute", left: -300, top: 0 }}><Lattice x={0} y={(t - at) * 14} color="rgba(255,255,255,0.07)" /></div><div style={{ position: "absolute", left: -300, top: 1260 }}><Lattice x={0} y={(t - at) * 14} color="rgba(255,255,255,0.07)" /></div>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", translate: `0px ${(1 - k) * 200 - q * 200}px` }}>
        {["Parent", "Portal"].map((w, i) => <div key={w} style={{ overflow: "hidden", height: 214, padding: "0 24px" }}><div style={{ fontFamily: head, fontWeight: 700, fontSize: 204, lineHeight: "214px", letterSpacing: "-.04em", color: "#fff", translate: `0px ${(1 - p(t, at + 0.22 + i * 0.1, at + 0.95 + i * 0.1, out)) * 220}px` }}>{w}</div></div>)}
        <div style={{ width: 180 * p(t, at + 0.45, at + 1.05, inOut), height: 10, borderRadius: 8, background: C.orange, marginTop: 44 }} />
        {lines && <div style={{ marginTop: 52 }}>{lines.map((l, i) => <div key={l} style={{ overflow: "hidden", textAlign: "center" }}><div style={{ fontFamily: body, fontWeight: 500, fontSize: 56, lineHeight: "78px", color: "#F2F5EC", translate: `0px ${(1 - p(t, at + 0.75 + i * 0.12, at + 1.45 + i * 0.12)) * 84}px` }}>{l}</div></div>)}</div>}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const INTRO_TITLE = 2.35, OUTRO_TITLE = 2.45;
export const ParentFilm: React.FC = () => {
  const { fps } = useVideoConfig(), f = useCurrentFrame() / fps, c = camera(f), i = local("intro", f), o = local("outro", f), up = p(o, 0.05, 0.6, inOut);
  return (
    <AbsoluteFill style={{ background: C.cream, overflow: "hidden" }}>
      <div style={{ position: "absolute", left: -420, top: 0 }}><Lattice x={(c.x - 195) * 0.3} y={(c.y - 422) * 0.3} /></div><div style={{ position: "absolute", left: -420, top: 1260 }}><Lattice x={(c.x - 195) * 0.3} y={(c.y - 422) * 0.3} /></div>
      <Phone f={f} />
      <Label f={f} />
      {i < INTRO_TITLE + 0.6 && <LogoCard t={i} at={0.15} />}
      <TitleCard t={i} at={INTRO_TITLE} end={3.85} />
      {o > 0 && <><AbsoluteFill style={{ clipPath: `inset(${(1 - up) * 100}% 0 0 0)` }}><LogoCard t={o} at={0.35} /></AbsoluteFill><TitleCard t={o} at={OUTRO_TITLE} lines={["Stay close to your", "child's Quran journey"]} /></>}
      <ParentSound />
    </AbsoluteFill>
  );
};
