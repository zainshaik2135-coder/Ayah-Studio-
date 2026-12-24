// The other effects made to match Node Video's: colour, blur, distortion, style and shine. Our own shaders on the same
// ground as natureFx.ts (HEAD); same settings, checked side by side with Tools/effects/node-fx/compare_web.py. Long blurs
// take fewer samples than Node (at most 64) for the same picture.
export const VIEW = `
#define VIEW (_Aspect > 1.0 ? vec2(1.0, 1.0 / _Aspect) : vec2(_Aspect, 1.0))
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
/* past the edge the picture goes on mirrored; or there is nothing */
vec2 folded(vec2 p) { return mix(mix(p, 1.0 - fract(p), step(1.0, p)), -p, step(p, vec2(0.0))); }
vec4 bare(vec2 p) { vec2 i = step(vec2(0.0), p) * step(p, vec2(1.0)); vec4 c = src(p) * i.x * i.y; return c; }
/* on the video nothing is black, on see-through text it is nothing */
void lay(vec4 c) { done(_Linear < 0.5 ? vec4(c.rgb, 1.0) : c); }
/* where along a smear red, green and blue sit (0..1) */
vec3 rainbow(float f) { float x = f * 3.0 - 1.5; return clamp(vec3(-x, 1.0 - abs(x), x), 0.0, 1.0) * 3.0; }
`;
// Gustavson's simplex noise in two and three dimensions (published algorithm, polynomial hash).
export const SIMPLEX = `
vec3 m289(vec3 x) { return x - floor(x / 289.0) * 289.0; } vec4 m289(vec4 x) { return x - floor(x / 289.0) * 289.0; } vec3 perm(vec3 x) { return m289((x * 34.0 + 1.0) * x); } vec4 perm(vec4 x) { return m289((x * 34.0 + 1.0) * x); }
float flat2(vec2 v) { vec2 i = floor(v + (v.x + v.y) * 0.3660254), a = v - i + (i.x + i.y) * 0.21132487, s = a.x > a.y ? vec2(1, 0) : vec2(0, 1); vec4 b = a.xyxy + vec4(0.21132487, 0.21132487, -0.57735027, -0.57735027); b.xy -= s;
  vec3 p = perm(perm(m289(vec3(i.y)) + vec3(0, s.y, 1)) + i.x + vec3(0, s.x, 1)), m = max(0.5 - vec3(dot(a, a), dot(b.xy, b.xy), dot(b.zw, b.zw)), 0.0), x = 2.0 * fract(p / 41.0) - 1.0, h = abs(x) - 0.5, g = x - floor(x + 0.5);
  m *= m; m *= m; m *= 1.79284291 - 0.85373472 * (g * g + h * h); return 130.0 * dot(m, vec3(g.x * a.x + h.x * a.y, g.yz * b.xz + h.yz * b.yw)); }
float solid3(vec3 v) { vec3 i = floor(v + dot(v, vec3(1.0 / 3.0))), a = v - i + dot(i, vec3(1.0 / 6.0)), g = step(a.yzx, a), l = 1.0 - g, o = min(g, l.zxy), q = max(g, l.zxy), b = a - o + 1.0 / 6.0, c = a - q + 1.0 / 3.0, d = a - 0.5; i = m289(i);
  vec4 p = perm(perm(perm(i.z + vec4(0, o.z, q.z, 1)) + i.y + vec4(0, o.y, q.y, 1)) + i.x + vec4(0, o.x, q.x, 1)), j = p - 49.0 * floor(p / 49.0), X = floor(j / 7.0), Y = floor(j - 7.0 * X), x = X * 2.0 / 7.0 - 13.0 / 14.0, y = Y * 2.0 / 7.0 - 13.0 / 14.0, h = 1.0 - abs(x) - abs(y);
  vec4 s = -step(h, vec4(0.0)); x += (floor(x) * 2.0 + 1.0) * s; y += (floor(y) * 2.0 + 1.0) * s; vec3 A = normalize(vec3(x.x, y.x, h.x)), B = normalize(vec3(x.y, y.y, h.y)), C = normalize(vec3(x.z, y.z, h.z)), D = normalize(vec3(x.w, y.w, h.w));
  vec4 m = max(0.6 - vec4(dot(a, a), dot(b, b), dot(c, c), dot(d, d)), 0.0); m *= m; return 42.0 * dot(m * m, vec4(dot(A, a), dot(B, b), dot(C, c), dot(D, d))); }`;

