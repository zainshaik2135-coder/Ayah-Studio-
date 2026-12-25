import React from "react";
import { AbsoluteFill, Easing, useCurrentFrame, useVideoConfig } from "remotion";
import { StarBurst } from "../Film";
import { Lattice, Mark } from "../Logo";
import { C, RANKS, body, head, quran } from "../theme";
import { inOut, mix, out, p } from "../timeline";
import { RankCard } from "../ui/Pages2";
import { Approval, Create, SignIn, Verify } from "./Account";
import { CHILD, OPEN, PARENT, PICK, PLAN, RANKS_WIDE, RANK_AT, SceneId, TAPS, camera, film, local } from "./engine";
import { AttendancePage, Courses, Dash, Diary, HERO, Invoices, Leaderboard, Messages, QuranPage } from "./Pages";
import { Drawer } from "./Ui";
import { ParentSound } from "./ParentSound";

const SX = 540, SY = 1035;
/** `from` and `shift` are in the scene's own clock; the page is drawn at (clock - shift). */
type View = { id: string; scene: SceneId; from: number; shift: number; El: React.FC<{ t: number }>; how: "rise" | "slide" | "cut" };
const v = (id: string, scene: SceneId, from: number, shift: number, El: View["El"], how: View["how"]): View => ({ id, scene, from, shift, El, how });
const section = (id: SceneId, El: View["El"]) => v(id, id, OPEN, OPEN, El, "rise");
/** What the phone shows, in order. */
const VIEWS: View[] = [
  v("start", "create", -1, 99, SignIn, "cut"), v("create", "create", 2.4, 2.8, Create, "slide"), v("verify", "verify", 0.05, 0, Verify, "slide"), v("approval", "verify", 2.75, 0, Approval, "slide"), v("signin", "signin", 0, 0, SignIn, "slide"),
  v("home", "signin", 3, 0, Dash, "cut"), section("messages", Messages), section("diary", Diary), section("quran", QuranPage), section("attendance", AttendancePage), section("leaderboard", Leaderboard), section("invoices", Invoices), section("courses", Courses),
];
const START = VIEWS.map((q) => film(q.scene, q.from));
const at = (q: View, f: number) => <q.El t={local(q.scene, f) - q.shift} />;

const Menu: React.FC<{ f: number }> = ({ f }) => {
  // Shown once in full on the dashboard, then opened again before every section.
  const m = local("menu", f), first = PLAN.find((s) => s.id === "messages")!;
  const s = PLAN.filter((q) => q.item !== undefined && f >= q.start).pop(), c = s ? local(s.id, f) : -1;
  if (m > 2.1 && f < first.start) return <Drawer k={p(m, 2.2, 2.65, inOut)} on={0} seen={(i) => p(m, 2.45 + i * 0.07, 2.8 + i * 0.07)} hot={(i) => p(m, 3.2 + i * 0.17, 3.32 + i * 0.17) - p(m, 3.42 + i * 0.17, 3.7 + i * 0.17)} />;
  if (!s || c > OPEN + 0.6) return null;
  const k = (s === first ? 1 : p(c, 0.2, 0.55, inOut)) - p(c, OPEN + 0.02, OPEN + 0.38, inOut), pick = p(c, 0.68, PICK);
  return <Drawer k={k} on={s === first ? 0 : s.item! - 1} hot={(i) => (i === s.item ? pick : 0)} />;
};

