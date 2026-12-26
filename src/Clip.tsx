import { Video } from "@remotion/media";
import React from "react";
import { Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { body } from "./fonts";
import { fileOf, STYLES, type Kind } from "./styles";
import { FPS, type Rect } from "./timeline";

const LOOK = {
  1: { sky: "#1B2B2E", far: "#24393B", near: "#132022", light: "#D9E4DC", word: "#EEF3EE" },
  2: { sky: "#4A3626", far: "#6A4B31", near: "#2B1F17", light: "#E9B872", word: "#F6E7D0" },
  3: { sky: "#23263B", far: "#343957", near: "#171929", light: "#A9B4E8", word: "#E9ECFA" },
} as const;
const PIC: Record<1 | 2 | 3, React.FC<{ l: (typeof LOOK)[1 | 2 | 3]; t: number }>> = {
  1: ({ l, t }) => <><circle cx={690} cy={330} r={70} fill={l.light} opacity={0.85} /><path d={`M-100 ${760 - t} L250 520 L520 700 L760 480 L1100 720 V1100 H-100Z`} fill={l.far} /><path d="M-100 860 L180 700 L480 860 L820 660 L1100 820 V1100 H-100Z" fill={l.near} /></>,
  2: ({ l, t }) => <>{[-60, 240, 540, 840].map((x) => <path key={x} d={`M${x + t} 1000 V560 a110 110 0 0 1 220 0 V1000Z`} fill={l.near} />)}<circle cx={500} cy={250} r={90} fill={l.light} opacity={0.8} /></>,
  3: ({ l, t }) => <>{[60, 230, 400, 570, 740, 910].map((x, i) => <rect key={x} x={x - 40} y={420 - ((i * 137) % 190) + t} width={120} height={800} fill={i % 2 ? l.far : l.near} />)}<circle cx={250} cy={210} r={56} fill={l.light} opacity={0.8} /></>,
};
/** Drawn in place of a video that has not come yet: plain, and it says so. */
const StandIn: React.FC<{ n: 1 | 2 | 3; kind: Kind; w: number; h: number }> = ({ n, kind, w, h }) => {
  const t = useCurrentFrame() / FPS, l = LOOK[n], P = PIC[n], u = Math.min(w, h) / 100, turn = Math.floor(t / 2.2) % 3, bars = [[52, 30], [38, 46], [60, 24]][turn], empty = kind === "template";
  return <div style={{ position: "absolute", inset: 0, background: l.sky, overflow: "hidden", fontFamily: body }}>
    <svg viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" style={{ position: "absolute" }}><P l={l} t={(t * 6) % 40} /></svg>
    <div style={{ position: "absolute", left: 0, right: 0, top: "50%", translate: "0 -50%", display: "grid", justifyItems: "center", gap: 3 * u }}>
      <div style={{ display: "flex", gap: 3 * u }}>{(empty ? [40, 34] : bars).map((b, i) => <div key={i} style={{ width: b * u * 0.8, height: 8 * u, borderRadius: 2 * u, background: empty ? "transparent" : l.word, border: empty ? `${0.5 * u}px dashed ${l.word}` : "none", boxSizing: "border-box" }} />)}</div>
      <div style={{ width: 44 * u, height: 3 * u, borderRadius: u, background: empty ? "transparent" : l.word, border: empty ? `${0.4 * u}px dashed ${l.word}` : "none", boxSizing: "border-box", opacity: 0.7 }} />
    </div>
    <div style={{ position: "absolute", left: 5 * u, bottom: 5 * u, color: l.word, fontSize: 4.4 * u, fontWeight: 600, opacity: 0.85 }}>Stand-in: {n}-{kind}.mp4</div>
  </div>;
};
/** One of the user's videos in a frame. `from` = second of the film at which it begins to play. */
export const Clip: React.FC<{ n: 1 | 2 | 3; kind: Kind; at: Rect; from: number; opacity?: number; volume?: (second: number) => number; scale?: number }> = ({ n, kind, at, from, opacity = 1, volume, scale = 1 }) => {
  const { fps } = useVideoConfig(), file = fileOf(n, kind), start = Math.round(from * fps);
  return <Sequence name={`Video ${n} ${kind}`} from={start} layout="none">
    <div style={{ position: "absolute", left: at.x, top: at.y, width: at.w, height: at.h, borderRadius: at.r, overflow: "hidden", opacity, scale: String(scale), background: "#000" }}>
      {file ? <Video src={staticFile(file)} trimBefore={Math.round(STYLES[n][kind].start * fps)} loop muted={!volume} volume={volume ? (f) => volume(from + f / fps) : 0} objectFit="cover" style={{ width: "100%", height: "100%" }} /> : <StandIn n={n} kind={kind} w={at.w} h={at.h} />}
    </div>
  </Sequence>;
};
