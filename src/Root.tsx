import React from "react";
import { Composition } from "remotion";
import { Film } from "./Film";
import { DURATION, FPS } from "./timeline";
export const Root: React.FC = () => <>
  <Composition id="Vertical" component={Film} durationInFrames={DURATION * FPS} fps={FPS} width={1080} height={1920} />
  <Composition id="Wide" component={Film} durationInFrames={DURATION * FPS} fps={FPS} width={1920} height={1080} />
</>;
