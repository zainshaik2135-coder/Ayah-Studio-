import React from "react";
import { Composition } from "remotion";
import { Film } from "./Film";
import { DURATION } from "./timeline";
const FPS = 60;
export const RemotionRoot: React.FC = () => <Composition id="AlNoorTeachersPortal" component={Film} width={1920} height={1080} fps={FPS} durationInFrames={Math.round(DURATION * FPS)} />;