export const LOOKS: Record<string, string> = {
  nvChromaticAberration: VIEW + `uniform float _separate, _direction, _scanline, _vignette, _black_white;
void main() { float a = radians(_direction); vec2 d = _separate * 0.05 * vec2(cos(a), sin(a)); vec4 r = src(folded(uv + d)), g = src(uv), b = src(folded(uv - d)); float al = max(max(r.a, g.a), b.a);
  vec3 c = mix(vec3(r.r, g.g, b.b), vec3(lum(r.rgb), lum(g.rgb), lum(b.rgb)), _black_white); if (_scanline > 0.5) c = (c - sin(uv.y * 800.0) * 0.04) * al; if (_vignette > 0.5) c *= 1.0 - 0.5 * length(uv - 0.5); lay(vec4(c, al)); }`,
  nvRGBBlur: VIEW + `uniform float _separate, _direction, _black_white, _radius, _red, _green, _blue;
vec4 soft(vec2 p, float on) { if (on < 0.5 || _radius < 0.005) return src(p); vec4 s = vec4(0.0); float w = 0.0; for (int i = -24; i <= 24; i++) { float f = float(i) / 24.0, k = (1.0 - abs(f)) * 2.0 - 1.0; k = k - 0.5 * abs(k) * k + 0.5; s += src(p + vec2(f * _radius * 200.0 / _Size.x, 0.0)) * k; w += k; } return s / w; }
void main() { float a = radians(_direction); vec2 d = _separate * 0.05 * vec2(cos(a), sin(a)); vec4 r = soft(folded(uv + d), _red), g = soft(uv, _green), b = soft(folded(uv - d), _blue);
  lay(vec4(mix(vec3(r.r, g.g, b.b), vec3(lum(r.rgb), lum(g.rgb), lum(b.rgb)), _black_white), max(max(r.a, g.a), b.a))); }`,
  nvDirectionalBlur: VIEW + SIMPLEX + `uniform float _radius, _direction, _dispersion, _samples, _enable_turbulence, _evolution, _strength, _scale_x, _scale_y;
void main() { float n = _enable_turbulence > 0.5 ? solid3(vec3(uv * vec2(_scale_x, _scale_y), _evolution)) : 1.0, a = radians(n * _strength * 90.0 + _direction), w = 0.0; vec2 d = vec2(-sin(a), cos(a)) * _radius; int N = int(min(_samples, 64.0)); vec4 s = vec4(0.0);
  for (int i = 0; i < 64; i++) { if (i >= N) break; float f = (float(i) + 0.5) / float(N) - 0.5, k = 1.0 - 2.0 * abs(f); vec4 c = src(uv + d * f); c.rgb = mix(c.rgb, c.rgb * rainbow(1.0 - k), _radius * _dispersion); s += c * k; w += k; } done(s / w); }`,
  nvSpinBlur: `uniform float _center_x, _center_y, _angle, _samples;
void main() { vec2 c = vec2(_center_x, _center_y), p = (uv - c) * vec2(1.0, 1.0 / _Aspect); int N = int(clamp(_samples, 2.0, 64.0)); vec4 s = vec4(0.0); for (int i = 0; i < 64; i++) { if (i >= N) break; vec2 q = turn(p, -radians(_angle) * ((float(i) + 0.5) / float(N) - 0.5)); s += src(vec2(q.x, q.y * _Aspect) + c); } done(s / float(N)); }`,
  nvRayBlur: VIEW + SIMPLEX + `uniform float _amount, _start_pos_x, _start_pos_y, _brightness, _samples, _dispersion, _enable_turbulence, _evolution, _scale_x, _scale_y, _strength;
void main() { vec2 d = vec2(_start_pos_x, _start_pos_y) - uv; if (_enable_turbulence > 0.5) { vec2 q = (uv - 0.5) * vec2(_scale_x, _scale_y) + 0.5; d += _strength * vec2(flat2(vec2(q.x, _evolution)), flat2(vec2(q.y, _evolution))); }
  int N = int(clamp(_samples, 2.0, 64.0)); float all = max(_samples, 2.0); vec4 s = src(uv) / all; for (int i = 0; i < 64; i++) { if (i >= N) break; float f = (float(i) + 0.5) / float(N); vec4 c = src(uv + d * f * _amount); c.rgb = mix(c.rgb, c.rgb * rainbow(f), _dispersion); s += c * _brightness / float(N) * (all - 1.0) / all; } done(s); }`,
  nvCrossBlur: `uniform float _samples, _radius_x, _radius_y;
void main() { int N = int(clamp(_samples, 2.0, 32.0)); vec4 s = vec4(0.0); float w = 0.0; for (int i = 0; i < 32; i++) { if (i >= N) break; float f = (float(i) + 0.5) / float(N) - 0.5, k = 1.0 - 2.0 * abs(f); vec4 a = src(uv + vec2(_radius_x * f, 0.0)), b = src(uv + vec2(0.0, _radius_y * f)); s += (a * a + b * b) * k; w += 2.0 * k; } done(sqrt(s / w)); }`,
  nvMirror: VIEW + `uniform float _reflection_center_x, _reflection_center_y, _reflection_angle, _invert;
void main() { float a = radians(_reflection_angle), g = mod(abs(_reflection_angle), 360.0), side = g > 90.0 && g < 270.0 ? -1.0 : 1.0; if (_invert > 0.5) side = -side; vec2 l = vec2(cos(a), -sin(a)), p = (uv - 0.5) * VIEW, q = p - (vec2(_reflection_center_x, _reflection_center_y) - 0.5) * VIEW; q -= l * dot(q, l);
  float over = side * (abs(q.y) < 1e-4 ? -q.x : -q.y); lay(bare((p - 2.0 * q * clamp(over * 1e5, 0.0, 1.0)) / VIEW + 0.5)); }`,
  nvTwirl: VIEW + `uniform float _angle, _radius, _center_x, _center_y;
void main() { vec2 c = vec2(_center_x, _center_y), p = uv - c; float a = atan(p.y, p.x) + radians(_angle) * smooth01(1.0 - length(p * VIEW) / max(_radius, 1e-4)); done(src(c + length(p) * vec2(cos(a), sin(a)))); }`,
  nvWaveWarp: VIEW + SIMPLEX + `uniform float _type, _width, _height, _direction, _phase, _speed, _keep_edge;
void main() { float a = radians(_direction), x, k; vec2 p = uv * VIEW, d = vec2(cos(a), sin(a)); x = (dot(d.yx, vec2(p.x - 0.5, p.y - 0.5 + _T * _speed)) + 0.5) / VIEW.y / max(_width * 0.05, 1e-4);
  if (_type < 0.5) k = sin(x + _phase); else if (_type < 1.5) k = 0.25 - fract(floor(x) * (_phase + 1.5)); else if (_type < 2.5) k = (0.5 - abs(fract(x) * (_phase + 2.0) - 1.0)) * (0.5 - fract(floor(x) * (_phase + 2.0))); else if (_type < 3.5) k = 0.5 - fract(x * (_phase + 1.5)); else if (_type < 4.5) k = rnd(vec2(x, _phase)) - 0.5; else k = flat2(vec2(x, _phase));
  vec2 to = (p + d * k * _height * 0.1) / VIEW; lay(_keep_edge > 0.5 ? src(folded(to)) : bare(to)); }`,
  nvSqueeze: VIEW + `uniform float _strength, _zoom, _border;
void main() { vec2 p = (uv - 0.5) * 2.0 * _zoom, k = clamp(vec2(1.0 - (1.0 - p.y * p.y) * _strength * 0.5, 1.0 + (1.0 - p.x * p.x) * _strength * 0.5), 1e-4, 2.0), to = p / k * 0.5 + 0.5; lay(_border < 0.5 ? bare(to) : src(_border > 1.5 ? folded(to) : to)); }`,
  nvPolarCoordinates: VIEW + `uniform float _conversion_type, _interpolation;
void main() { vec2 to, p = (uv - 0.5) * VIEW; if (_conversion_type < 0.5) { float a = atan(p.y, p.x) - TAU / 4.0; to = vec2((a < 0.0 ? a + TAU : a) / TAU, 1.0 - length(p) / (0.5 * VIEW.y)); } else { float a = (uv.x * TAU - TAU / 2.0) * VIEW.x, r = (1.0 - uv.y) * VIEW.y; to = r * vec2(cos(a), sin(a)) / VIEW + 0.5; } lay(bare(mix(uv, to, _interpolation))); }`,
  nvStretchSegment: VIEW + `uniform float _center_x, _center_y, _angle, _amount;
void main() { float a = radians(_angle); vec2 l = vec2(cos(a), -sin(a)), p = (uv - 0.5) * VIEW, q = p - (vec2(_center_x, _center_y) - 0.5) * VIEW; q -= l * dot(q, l); float d = length(q); lay(bare((p - (d <= _amount ? q : q / d * _amount)) / VIEW + 0.5)); }`,
  nvMosaic: `uniform float _pixelisation, _horizontal_size, _vertical_size;
void main() { vec2 p = (uv - 0.5) * vec2(1.0, 1.0 / _Aspect), n = 512.0 / vec2(_horizontal_size, _vertical_size); float N = 512.0 / max(_pixelisation, 1e-3); p = roundEven(roundEven(p * N) / N * n) / n; done(src(_pixelisation < 0.5 ? uv : p * vec2(1.0, _Aspect) + 0.5)); }`,
  nvHalftone: VIEW + `uniform float _type, _amount, _phase, _intensity, _angle, _black_white, _blend; uniform vec4 _color1_rgb, _color2_rgb;
float near(float f) { f = fract(f); return f < 0.5 ? -f : 1.0 - f; }
/* the nearest dot (or line) of a grid turned by a: how far it is and the picture there */
vec4 dots(float a, out float far) { float n = _amount * 100.0; vec2 q = turn((uv - 0.5) * VIEW, -a) + 0.5, m = q; far = 0.0; if (_type < 0.5 || (_type > 1.5 && _type < 2.5)) { vec2 d = vec2(near(q.x * n + (fract((q.y * n + 0.5) * 0.5) >= 0.5 ? _phase : 0.0)), near(q.y * n)); far = length(d); m = q + d / n; } else if (_type < 1.5) { float d = near(q.y * n + _phase); far = abs(d); m.y += d / n; } return src(turn(m - 0.5, a) / VIEW + 0.5); }
float ink(float a, int ch) { float far; vec4 s = dots(radians(a), far); vec3 v = 1.0 - s.rgb; float k = min(v.r, min(v.g, v.b)) * _black_white, c = ch == 3 ? k : k >= 1.0 ? 0.0 : abs((v[ch] - k) / (1.0 - k)); return smooth01((max(_intensity * 2.0 - far, 0.0) * c - 0.4) * 5.0) * s.a; }
void main() { vec4 s = src(uv), c; if (_type < 1.5) { float far; vec4 m = dots(radians(_angle), far); c = mix(vec4(_color1_rgb.rgb, 1.0), vec4(_color2_rgb.rgb, 1.0), smooth01((dot(m.rgb, vec3(0.2125, 0.7152, 0.0722)) - m.a + far + _intensity + 0.1) * 5.0)); }
  else { float k = ink(_angle + 45.0, 3); c = vec4(1.0 - vec3(ink(_angle + 15.0, 0), ink(_angle + 75.0, 1), ink(_angle, 2)) - k, 1.0); } done(mix(s, c * s.a, _blend)); }`,
  nvRandomShift: `uniform float _scale, _strength, _rgb_shift;
void main() { vec2 p = uv - 0.5; float n = max(_scale * 0.1, 1e-3); vec2 at = n * floor(p / n + 0.5); vec3 s = src(at).rgb; float w = pow(max(1.0 - (s.r + s.g + s.b) / 3.0, 1e-5), _scale), m = max(w * n, 1e-4); vec2 d = (at - m * floor(p / m + 0.5)) * _strength; vec4 r = src(uv + d * w); done(vec4(r.r, src(uv + d * (w + _rgb_shift)).g, src(uv + d * (w + 2.0 * _rgb_shift)).b, r.a)); }`,
  nvTileShift: VIEW + `uniform float _strength, _offset_x, _offset_y, _scale, _stretch_x, _stretch_y, _rotation, _rgb_shift;
float hash(vec2 p) { return fract(sin(fract(dot(p, vec2(719.31, 178.233)) / 3.14) * 3.14) * 33758.5453); }
void main() { float a = radians(_rotation); vec2 p = vec2((uv.x - 0.5) * _Aspect, 0.5 - uv.y) - vec2(_offset_x, _offset_y), q = vec2(dot(p, vec2(sin(a), cos(a))), dot(p, vec2(-cos(a), sin(a)))); q = floor(vec2(dot(p, vec2(-cos(a), sin(a))), dot(p, vec2(sin(a), cos(a)))) / (_scale * 0.1) / vec2(_stretch_y, _stretch_x));
  vec2 d = (vec2(hash(vec2(q.y, q.x + 3937.7248)), hash(vec2(q.y + 761.4567, q.x - 971.382))) - 0.5) * 2.0; vec4 r = src(folded(uv + d * _strength)); float al = src(uv).a; done(vec4(vec3(r.r, src(folded(uv + d * _strength * (1.0 - _rgb_shift))).g, src(folded(uv + d * _strength * (1.0 + _rgb_shift))).b) * al, al * r.a)); }`,
  nvPinchBulge: `uniform float _center_x, _center_y, _strength, _radius, _feather;
void main() { vec2 c = vec2(_center_x, _center_y), p = (uv - c) * vec2(_Aspect, 1.0); float r = length(p), f = r / max(_radius, 1e-4); if (f < 1.0) { float k = _strength * 0.75; vec2 q = _strength > 0.0 ? p * (1.0 + k * (smooth01(f * f) - 1.0)) : p * (1.0 + (1.0 - f) * (pow(max(f, 1e-5), 1.0 + k) / max(f, 1e-5) - 1.0));
  vec2 e = _feather > 0.0 ? clamp(min(uv, 1.0 - uv) / _feather, 0.0, 1.0) : vec2(1.0); e = e * e * (3.0 - 2.0 * e); p = mix(p, q, e.x * e.y); } done(src(p / vec2(_Aspect, 1.0) + c)); }`,
  nvVignette: VIEW + `uniform float _amount, _keep_aspect; void main() { vec2 p = (uv - 0.5) * 2.0 * (_keep_aspect > 0.5 ? vec2(1.0) : VIEW); vec4 s = src(uv); done(vec4(s.rgb * (1.0 - _amount * dot(p, p)), s.a)); }`,
  nvGrain: `uniform float _amount, _blend_mode; void main() { float x = (uv.x + 4.0) * (uv.y + 4.0) * (_T * 10.0 + 100.0), g = mod((mod(x, 13.0) + 1.0) * (mod(x, 123.0) + 1.0), 0.01) - 0.005; vec4 s = src(uv); done(vec4(_blend_mode > 0.5 ? s.rgb + g * _amount : s.rgb * (1.0 - g * _amount), s.a)); }`,
  nvFindEdges: `uniform float _invert, _blend_with_original, _threshold; float v(float x, float y) { return length(src(uv + vec2(x, y) / _Size.xy).rgb); }
void main() { float a = v(-1.0, 1.0), b = v(0.0, 1.0), c = v(1.0, 1.0), d = v(-1.0, 0.0), e = v(1.0, 0.0), f = v(-1.0, -1.0), g = v(0.0, -1.0), h = v(1.0, -1.0), x = c + 2.0 * e + h - a - 2.0 * d - f, y = a + 2.0 * b + c - f - 2.0 * g - h, m = length(vec2(x, y)) - _threshold; vec4 s = src(uv); done(vec4(mix(_invert > 0.5 ? vec3(1.0 - m) : s.rgb * m, s.rgb, _blend_with_original), s.a)); }`,
  nvFlicker: SIMPLEX + `uniform float _type, _amplitude, _frequency, _brightness, _seed, _enable_lum, _amplitude_lum, _enable_rgb, _amplitude_r, _amplitude_g, _amplitude_b, _phase_r, _phase_g, _phase_b;
float beat(float t, float k) { return _type < 0.5 ? solid3(vec3(t, t + mod(_seed * 146.232451 * k, 289.0), t + mod(_seed * 446.232451 * k, 289.0))) : sin(t * 5.0 + _seed * 246.232 * k); }
void main() { float t = _T * _frequency; vec4 s = src(uv); if (_enable_rgb > 0.5) s.rgb *= vec3(beat(t + _phase_r, 1.0) * _amplitude_r, beat(t + _phase_g, 2.0) * _amplitude_g, beat(t + _phase_b, 3.0) * _amplitude_b) * _amplitude + _brightness; if (_enable_lum > 0.5) s.rgb *= beat(t, 4.0) * _amplitude_lum * _amplitude + _brightness; done(s); }`,
  nvToon: `uniform float _threshold, _intensity, _outline, _brightness; float v(float x, float y) { return dot(src(uv + vec2(x, y) * _outline * 0.001953125), vec4(0.1125, 0.2212, 0.0413, 0.25)); }
void main() { vec4 s = src(uv); vec3 c = pow(floor(pow(abs(normalize(s).rgb * _brightness), vec3(0.65)) * 5.0) * 0.2, vec3(_intensity)); float a = v(-1.0, 1.0), b = v(0.0, 1.0), e = v(1.0, 1.0), d = v(-1.0, 0.0), f = v(1.0, 0.0), g = v(-1.0, -1.0), h = v(0.0, -1.0), k = v(1.0, -1.0), x = k + 2.0 * f + e - g - 2.0 * d - a, y = a + 2.0 * b + e - g - 2.0 * h - k;
  c = c * _threshold - (x * x + y * y > 0.04 ? 1.0 : 0.0); if ((c.r + c.b) * 12.8 < c.g) c = vec3(0.0); float m = dot(c, vec3(0.2125, 0.7152, 0.0722)); vec2 w = m > 0.95 ? vec2(1.0) : m > 0.75 ? vec2(0.9, 1.0) : m > 0.5 ? vec2(0.7, 0.9) : m > 0.25 ? vec2(0.5, 0.75) : vec2(0.25, 0.5); done(vec4(m * w, m, s.a)); }`,
  nvLightRays: VIEW + `uniform float _center_x, _center_y, _radius, _amount, _intensity, _blend_mode, _core_size, _spread, _evolution; uniform vec4 _tint_rgb;
vec2 way(vec2 p) { return -1.0 + 2.0 * fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float cloud(vec2 p) { vec2 i = floor(p + (p.x + p.y) * 0.366025404), a = p - i + (i.x + i.y) * 0.211324865, o = a.x >= a.y ? vec2(1, 0) : vec2(0, 1), b = a - o + 0.211324865, c = a - 0.577350269; vec3 h = max(0.5 - vec3(dot(a, a), dot(b, b), dot(c, c)), 0.0); h *= h; return dot(h * h, 70.0 * vec3(dot(a, way(i)), dot(b, way(i + o)), dot(c, way(i + 1.0)))); }
void main() { vec2 p = (uv - 0.5) * VIEW, m = p - (vec2(_center_x, _center_y) - 0.5) * VIEW; float a = radians(min(-_amount * 100.0, 160.0)), d = max(length(m), 1e-5), R = max(_radius * 0.05, 1e-5); vec2 to = (p + m * (R / d / a * atan(d * 2.0 * tan(a * 0.5) / R) - 1.0)) / VIEW + 0.5, q = to * (_evolution + 1.0); mat2 M = mat2(1.6, -1.2, 1.2, 1.6);
  float n = 0.5 * cloud(q) + 0.25 * cloud(M * q) + 0.0625 * cloud(M * M * q), v = 2.0 * _core_size / (d * 33.3333), s = 1.0 - _spread, g = ((n * 0.5 + 0.5) * pow(v, s) + v * s) * _intensity; vec4 S = src(uv), L = src(to) * g * vec4(_tint_rgb.rgb, 1.0); done(_blend_mode < 0.5 ? vec4(L.rgb + S.rgb, _Linear < 0.5 ? 1.0 : max(S.a, L.a)) : vec4(L.rgb * S.rgb, S.a)); }`,
  nvRays2: VIEW + `uniform float _center_x, _center_y, _length, _brightness, _amount, _base_on, _threshold, _colorize, _color_offset, _dispersion, _source_opacity, _ray_opacity, _samples; uniform vec4 _color1_rgb, _color2_rgb, _color3_rgb;
void main() { vec2 d = vec2(_center_x, _center_y) - uv; vec4 sum = vec4(0.0); int N = int(min(_samples, 64.0)); float shake = rnd(uv) ; for (int i = 0; i < 64; i++) { if (i >= N) break; float f = (float(i) + shake) / float(N); vec4 c = src(uv + d * f * _amount); float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)), key = lum(c.rgb);
    if (_base_on > 1.5) key = (hi - lo) / (hi + 1e-10); else if (_base_on > 0.5) { float w = hi - lo + 1e-10; key = abs(hi == c.r ? (c.g - c.b) / w / 6.0 + (c.g < c.b ? 1.0 : 0.0) : hi == c.g ? (c.b - c.r) / w / 6.0 + 1.0 / 3.0 : (c.r - c.g) / w / 6.0 + 2.0 / 3.0); } if (key <= _threshold) continue;
    vec3 tint = _color1_rgb.rgb; if (_colorize > 1.5) tint = f < 0.5 ? mix(_color1_rgb.rgb, _color2_rgb.rgb, pow(f * 2.0, _color_offset)) : mix(_color2_rgb.rgb, _color3_rgb.rgb, pow(f * 2.0 - 1.0, _color_offset)); else if (_colorize > 0.5) tint = mix(_color1_rgb.rgb, _color2_rgb.rgb, pow(f, _color_offset));
    c.rgb = mix(c.rgb, c.rgb * rainbow(f), _dispersion) * toLin(tint); sum += c * _brightness * pow(1.0 - f, 1.0 / max(_length, 0.01)); }
  sum /= float(N); vec4 S = src(uv); done(vec4(1.0 - (1.0 - S.rgb * _source_opacity) * (1.0 - min(sum.rgb * _ray_opacity, 1.0)), _Linear < 0.5 ? 1.0 : 1.0 - (1.0 - S.a * _source_opacity) * (1.0 - min(sum.a * _ray_opacity, 1.0)))); }`,
  nvTint: VIEW + `uniform float _amount_to_tint; uniform vec4 _map_black_to_rgb, _map_white_to_rgb; void main() { vec4 s = src(uv); done(vec4(mix(s.rgb, mix(_map_black_to_rgb.rgb * s.a, _map_white_to_rgb.rgb, lum(s.rgb)), _amount_to_tint), s.a)); }`,
};
