import React from "react";
import { Audio } from "@remotion/media";
import { Sequence, staticFile, useVideoConfig } from "remotion";
import { AWARD_PICK, INTRO_END, INTRO_TITLE, OUTRO_TITLE, EMAIL, EMAIL_T, PASS_LEN, PASS_T, POINTER, RANK_START, RANK_STEP, RANK_WIDE, REPLY, REPLY_T, S, VO, toFilm } from "./timeline";

type Cue = [at: number, file: string, volume: number];
/** One recorded key press per typed character, skipping any that would overlap too tightly. */
const typing = ([a, b]: readonly [number, number], n: number, vol: number): Cue[] => {
  const out: Cue[] = [];
  let last = -1;
  for (let i = 0; i < n; i++) {
    const at = a + ((i + 0.5) / n) * (b - a) + Math.sin(i * 12.9) * 0.012;
    if (at - last < 0.07) continue;
    last = at;
    out.push([at, `key${1 + ((i * 5) % 7)}`, vol * (0.8 + 0.2 * Math.abs(Math.sin(i * 3.1)))]);
  }
  return out;
};
const CUES: Cue[] = [
  [0.2, "cloth", 0.3], [1.15, "paper", 0.22], [INTRO_TITLE + 0.05, "cloth2", 0.36], [INTRO_END + 0.05, "cloth", 0.36],
  ...typing(EMAIL_T, EMAIL.length, 0.5), ...typing(PASS_T, PASS_LEN, 0.5), ...typing(REPLY_T, REPLY.length, 0.36),
  ...typing([22.8, 23.7], 14, 0.3), ...typing([50.02, 50.6], 9, 0.3),
  ...POINTER.filter((q) => q.click).map((q): Cue => [q.t - 0.02, "click", 0.55]),
  [7.12, "sweep", 0.6], [7.42, "fan", 0.26], [7.62, "glass", 0.2], [8.02, "cloth2", 0.42], [8.68, "book", 0.24],
  ...([S.messages, S.students, S.attendance, S.quran, S.reports, S.points, S.profile].map((s, i): Cue => [s + 0.03, i % 2 ? "page1" : "page2", 0.3])),
  [14.87, "tap", 0.28], [15.07, "tap2", 0.28], [15.32, "tap", 0.28], [17.05, "tap2", 0.36],
  [20.03, "paper", 0.32], [27.63, "tap", 0.36], [33.1, "pencil", 0.55], [34.45, "slide2", 0.34],
  [41.43, "paper", 0.3], [AWARD_PICK + 0.05, "coins", 0.3], [RANK_START - 0.42, "cloth", 0.4],
  ...Array.from({ length: 6 }).map((_, i): Cue => [RANK_START + (i + 1) * RANK_STEP - 0.12, `slide${1 + (i % 4)}`, 0.38]),
  [RANK_WIDE, "fan", 0.4], [S.profile + 0.02, "cloth2", 0.35], [S.outro + 0.08, "cloth", 0.45], [OUTRO_TITLE + 0.05, "cloth2", 0.4],
];
export const Sound: React.FC = () => {
  const { fps } = useVideoConfig();
  const f = (s: number) => Math.max(0, Math.round(s * fps));
  return (<>
    {VO.map(([n, at]) => <Sequence key={n} name={`Voice ${n}`} from={f(at)} layout="none"><Audio src={staticFile(`vo/${n}.wav`)} /></Sequence>)}
    {CUES.map(([at, n, v], i) => <Sequence key={i} name={`Sound ${n}`} from={f(toFilm(at))} durationInFrames={Math.ceil(fps * 1.2)} layout="none"><Audio src={staticFile(`sfx/${n}.wav`)} volume={v} /></Sequence>)}
  </>);
};