const Screen: React.FC<{ f: number }> = ({ f }) => {
  let i = 0;
  START.forEach((s, j) => { if (f >= s) i = j; });
  const now = VIEWS[i], k = now.how === "cut" ? 1 : p(f, START[i], START[i] + 0.42, inOut), prev = k < 1 && i ? VIEWS[i - 1] : null;
  return (<>
    {prev && at(prev, f)}
    {prev && now.how === "slide" && <div style={{ position: "absolute", inset: 0, background: "#000", opacity: k * 0.25 }} />}
    <div key={now.id} style={{ position: "absolute", inset: 0, translate: now.how === "slide" ? `${(1 - k) * 390}px 0px` : `0px ${(1 - k) * 40}px`, opacity: now.how === "rise" ? Math.min(1, k * 2.2) : 1 }}>{at(now, f)}</div>
    <Menu f={f} />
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

const MIN = ["0", "50", "100", "150", "200", "250", "300"];
/** The seven ranks, one card per spoken name with the points it needs, then all seven as a list. */
const Ranks: React.FC<{ f: number }> = ({ f }) => {
  const s = PLAN.find((q) => q.id === "ranks")!, end = s.start + s.dur;
  if (f < s.start - 0.05 || f > end + 0.5) return null;
  const inn = p(f, s.start, s.start + 0.55, inOut), off = p(f, end - 0.05, end + 0.45, inOut), list = p(f, RANKS_WIDE, RANKS_WIDE + 0.6, inOut);
  let pos = -2 * (1 - p(f, RANK_AT[0] - 0.45, RANK_AT[0] + 0.05, inOut));
  for (let i = 1; i < 7; i++) pos += p(f, RANK_AT[i] - 0.28, RANK_AT[i] + 0.14, Easing.bezier(0.5, 0, 0.1, 1));
  const now = Math.max(0, Math.min(6, Math.round(pos))), title = p(f, s.start + 0.45, s.start + 1.05), away = p(f, RANK_AT[0] - 0.5, RANK_AT[0] - 0.05, inOut);
  return (
    <AbsoluteFill style={{ background: C.cream, clipPath: `inset(${(1 - inn) * 100}% 0 ${off * 100}% 0)`, fontFamily: body, overflow: "hidden" }}>
      <div style={{ position: "absolute", left: -420, top: -pos * 40 }}><Lattice x={0} y={0} /></div><div style={{ position: "absolute", left: -420, top: 1260 - pos * 40 }}><Lattice x={0} y={0} /></div>
      <div style={{ position: "absolute", left: 0, right: 0, top: mix(770, 150, away), textAlign: "center", scale: String(mix(1, 0.62, away)), opacity: title }}>
        <div style={{ fontFamily: head, fontWeight: 700, fontSize: 132, letterSpacing: "-.035em", lineHeight: "140px", color: C.green }}>Seven ranks</div>
        <div style={{ fontFamily: body, fontWeight: 600, fontSize: 52, color: C.ink, marginTop: 24, opacity: (1 - away) * p(f, s.start + 1.4, s.start + 1.9) }}>Every 50 points moves<br />your child up</div>
      </div>
      <AbsoluteFill style={{ perspective: 2400, opacity: 1 - p(f, RANKS_WIDE, RANKS_WIDE + 0.3) }}>
        {RANKS.map((r, i) => {
          const d = i - pos;
          if (Math.abs(d) > 1.9) return null;
          const near = Math.max(0, 1 - Math.abs(d));
          return <div key={r.title} style={{ position: "absolute", left: 540 - 280, top: 400, transform: `translate3d(${d * 660}px, 0px, ${-380 + near * 380}px) rotateY(${Math.max(-1, Math.min(1, d)) * -26}deg)`, zIndex: Math.round(10 - Math.abs(d) * 3) }}><RankCard i={i} name={CHILD} pts={r.min} w={560} /></div>;
        })}
      </AbsoluteFill>
      <div style={{ position: "absolute", left: 0, right: 0, top: 1250, textAlign: "center", opacity: away * (1 - p(f, RANKS_WIDE, RANKS_WIDE + 0.3)) }}>
        {/* Re-keyed per rank so each number rises in on its own word. */}
        <div key={now} style={{ overflow: "hidden", height: 290 }}><div style={{ fontWeight: 800, fontSize: 250, lineHeight: "290px", letterSpacing: "-.05em", color: now === 6 ? "#B45309" : RANKS[now].accent, fontVariantNumeric: "tabular-nums", translate: `0px ${(1 - p(f, RANK_AT[now] - 0.1, RANK_AT[now] + 0.4)) * 290}px` }}>{MIN[now]}{now === 6 && "+"}</div></div>
        <div style={{ fontWeight: 600, fontSize: 60, color: C.ink }}>points</div>
        <div style={{ display: "flex", justifyContent: "center", gap: 18, marginTop: 58 }}>{RANKS.map((r, i) => <div key={r.title} style={{ width: 104, height: 18, borderRadius: 12, background: "#EADBC2", overflow: "hidden" }}><div style={{ height: 18, width: `${p(f, RANK_AT[i] - 0.1, RANK_AT[i] + 0.35) * 100}%`, borderRadius: 12, background: `linear-gradient(90deg, ${r.bar})` }} /></div>)}</div>
      </div>
      {list > 0 && RANKS.map((r, i) => {
        const k = p(f, RANKS_WIDE + 0.1 + i * 0.07, RANKS_WIDE + 0.65 + i * 0.07, out), dark = i === 6;
        return (
          <div key={r.title} style={{ position: "absolute", left: 80, top: 385 + i * 196, width: 920, height: 172, borderRadius: 38, padding: 6, boxSizing: "border-box", background: `linear-gradient(120deg, ${r.frame})`, opacity: Math.min(1, k * 1.6), translate: `${(1 - k) * 120}px 0px` }}>
            <div style={{ height: "100%", borderRadius: 32, background: `linear-gradient(120deg, ${r.card})`, display: "flex", alignItems: "center", padding: "0 44px" }}>
              <div style={{ flex: 1 }}><div style={{ fontFamily: head, fontWeight: 700, fontSize: 46, letterSpacing: "-.02em", color: dark ? "#FFFBEB" : C.ink }}>{r.title}</div><div dir="rtl" style={{ fontFamily: quran, fontSize: 33, lineHeight: "58px", textAlign: "left", color: r.accent }}>{r.ar}</div></div>
              <div style={{ fontWeight: 800, fontSize: 66, color: r.accent, fontVariantNumeric: "tabular-nums" }}>{MIN[i]}{dark && "+"}<span style={{ fontSize: 32, marginLeft: 10, fontWeight: 600, color: dark ? "#E5D8A9" : "#64748B" }}>points</span></div>
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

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
      <Ranks f={f} />
      {i < INTRO_TITLE + 0.6 && <LogoCard t={i} at={0.15} />}
      <TitleCard t={i} at={INTRO_TITLE} end={3.85} />
      {o > 0 && <><AbsoluteFill style={{ clipPath: `inset(${(1 - up) * 100}% 0 0 0)` }}><LogoCard t={o} at={0.35} /></AbsoluteFill><TitleCard t={o} at={OUTRO_TITLE} lines={["Stay close to your", "child's Quran journey"]} /></>}
      <ParentSound />
    </AbsoluteFill>
  );
};
