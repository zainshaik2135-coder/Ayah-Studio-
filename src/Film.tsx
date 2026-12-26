import React from "react";
import { AbsoluteFill, Img, random, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Clip } from "./Clip";
import { body } from "./fonts";
import { Portal } from "./Portal";
import { Sound } from "./Sound";
import { STYLES } from "./styles";
import { both, C, CONTACT, fit, go, move, pair, S, SAY, type Rect } from "./timeline";

const place = (r: Rect): React.CSSProperties => ({ position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h, borderRadius: r.r });
const Words: React.FC<{ t: number; tall: boolean; H: number }> = ({ t, tall, H }) => <>{SAY.filter(([a, b]) => t >= a && t < b + 0.4).map(([a, b, s]) => {
  const size = tall ? 96 : 82, lines = s.split("\n"), high = lines.length * size * 1.1;
  return <div key={s} style={{ position: "absolute", left: tall ? 84 : 130, top: tall ? 236 : (H - high) / 2, fontFamily: body, fontWeight: 600, fontSize: size, lineHeight: 1.1, letterSpacing: "-0.035em", color: C.text, opacity: 1 - go(t, b, 0.3) }}>
    {lines.map((l, i) => <div key={l} style={{ overflow: "hidden", paddingBottom: "0.14em", marginBottom: "-0.14em" }}><div style={{ translate: `0 ${go(t, a + i * 0.09, 0.7, 115, 0)}%` }}>{l}</div></div>)}
  </div>;
})}</>;
const Label: React.FC<{ at: Rect; o: number; children: string }> = ({ at, o, children }) => <div style={{ position: "absolute", left: at.x, top: at.y + at.h + 16, width: at.w, fontFamily: body, fontSize: 28, fontWeight: 500, color: C.soft, opacity: o }}>{children}</div>;
const Phone: React.FC<{ at: Rect; o: number; y?: number; children?: React.ReactNode }> = ({ at, o, y = 0, children }) => { const b = at.w * 0.028; return o <= 0 ? null : <div style={{ ...place(at), borderRadius: at.w * 0.15, background: "#2E2E35", opacity: o, translate: `0 ${y}px` }}><div style={{ position: "absolute", inset: b, borderRadius: at.w * 0.125, background: children ? C.back : "#000", overflow: "hidden" }}>{children}</div><div style={{ position: "absolute", left: "50%", top: b * 2.1, width: at.w * 0.052, height: at.w * 0.052, marginLeft: -at.w * 0.026, borderRadius: "50%", background: "#000", zIndex: 2 }} /></div>; };

/** The customer's sound and his captions, as on the editor's timeline. One caption is put right by hand. */
const CUTS = [0, 0.11, 0.24, 0.35, 0.52, 0.63, 0.79, 1], BARS = 96;
const Strip: React.FC<{ at: Rect; t: number }> = ({ at, t }) => {
  const show = go(t, S.words - 0.1, 0.5) * (1 - go(t, S.result - 0.45, 0.35)), wave = at.h * 0.46, lane = at.h * 0.4, fix = go(t, S.words + 2.35, 0.55, 0, 1, both), gap = 6;
  return <div style={{ ...place(at), opacity: show, translate: `0 ${(1 - show) * 40}px` }}>
    {CUTS.slice(0, -1).map((c, i) => { const wrong = i === 3 ? 0.06 * (1 - fix) : 0, x = c * at.w, w = (CUTS[i + 1] - c - wrong) * at.w - gap, p = go(t, S.words + 0.75 + i * 0.15, 0.5), hot = i === 3 && t > S.words + 2 && t < S.words + 3.2;
      return <div key={c} style={{ position: "absolute", left: x, top: (1 - p) * (lane * 0.8), width: w, height: lane, borderRadius: 12, background: hot ? C.accent : C.fill, opacity: p, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>{Array.from({ length: i % 3 === 1 ? 2 : i % 3 + 1 }).map((_, k) => <span key={k} style={{ height: 10, borderRadius: 5, width: Math.max(14, w * (0.2 + 0.09 * ((i + k) % 3))), background: C.text, opacity: 0.8 }} />)}{hot ? <span style={{ position: "absolute", right: 7, top: "25%", height: "50%", width: 6, borderRadius: 3, background: C.text }} /> : null}</div>; })}
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: wave }}>{Array.from({ length: BARS }).map((_, i) => { const q = i / BARS, near = Math.min(...CUTS.map((c) => Math.abs(c - q))), h = wave * Math.min(1, 0.12 + near * 11) * (0.45 + 0.55 * random(`w${i}`)); return <span key={i} style={{ position: "absolute", left: q * at.w, top: (wave - h) / 2, width: (at.w / BARS) * 0.55, height: h, borderRadius: 4, background: C.head, opacity: go(t, S.words + 0.05 + q * 0.9, 0.25) * 0.75 }} />; })}</div>
  </div>;
};

