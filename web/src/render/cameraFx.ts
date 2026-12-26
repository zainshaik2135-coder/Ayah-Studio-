// The camera (rules/moves.ts): one look at a part of the picture, turned and larger. Past its edges the picture goes on
// mirrored, so that a shake or a turn never shows black. _Cam = middle (from the top left) and zoom, _Tilt = cos and sin.
export const CAMERAS_FX: Record<string, string> = {
  fxCamera: `uniform vec4 _Cam, _Tilt;
void main() {
  vec2 a = vec2(_Aspect, 1.0), p = (uv - 0.5) * a / max(_Cam.z, 0.01);
  p = vec2(_Tilt.x * p.x + _Tilt.y * p.y, _Tilt.x * p.y - _Tilt.y * p.x) / a + vec2(_Cam.x, 1.0 - _Cam.y);
  o = texture(_MainTex, 1.0 - abs(1.0 - mod(p, 2.0)));
}`,
};
