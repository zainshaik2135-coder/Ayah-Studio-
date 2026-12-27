// The camera (rules/camera.ts): one look at a part of the picture, turned and larger. Past its edges the picture goes on
// mirrored, so that a shake or a turn never shows black. _Cam = middle (from the top left), zoom, 1 = in a window;
// _Tilt = cos and sin; _Win = half width, half height, corner, soft edge, in heights of the canvas; _Around = what lies
// around the window: a colour, or (a = 1) the same view blurred and darker. The view fills the window, not the canvas.
export const CAMERAS_FX: Record<string, string> = {
  // Flat words on a round wall (rules/curve.ts flatOf: keep in step). _Wall = way, radius, distance of the eye, how much wider the
  // flat picture is; _Axis = the wall's middle and the eye's height (from the bottom left), in parts of the picture.
  wall: `uniform vec4 _Wall, _Axis;
vec3 flat_(vec2 q) { float way = _Wall.x, R = _Wall.y, D = _Wall.z, mid = D - way * R, a = q.x * q.x + D * D, b = D * mid, d = b * b - a * (mid * mid - R * R);
  if (d < 0.0) return vec3(9.0, 9.0, 0.0);
  float t = (b + way * sqrt(d)) / a, f = atan(t * q.x, way * (t * D - mid));
  return vec3(R * f, q.y * t, t <= 0.0 ? 0.0 : way > 0.0 ? mix(1.0, 0.72, smoothstep(0.25, 1.3, abs(f))) : smoothstep(0.0, 0.42, sqrt(d) / R / D)); }
vec4 at(vec2 q) { vec2 p = vec2((_Axis.x - 0.5 + q.x) / _Wall.w + 0.5, _Axis.y + q.y * _Aspect); return p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 ? vec4(0.0) : texture(_MainTex, p); }
void main() { vec2 q = vec2(uv.x - _Axis.x, (uv.y - _Axis.y) / _Aspect); vec3 m = flat_(q); if (m.z <= 0.0) { o = vec4(0.0); return; }
  float px = dFdx(uv.x) * 0.5; vec3 l = flat_(q - vec2(px, 0.0)), r = flat_(q + vec2(px, 0.0)); if (l.z <= 0.0) l = m; if (r.z <= 0.0) r = m;
  vec4 c = vec4(0.0); for (int i = 0; i < 5; i++) c += at(mix(l.xy, r.xy, (float(i) + 0.5) / 5.0)); // letters seen from the side stay calm
  c *= 0.2; o = _Wall.x > 0.0 ? vec4(c.rgb * m.z, c.a) : c * m.z; }`,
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