export const Film: React.FC = () => {
  const { width: W, height: H, fps } = useVideoConfig(), t = useCurrentFrame() / fps, tall = H > W;
  const area: Rect = tall ? { x: 84, y: 520, w: W - 168, h: 1080, r: 28 } : { x: 860, y: 90, w: 930, h: 900, r: 28 };
  const slow = go(t, 0, 7, 1, 1.06, (x) => x), ph = (tall ? 1130 : 880) * slow, pw = ph * 0.487, phone: Rect = { x: area.x + (area.w - pw) / 2, y: area.y + (area.h - ph) / 2 + (tall ? 20 : 0), w: pw, h: ph, r: 0 }, b = pw * 0.028;
  const screen: Rect = { x: phone.x + b, y: phone.y + b, w: phone.w - 2 * b, h: phone.h - 2 * b, r: 0 };
  // The portal's phone is larger and runs out of the picture below: its words must be readable on a phone.
  const bw = tall ? 730 : 590, big: Rect = { x: area.x + (area.w - bw) / 2, y: tall ? 500 : 80, w: bw, h: bw / 0.487, r: 0 };
  // 1: the example, its template, the result
  const s1 = STYLES[1], [left, right] = pair(area, s1.example.ratio), strip = tall ? 210 : 190, top: Rect = { ...area, h: area.h - strip - 40 }, onTop = fit(top, s1.template.ratio), whole = fit({ x: 0, y: 0, w: W, h: H, r: 0 }, s1.result.ratio, 0);
  const ex = move(t, fit(screen, s1.example.ratio, 0), [6.1, 1.1, fit(area, s1.example.ratio)], [S.rebuild, 1, left]), exO = 1 - go(t, 13, 0.5);
  const te = move(t, left, [S.rebuild + 1.1, 1.1, right], [13.1, 1.2, fit(area, s1.template.ratio)], [21.4, 0.9, onTop]), away = go(t, S.upload, 0.6) * (1 - go(t, 21.3, 0.6));
  const re = move(t, onTop, [S.result - 0.25, 1.2, whole]), black = go(t, S.result - 0.1, 0.8) * (1 - go(t, S.any - 0.15, 0.3));
  const phoneY = go(t, S.upload + 0.1, 0.8, H, 0) + go(t, 21.3, 0.6, 0, H, both);
  const two = (n: 2 | 3, at: number, end: number) => { if (t < at || t > end + 0.05) return null; const [a, c] = pair(area, STYLES[n].example.ratio), o = go(t, at, 0.35) * (1 - go(t, end - 0.25, 0.25)), r = move(t, a, [at + 0.7, 0.8, c]), l = go(t, at + 1.1, 0.4) * o;
    return <React.Fragment key={n}><Clip n={n} kind="result" at={r} from={at} opacity={t < at + 0.7 ? 0 : o} /><Clip n={n} kind="example" at={a} from={at} opacity={o} /><Label at={a} o={o}>Example</Label><Label at={c} o={l}>Your video</Label></React.Fragment>; };
  return <AbsoluteFill style={{ background: C.back }}>
    <Phone at={phone} o={1 - go(t, 6.05, 0.6)} />
    {t >= S.rebuild + 1 && t < S.result + 0.4 ? <Clip n={1} kind="template" at={te} from={S.rebuild + 1} opacity={1 - away * 0.82} scale={1 - away * 0.08} /> : null}
    {t < 13.6 ? <Clip n={1} kind="example" at={ex} from={0} opacity={exO} volume={(s) => 1 - go(s, 8.2, 0.7)} /> : null}
    <Label at={left} o={go(t, S.rebuild + 0.9, 0.4) * exO}>Example</Label><Label at={right} o={go(t, S.rebuild + 2, 0.4) * exO}>Your template</Label>
    {t > S.upload && t < S.words ? <Phone at={big} o={1} y={phoneY}><Portal w={bw * 0.944} p={t - S.upload - 0.35} /></Phone> : null}
    {t > S.words - 0.2 && t < S.result ? <Strip at={{ ...area, y: area.y + area.h - strip, h: strip, r: 0 }} t={t} /> : null}
    <Words t={t} tall={tall} H={H} />
    <AbsoluteFill style={{ background: "#000", opacity: black }} />
    {t > S.result - 0.6 && t < S.any + 0.2 ? <Clip n={1} kind="result" at={re} from={S.result - 0.6} opacity={go(t, S.result - 0.6, 0.35) * (1 - go(t, S.any - 0.35, 0.35))} volume={(s) => go(s, S.result - 0.6, 0.15) * (1 - go(s, S.any - 0.4, 0.4))} /> : null}
    {two(2, S.any, S.any2)}{two(3, S.any2, S.end)}
    {t > S.end - 0.1 ? <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", fontFamily: body, color: C.text }}>
      <Img src={staticFile("mark.svg")} style={{ height: tall ? 250 : 210, opacity: go(t, S.end, 0.5), translate: `0 ${go(t, S.end, 0.8, 24, 0)}px` }} />
      <div style={{ marginTop: 44, fontWeight: 600, fontSize: tall ? 60 : 56, letterSpacing: "0.16em", marginRight: "-0.16em", opacity: go(t, S.end + 0.25, 0.5) }}>AYAH STUDIO</div>
      <div style={{ marginTop: 26, fontSize: tall ? 40 : 36, fontWeight: 500, color: C.soft, opacity: go(t, S.end + 0.55, 0.5) }}>{CONTACT}</div>
    </AbsoluteFill> : null}
    <Sound />
  </AbsoluteFill>;
};
