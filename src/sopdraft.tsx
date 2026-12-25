import { Composition, registerRoot } from "remotion";
import { DIARY_LEN, DiarySop } from "./sop/Diary";
import { POINTS_LEN, PointsSop } from "./sop/Points";
import { PROFILE_LEN, ProfileSop } from "./sop/Profile";
registerRoot(() => (<>
  <Composition id="P" component={PointsSop} width={1920} height={1080} fps={1} durationInFrames={Math.floor(POINTS_LEN)} />
  <Composition id="D" component={DiarySop} width={1920} height={1080} fps={1} durationInFrames={Math.floor(DIARY_LEN)} />
  <Composition id="R" component={ProfileSop} width={1920} height={1080} fps={1} durationInFrames={Math.floor(PROFILE_LEN)} />
</>));
