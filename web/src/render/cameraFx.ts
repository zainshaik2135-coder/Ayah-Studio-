// The camera (rules/camera.ts): one look at a part of the picture, turned and larger. Past its edges the picture goes on
// mirrored, so that a shake or a turn never shows black. _Cam = middle (from the top left), zoom, 1 = in a window;
// _Tilt = cos and sin; _Win = half width, half height, corner, soft edge, in heights of the canvas; _Around = what lies
// around the window: a colour, or (a = 1) the same view blurred and darker. The view fills the window, not the canvas.
export const CAMERAS_FX: Record<string, string> = {
  fxCamera: `uniform vec4 _Cam, _Tilt, _Win, _Around;
vec4 seen(vec2 q) { vec2 a = vec2(_Aspect, 1.0), p = q / max(_Cam.z, 0.01);
  p = vec2(_Tilt.x * p.x + _Tilt.y * p.y, _Tilt.x * p.y - _Tilt.y * p.x) / a + vec2(_Cam.x, 1.0 - _Cam.y);
  return texture(_MainTex, 1.0 - abs(1.0 - mod(p, 2.0))); }
void main() {
  vec2 a = vec2(_Aspect, 1.0), q = (uv - 0.5) * a;
  if (_Cam.w < 0.5) { o = seen(q); return; }
  vec2 d = abs(q) - _Win.xy + _Win.z;
  float far = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - _Win.z, m = 1.0 - smoothstep(-_Win.w, 0.0, far);
  vec4 c = m > 0.0 ? seen(q / min(1.0, max(_Win.x / (_Aspect * 0.5), _Win.y / 0.5))) : vec4(0.0), b = vec4(_Around.rgb, 1.0);
  if (_Around.a > 0.5 && m < 1.0) { b = vec4(0.0); float n = 0.0;
    for (int i = 0; i < 40; i++) { float f = float(i) + 0.5, r = sqrt(f / 40.0), k = exp(-r * r * 1.6); b += seen(q + vec2(cos(f * 2.39996), sin(f * 2.39996)) * r * 0.11) * k; n += k; }
    b = vec4(b.rgb / n * 0.55, 1.0); }
  o = mix(b, c, m);
}`,
};
