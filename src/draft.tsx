import { Composition, registerRoot } from "remotion";
import { PARENT_DURATION } from "./parent/engine";
import { ParentFilm } from "./parent/ParentFilm";
registerRoot(() => <Composition id="Draft" component={ParentFilm} width={1080} height={1920} fps={2} durationInFrames={Math.floor(PARENT_DURATION * 2)} />);
