import React from "react";
import { AbsoluteFill, Easing, useCurrentFrame, useVideoConfig } from "remotion";
import { C, PEOPLE, TEACHER, body, head } from "./theme";
import { AWARD_PICK, INTRO_END, INTRO_TITLE, OUTRO_TITLE, POINTER, RANK_START, RANK_STEP, RANK_WIDE, S, camera, inOut, mix, out, p, toPicture } from "./timeline";
import { Sidebar } from "./ui/Shell";
import { Login } from "./ui/Login";
import { Attendance, Dashboard, Messages, Students } from "./ui/Pages1";
import { Points, Profile, Quran, RankCard, Reports } from "./ui/Pages2";
import { Lattice, LogoSlide, TitleSlide } from "./Logo";
import { Sound } from "./Sound";

const Pointer: React.FC<{ t: number; z: number }> = ({ t, z }) => {
  if (t < POINTER[0].t || t > S.outro) return null;
  let i = 0;
  while (i < POINTER.length - 2 && t >= POINTER[i + 1].t) i++;
  const a = POINTER[i], b = POINTER[i + 1], k = p(t, a.t, b.t, Easing.bezier(0.6, 0, 0.2, 1));
  const arc = Math.sin(k * Math.PI) * Math.min(26, Math.hypot(b.x - a.x, b.y - a.y) * 0.06);
  const c = POINTER.filter((q) => q.click && t >= q.t - 0.08 && t < q.t + 0.5).pop();
  const down = c ? p(t, c.t - 0.08, c.t) - p(t, c.t + 0.03, c.t + 0.2) : 0, ring = c ? p(t, c.t, c.t + 0.45) : 0;
  const u = 1.75 / z;
  return (
    <div style={{ position: "absolute", left: mix(a.x, b.x, k), top: mix(a.y, b.y, k) - arc, opacity: p(t, 4.1, 4.4) * (1 - p(t, 7.28, 7.42) + p(t, 8.6, 8.9)) }}>
      {ring > 0 && ring < 1 && <div style={{ position: "absolute", left: -26 * u, top: -26 * u, width: 52 * u, height: 52 * u, borderRadius: "50%", border: `${3 * u}px solid ${C.orange}`, boxSizing: "border-box", scale: String(0.25 + ring * 0.9), opacity: 1 - ring }} />}
      <svg width={30 * u} height={36 * u} viewBox="0 0 30 36" style={{ position: "absolute", left: -3 * u, top: -2 * u, scale: String(1 - down * 0.16), transformOrigin: "10% 6%", filter: `drop-shadow(0 ${2 * u}px ${2.5 * u}px rgba(0,0,0,.3))` }}>
        <path d="M3 2l0 25 6.4-5.6 4.4 10.2 5-2.2-4.4-10 8.6-.8z" fill="#111" stroke="#fff" strokeWidth="2.2" strokeLinejoin="round" />
      </svg>
    </div>
  );
};

const PAGES = [["dashboard", Dashboard], ["messages", Messages], ["students", Students], ["attendance", Attendance], ["quran", Quran], ["reports", Reports], ["points", Points], ["profile", Profile]] as const;

const Portal: React.FC<{ t: number }> = ({ t }) => {
  const i = PAGES.reduce((n, [k], j) => (t >= S[k] ? j : n), 0), Page = PAGES[i][1], at = S[PAGES[i][0]];
  const k = i ? p(t, at, at + 0.4) : 1;
  return (<>
    <div style={{ position: "absolute", inset: 0, background: C.page }} />
    <div style={{ position: "absolute", inset: 0, translate: `0px ${(1 - k) * 34}px`, opacity: i ? p(t, at, at + 0.16) : 1 }}><Page t={t} /></div>
    {/* Pop-ups dim the sidebar too, so it is drawn under them. */}
  </>);
};

/** Eight-point stars opening outwards from the middle of the frame, one after another. */
export const StarBurst: React.FC<{ t: number; x: number; y: number; u: number; fade: number }> = ({ t, x, y, u, fade }) => (
  <div style={{ position: "absolute", left: x, top: y, opacity: fade }}>
    {[0, 1, 2, 3, 4, 5].map((i) => {
      const k = p(t, 7.2 + i * 0.1, 8.5 + i * 0.1, Easing.bezier(0.2, 0.6, 0.3, 1)), r = (90 + k * (420 + i * 210)) * u;
      return (
        <svg key={i} width={r * 2} height={r * 2} viewBox="-100 -100 200 200" style={{ position: "absolute", left: -r, top: -r, overflow: "visible", rotate: `${(1 - p(t, 7.2, 8.6)) * -45}deg`, opacity: Math.min(1, k * 5) * (1 - k * 0.45) }}>
          <g fill="none" stroke={i === 1 ? C.orange : "rgba(255,255,255,.34)"} strokeWidth={(i === 1 ? 4 : 2.5) * u} vectorEffect="non-scaling-stroke">
            <rect x="-70" y="-70" width="140" height="140" vectorEffect="non-scaling-stroke" /><rect x="-70" y="-70" width="140" height="140" transform="rotate(45)" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>
      );
    })}
  </div>
);

