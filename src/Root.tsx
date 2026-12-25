import React from "react";
import { Composition } from "remotion";
import { Film } from "./Film";
import { PARENT_DURATION } from "./parent/engine";
import { ParentFilm } from "./parent/ParentFilm";
import { DURATION } from "./timeline";
const FPS = 60;
export const RemotionRoot: React.FC = () => (<>
  <Composition id="AlNoorTeachersPortal" component={Film} width={1920} height={1080} fps={FPS} durationInFrames={Math.round(DURATION * FPS)} />
  <Composition id="AlNoorParentPortal" component={ParentFilm} width={1080} height={1920} fps={FPS} durationInFrames={Math.round(PARENT_DURATION * FPS)} />
</>);
