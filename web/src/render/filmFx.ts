// Old film: the picture seen through the rounded window of a film gate. One step for all of it: fades to the faded black at
// cuts, light that flickers, blacks and whites that lost their strength, fine grain, and the window, whose edge shakes while
// everything in it stands still. Measured from the user's reference video (2026-12-25, 960 x 720): the window's edge is 20 px
// soft and shakes 1-2 px up and down, light changes by 1-2 %, grain 1 % and about 2 px coarse, new some 12 times a second.
// Now two effects: fxFilmLook (all but the window) and the frames of the Text section (fxFilmFrame, any shape and place);
// fxOldFilm = both in one, for the projects that have it.
const WAYS = `float one(float n) { return fract(sin(mod(n, 4096.0) * 12.9898 + 4.1414) * 43758.5453); }
/* goes smoothly from one chance value to the next, -1..1 */
float sway(float x) { float i = floor(x), f = x - i; return mix(one(i), one(i + 1.0), f * f * (3.0 - 2.0 * f)) * 2.0 - 1.0; }
`;
export const FILMS: Record<string, string> = {
  fxFilmFrame: `uniform float _form, _wide, _high, _x, _y, _tilt, _round, _soft, _strength, _shake; uniform vec4 _border;
${WAYS}void main() {
  vec4 was = texture(_MainTex, uv); float t = radians(_tilt), d;
  vec2 a = vec2(max(_Aspect, 1.0), max(1.0 / _Aspect, 1.0)), p = (uv - 0.5 - vec2(_x, -_y)) * a + vec2(sway(_T * 11.0 + 500.0) * 0.2, sway(_T * 14.0)) * 0.0042 * _shake;
  p = vec2(cos(t) * p.x - sin(t) * p.y, sin(t) * p.x + cos(t) * p.y);
  vec2 b = vec2(_wide, _high) * 0.5 * a, r = _form > 0.5 ? b : max(min(vec2(0.208, 0.14) * _round, b), 1e-3), q = abs(p) - b + r;
  if (q.x > 0.0 && q.y > 0.0) { float f = length(q / r); d = f * (f - 1.0) / max(length(q / (r * r)), 1e-4); } else d = max(q.x - r.x, q.y - r.y);
  o = vec4(mix(was.rgb, _border.rgb, (1.0 - smooth01(0.5 - d / max(0.056 * _soft, 1.5 / 1080.0))) * _strength), was.a);
}`,
  fxOldFilm: `uniform float _wide, _high, _round, _soft, _shake, _fade, _grain, _flicker, _cuts, _ending, _length, _SinceScene, _UntilScene, _UntilEnd; uniform vec4 _black, _white, _border;
${WAYS}/* chance for a spot; not the usual sin one: that one repeats itself and shows as a weave */
float spot(vec2 p) { vec3 a = fract(p.xyx * 0.1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
float grains(vec2 p, float now) { vec2 i = floor(p), f = p - i, s = vec2(one(now), one(now + 71.0)) * 61.0; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(spot(i + s), spot(i + s + vec2(1.0, 0.0)), f.x), mix(spot(i + s + vec2(0.0, 1.0)), spot(i + s + 1.0), f.x), f.y) * 2.0 - 1.0; }
void main() {
  vec4 was = texture(_MainTex, uv); vec3 c = was.rgb; float len = max(_length, 0.01), k = 1.0;
  if (_cuts > 0.5) k = smooth01(min(_SinceScene, _UntilScene) / len);
  if (_ending > 0.5) k = min(k, smooth01(_UntilEnd / (len * 1.5)));
  c *= k * (1.0 + sway(_T * 9.0) * 0.04 * _flicker);
  c = mix(c, mix(_black.rgb, _white.rgb, c), _fade);
  /* all in parts of the short side (the grain too: the same in every size); the window a little to the left, as in the reference */
  vec2 a = vec2(max(_Aspect, 1.0), max(1.0 / _Aspect, 1.0)), p = (uv - 0.5) * a + vec2(min((1.0 - _wide) * 0.5, 0.01) * a.x, 0.0) + vec2(sway(_T * 11.0 + 500.0) * 0.2, sway(_T * 14.0)) * 0.0042 * _shake;
  c += grains((uv * a) * 320.0, floor(_T * 12.0)) * 0.048 * _grain;
  if (_wide <= 0.0) { o = vec4(clamp(c, 0.0, 1.0), was.a); return; }
  vec2 b = vec2(_wide, _high) * 0.5 * a, r = max(min(vec2(0.208, 0.14) * _round, b), 1e-3), q = abs(p) - b + r; float d;
  if (q.x > 0.0 && q.y > 0.0) { float f = length(q / r); d = f * (f - 1.0) / max(length(q / (r * r)), 1e-4); } else d = max(q.x - r.x, q.y - r.y);
  o = vec4(clamp(mix(_border.rgb, c, smooth01(0.5 - d / max(0.056 * _soft, 1.5 / 1080.0))), 0.0, 1.0), was.a);
}`,
};
