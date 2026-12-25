import { Composition, registerRoot } from "remotion";
import { PHONE_DURATION, TeacherPhoneFilm } from "./phone/TeacherFilm";
registerRoot(() => <Composition id="T" component={TeacherPhoneFilm} width={1080} height={1920} fps={2} durationInFrames={Math.floor(PHONE_DURATION * 2)} />);
