import React from "react";
import { Audio } from "@remotion/media";
import { Sequence, getStaticFiles, staticFile, useVideoConfig } from "remotion";
import { ASK, OPEN, PARENT, PLAN, RANK_AT, RANKS_WIDE, SceneId, TAPS, pageFilm } from "./engine";

type Cue = [scene: SceneId, at: number, file: string, volume: number];
/** One recorded key press per typed character, skipping any that would overlap too tightly. */
const typing = (s: SceneId, a: number, b: number, n: number, vol: number): Cue[] => {
  const list: Cue[] = [];
  let last = -1;
  for (let i = 0; i < n; i++) {
    const at = a + ((i + 0.5) / n) * (b - a) + Math.sin(i * 12.9) * 0.012;
    if (at - last < 0.07) continue;
    last = at;
    list.push([s, at, `key${1 + ((i * 5) % 7)}`, vol * (0.8 + 0.2 * Math.abs(Math.sin(i * 3.1)))]);
  }
  return list;
};
const E = PARENT.email.length;
/** Section scenes are written in page time, like their pages. */
const CUES: Cue[] = [
  ["intro", 0.2, "cloth", 0.3], ["intro", 1.15, "paper", 0.22], ["intro", 2.4, "cloth2", 0.36], ["intro", 3.9, "cloth", 0.36],
  ["create", 2.42, "page2", 0.3], ...typing("create", 3.65, 4.4, E, 0.48), ...typing("create", 4.7, 5.4, 10, 0.48), ...typing("create", 5.7, 6.4, 10, 0.48),
  ["verify", 0.07, "page1", 0.3], ["verify", 0.5, "glass", 0.24], ...typing("verify", 1.45, 2.3, 6, 0.55), ["verify", 2.77, "page2", 0.3],
  ["signin", 0.02, "page1", 0.3], ...typing("signin", 0.7, 1.3, E, 0.48), ...typing("signin", 1.55, 2.1, 10, 0.48),
  ["signin", 2.4, "sweep", 0.6], ["signin", 2.7, "fan", 0.26], ["signin", 2.9, "glass", 0.2], ["signin", 3.42, "cloth2", 0.42], ["signin", 4.08, "book", 0.24], ["menu", 2.2, "cloth2", 0.36],
  ...PLAN.filter((s) => s.item !== undefined).flatMap((s, i): Cue[] => [...(i ? [[s.id, 0.22 - OPEN, "cloth2", 0.28] as Cue] : []), [s.id, 0.02, i % 2 ? "page1" : "page2", 0.32]]),
  ["messages", 0.37, "tap", 0.22], ["messages", 0.52, "tap2", 0.22], ...typing("messages", 1.1, 1.65, ASK.length, 0.36), ["messages", 1.8, "tap2", 0.36], ["messages", 2.32, "tap", 0.3], ["messages", 2.72, "tap", 0.3],
  ["diary", 1.5, "paper", 0.32], ["quran", 1.92, "pencil", 0.55], ["quran", 3.8, "slide2", 0.3], ["attendance", 1.72, "fan", 0.34], ["attendance", 2.5, "slide3", 0.32],
  ["leaderboard", 1.9, "slide4", 0.32], ["leaderboard", 2.75, "coins", 0.3], ["ranks", 0.05, "cloth", 0.42], ["invoices", 0.3, "paper", 0.26], ["courses", 1.1, "cloth2", 0.26], ["courses", 3.3, "page2", 0.3],
  ["outro", 0.08, "cloth", 0.45], ["outro", 2.5, "cloth2", 0.4],
];
export const ParentSound: React.FC = () => {
  const { fps } = useVideoConfig(), have = new Set(getStaticFiles().map((q) => q.name));
  const at = (s: number) => Math.max(0, Math.round(s * fps));
  return (<>
    {PLAN.filter((s) => have.has(`parent-vo/${s.voice}.wav`)).map((s) => <Sequence key={s.voice} name={`Voice ${s.voice}`} from={at(s.start + s.pre)} layout="none"><Audio src={staticFile(`parent-vo/${s.voice}.wav`)} /></Sequence>)}
    {TAPS.filter((q) => q.press).map((q, i) => <Sequence key={`t${i}`} name="Sound tap" from={at(q.f - 0.02)} durationInFrames={Math.ceil(fps)} layout="none"><Audio src={staticFile("sfx/click.wav")} volume={0.42} /></Sequence>)}
    {CUES.map(([s, t, n, v], i) => <Sequence key={i} name={`Sound ${n}`} from={at(pageFilm(s, t))} durationInFrames={Math.ceil(fps * 1.2)} layout="none"><Audio src={staticFile(`sfx/${n}.wav`)} volume={v} /></Sequence>)}
    {RANK_AT.map((q, i) => <Sequence key={`r${i}`} name="Sound rank" from={at(q - 0.16)} durationInFrames={Math.ceil(fps)} layout="none"><Audio src={staticFile(`sfx/${i === 6 ? "glass" : `slide${1 + (i % 4)}`}.wav`)} volume={i === 6 ? 0.26 : 0.36} /></Sequence>)}
    <Sequence name="Sound rank list" from={at(RANKS_WIDE)} durationInFrames={Math.ceil(fps * 1.2)} layout="none"><Audio src={staticFile("sfx/fan.wav")} volume={0.38} /></Sequence>
  </>);
};
