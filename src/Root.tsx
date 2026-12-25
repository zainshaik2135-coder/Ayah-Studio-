import React from "react";
import { Composition } from "remotion";
import { Film } from "./Film";
import { PARENT_DURATION } from "./parent/engine";
import { ParentFilm } from "./parent/ParentFilm";
import { PHONE_DURATION, TeacherPhoneFilm } from "./phone/TeacherFilm";
import { DIARY_LEN, DiarySop } from "./sop/Diary";
import { POINTS_LEN, PointsSop } from "./sop/Points";
import { PROFILE_LEN, ProfileSop } from "./sop/Profile";
import { DURATION } from "./timeline";
const FPS = 60;
export const RemotionRoot: React.FC = () => (<>
  <Composition id="AlNoorTeachersPortal" component={Film} width={1920} height={1080} fps={FPS} durationInFrames={Math.round(DURATION * FPS)} />
  <Composition id="AlNoorTeachersPortalPhone" component={TeacherPhoneFilm} width={1080} height={1920} fps={FPS} durationInFrames={Math.round(PHONE_DURATION * FPS)} />
  <Composition id="AlNoorParentPortal" component={ParentFilm} width={1080} height={1920} fps={FPS} durationInFrames={Math.round(PARENT_DURATION * FPS)} />
  <Composition id="TrainingPoints" component={PointsSop} width={1080} height={1920} fps={FPS} durationInFrames={Math.round(POINTS_LEN * FPS)} />
  <Composition id="TrainingDiary" component={DiarySop} width={1080} height={1920} fps={FPS} durationInFrames={Math.round(DIARY_LEN * FPS)} />
  <Composition id="TrainingProfile" component={ProfileSop} width={1080} height={1920} fps={FPS} durationInFrames={Math.round(PROFILE_LEN * FPS)} />
</>);