const World: React.FC<{ t: number }> = ({ t }) => {
  const c = camera(t), login = t < 7.72, flat = !c.rx && !c.ry;
  const modal = Math.max(p(t, 20.0, 20.4) * (t < S.attendance ? 1 : 0), p(t, 41.42, 41.78) * (t < RANK_START + 0.2 ? 1 : 0));
  // Sign in: the button's green opens the frame, the greeting appears, then both settle into the dashboard banner.
  const g1 = p(t, 7.12, 7.6, Easing.bezier(0.5, 0, 0.6, 1)), g2 = p(t, 8.0, 8.75, inOut), size = 60 + g1 * 3400;
  const box = t < 7.6
    ? { left: 668 - size / 2, top: 577 - size / 2, width: size, height: size, borderRadius: size }
    : { left: mix(-900, 320, g2), top: mix(-700, 32, g2), width: mix(3200, 984, g2), height: mix(2200, 247, g2), borderRadius: mix(0, 24, g2) };
  const big = 132 / 30 / c.z, gs = mix(big, 1, g2);
  const gx = mix(c.x - 99 * big, 352, g2), gy = mix(c.y - 26 * big, 65, g2);
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: 2672, height: 1504, transformOrigin: "0 0", transform: `translate(960px, 500px) ${flat ? "" : `perspective(2600px) rotateX(${c.rx}deg) rotateY(${c.ry}deg) `}scale(${c.z / 2}) translate(${-c.x * 2}px, ${-c.y * 2}px)` }}>
      {/* Laid out at double size so text stays crisp when the camera pushes in. */}
      <div style={{ position: "relative", width: 1336, height: 752, zoom: 2, fontFamily: body }}>
      {login ? <>
        <div style={{ position: "absolute", left: -900, top: -700, width: 3200, height: 2200, background: "#FAF9F7", }} />
        <Login t={t} />
      </> : (
        <div style={{ position: "absolute", inset: 0, isolation: "isolate", borderRadius: 18, overflow: "hidden", boxShadow: "0 40px 90px -30px rgba(80,55,15,.38), 0 0 0 1px rgba(80,55,15,.08)" }}>
          <div style={{ position: "absolute", inset: 0, zIndex: modal > 0 ? 0 : 1, pointerEvents: "none" }}><Sidebar t={t} /></div>
          <div style={{ position: "absolute", inset: 0, clipPath: modal > 0 ? undefined : "inset(0 0 0 288px)" }}><Portal t={t} /></div>
          {modal > 0 && <div style={{ position: "absolute", left: 0, top: 0, width: 288, height: 752, overflow: "hidden" }}><Sidebar t={t} /><div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.76)", opacity: modal }} />
            {/* the diary pop-up reaches 4 px over the sidebar edge */}</div>}
        </div>
      )}
{t > 7.12 && t < 9 && (
        <div style={{ position: "absolute", overflow: "hidden", background: C.green, opacity: 1 - p(t, 8.75, 9, (x) => x), ...box }}>
          <StarBurst t={t} x={c.x - box.left} y={c.y - box.top} u={1 / c.z} fade={1 - g2} />
        </div>
      )}
      {t > 7.3 && t < 9 && (
        <div style={{ position: "absolute", left: gx, top: gy, width: 400, transformOrigin: "0 0", scale: String(gs), color: "#fff", whiteSpace: "nowrap", opacity: 1 - p(t, 8.75, 9, (x) => x) }}>
          <div style={{ overflow: "hidden", height: 16 }}><div style={{ fontSize: 11, fontWeight: 600, letterSpacing: 1.8, opacity: 0.8, translate: `0px ${(1 - p(t, 7.36, 7.8)) * 17}px` }}>ASSALAMU ALAIKUM</div></div>
          <div style={{ position: "absolute", left: 0, top: 20, height: 42, overflow: "hidden" }}><div style={{ fontFamily: head, fontWeight: 700, fontSize: 30, letterSpacing: "-.02em", translate: `0px ${(1 - p(t, 7.44, 7.92)) * 42}px` }}>{TEACHER.name}</div></div>
        </div>
      )}
      <Pointer t={t} z={c.z} />
      </div>
    </div>
  );
};

