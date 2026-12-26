import { Audio } from "@remotion/media";
import React from "react";
import { Sequence, staticFile, useVideoConfig } from "remotion";
import { TAP } from "./Portal";
import { S } from "./timeline";
/** Small real sounds, only where nobody recites: [second, file, volume]. */
const UP = S.upload + 0.35;
const CUES: [number, string, number][] = [[S.rebuild + 1.15, "paper", 0.22], [13.15, "cloth", 0.25], [S.upload + 0.1, "cloth2", 0.28], ...Object.values(TAP).map((x, i): [number, string, number] => [UP + x, i % 2 ? "tap2" : "tap", 0.3]),
  [21.35, "cloth", 0.25], ...[0, 2, 4, 6].map((i): [number, string, number] => [S.words + 0.85 + i * 0.15, i % 4 ? "tap2" : "tap", 0.12]), [S.words + 2.85, "tap", 0.3]];
export const Sound: React.FC = () => { const { fps } = useVideoConfig(); return <>{CUES.map(([at, n, v], i) => <Sequence key={i} name={`Sound ${n}`} from={Math.round(at * fps)} durationInFrames={fps} layout="none"><Audio src={staticFile(`sfx/${n}.wav`)} volume={v} /></Sequence>)}</>; };
