import { Composition, registerRoot } from "remotion";
import { DIARY_LEN, DiarySop } from "./sop/Diary";
import { POINTS_LEN, PointsSop } from "./sop/Points";
import { PROFILE_LEN, ProfileSop } from "./sop/Profile";
registerRoot(() => (<>
  <Composition id="P" component={PointsSop} width={1080} height={1920} fps={4} durationInFrames={Math.floor(POINTS_LEN * 4)} />
  <Composition id="D" component={DiarySop} width={1080} height={1920} fps={4} durationInFrames={Math.floor(DIARY_LEN * 4)} />
  <Composition id="R" component={ProfileSop} width={1080} height={1920} fps={4} durationInFrames={Math.floor(PROFILE_LEN * 4)} />
</>));