/** The seven ranks as a tracking shot: one card per beat, then a pull-back to the full set. */
const Ranks: React.FC<{ t: number }> = ({ t }) => {
  if (t < RANK_START - 0.45 || t > S.profile + 0.5) return null;
  const inn = p(t, RANK_START - 0.45, RANK_START + 0.05, inOut), off = p(t, S.profile, S.profile + 0.45, inOut);
  let pos = 0;
  for (let i = 1; i < 7; i++) pos += p(t, RANK_START + i * RANK_STEP - 0.16, RANK_START + i * RANK_STEP + 0.24, Easing.bezier(0.5, 0, 0.1, 1));
  const wide = p(t, RANK_WIDE - 0.05, RANK_WIDE + 0.75, inOut), focus = mix(pos, 3, wide);
  const people = [...PEOPLE].reverse(), gap = mix(500, 262, wide);
  return (
    <AbsoluteFill style={{ background: C.cream, clipPath: `inset(${(1 - inn) * 100}% 0 ${off * 100}% 0)`, fontFamily: body }}>
      <Lattice x={focus * 60} y={0} />
      <AbsoluteFill style={{ perspective: 2200 }}>
        {people.map((s, i) => {
          const d = i - focus, near = Math.max(0, 1 - Math.abs(d)), at = RANK_START + i * RANK_STEP;
          return (
            <div key={s.n} style={{ position: "absolute", left: 960 - 190, top: 470 - 252, transform: `translate3d(${d * gap}px, ${wide * (i % 2 ? 14 : -14) * 0}px, ${mix(-420 + near * 420, 0, wide)}px) rotateY(${mix(Math.max(-1, Math.min(1, d)) * -24, 0, wide)}deg) scale(${mix(1.12, 0.64, wide)})`, zIndex: Math.round(10 - Math.abs(d)) }}>
              <RankCard i={i} name={s.n} pts={s.n === "Maryam Ali" && t > AWARD_PICK ? 253 : s.pts} w={380} stars={p(t, at - 0.05, at + 0.7, out)} />
            </div>
          );
        })}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const LABELS: [number, number, string][] = [
  [9.0, 13.3, "Everything for today, on one screen"], [14.05, 15.45, "Chat with every parent"], [19.4, 25.2, "A daily diary for every student"],
  [26.1, 30.25, "Attendance in one click"], [32.55, 34.15, "Mark mistakes as they recite"], [36.8, 40.4, "Monthly reports, ready to print"],
  [42.9, 46.95, "Seven ranks to climb"], [47.9, 51.1, "Your teaching profile"],
];
const Label: React.FC<{ t: number }> = ({ t }) => (<>{LABELS.filter(([a, b]) => t > a && t < b + 0.35).map(([a, b, l]) => {
  const k = p(t, a, a + 0.5, inOut), q = p(t, b, b + 0.35, inOut);
  return (
    <div key={l} style={{ position: "absolute", left: 80, bottom: 64, clipPath: `inset(0 ${(1 - k) * 100}% 0 ${q * 100}% round 14px)`, background: C.green, color: "#fff", borderRadius: 14, padding: "19px 34px 21px 30px", display: "flex", alignItems: "center", gap: 22, fontFamily: head, fontWeight: 700, fontSize: 46, letterSpacing: "-.02em", whiteSpace: "nowrap" }}>
      <span style={{ width: 9, height: 44, borderRadius: 5, background: C.orange }} />
      {l.split(" ").map((w, i) => <span key={i} style={{ display: "inline-block", marginRight: -10, translate: `0px ${(1 - p(t, a + 0.12 + i * 0.045, a + 0.62 + i * 0.045)) * 60}px` }}>{w}</span>)}
    </div>
  );
})}</>);

const Outro: React.FC<{ t: number }> = ({ t }) => {
  if (t < S.outro) return null;
  const k = p(t, S.outro + 0.05, S.outro + 0.6, inOut);
  return (<>
    <AbsoluteFill style={{ clipPath: `inset(${(1 - k) * 100}% 0 0 0)` }}><LogoSlide t={t} at={S.outro + 0.35} /></AbsoluteFill>
    <TitleSlide t={t} at={OUTRO_TITLE} tagline="Everything your class needs, in one place" />
  </>);
};

export const Film: React.FC = () => {
  const { fps } = useVideoConfig(), t = toPicture(useCurrentFrame() / fps), c = camera(t);
  return (
    <AbsoluteFill style={{ background: C.cream, overflow: "hidden" }}>
      {t > 7.7 && <Lattice x={(c.x - 668) * 0.22} y={(c.y - 376) * 0.22} />}
      <World t={t} />
      {t < INTRO_TITLE + 0.6 && <LogoSlide t={t} at={0.15} />}
      <TitleSlide t={t} at={INTRO_TITLE} end={INTRO_END} />
      <Ranks t={t} />
      <Label t={t} />
      <Outro t={t} />
      <Sound />
    </AbsoluteFill>
  );
};
