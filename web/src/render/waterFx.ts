// Smoke, water light, ice, ripples, frost and cracked glass: made to look and move like Node Video's, with its settings.
// Our own shaders and our own pictures (ice(), cracks()); same ground as natureFx.ts (HEAD). Checked with compare_web.py.
import { SIMPLEX, VIEW } from './lookFx.ts';

// How a light or smoke picture lies on the video: 0 covers it, 1 multiplies, 2 adds.
const LAY = `uniform float _blend_mode;
void on(vec3 c) { vec4 s = src(uv); if (_blend_mode < 0.5) done(vec4(c, 1.0)); else if (_blend_mode < 1.5) done(vec4(s.rgb * c, s.a)); else glow(s, c); }`;

export const WATERS: Record<string, string> = {
  // Clouds bent by clouds bent by clouds.
  nvSmoke: LAY + `uniform float _intensity, _speed, _complexity, _invert, _background_opacity; uniform vec4 _background_color_rgb, _smoke_color_rgb;
float g(vec2 p) { return fract(cos(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float cloud(vec2 p) { float s = 0.0, w = 0.5; for (int i = 0; i < 10; i++) { if (float(i) >= _complexity) break; vec2 c = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); s += w * mix(mix(g(c), g(c + vec2(1, 0)), f.x), mix(g(c + vec2(0, 1)), g(c + 1.0), f.x), f.y); w *= 0.5; p *= 2.0; } return s; }
void main() { float t = _T * _speed, a = cloud(uv - vec2(sin(t * 2.0) * 0.1, 0.0)), b = cloud(uv + 2.0 * a), c = cloud(uv + b), d = (_intensity + 1.0) * cloud(uv + vec2(t * 0.4, 0.0) + c); vec4 bg = vec4(_background_color_rgb.rgb, 1.0) * _background_opacity, m = max(_invert > 0.5 ? mix(vec4(_smoke_color_rgb.rgb, 1.0), bg, d) : mix(bg, vec4(_smoke_color_rgb.rgb, 1.0), d), 0.0); if (_blend_mode > 0.5) { on(m.rgb); return; } /* see-through where there is no smoke */ vec4 s = src(uv); float k = min(m.a, 1.0); done(vec4(s.rgb * (1.0 - k) + m.rgb, s.a + k * (1.0 - s.a))); }`,
  nvWaterCaustics: LAY + `uniform float _evolution, _type, _scale_x, _scale_y, _offset_x, _offset_y, _brightness, _intensity, _iteration; uniform vec4 _color_rgb;
vec3 toHsv(vec3 c) { float m = max(c.r, max(c.g, c.b)), d = m - min(c.r, min(c.g, c.b)); return vec3(0.0, d / (m + 1e-10), m); }
vec3 wheel(float h, vec3 c) { vec3 v = toHsv(c), k = clamp(abs(fract((h * 6.0 + vec3(0, 4, 2)) / 6.0) * 6.0 - 3.0) - 1.0, 0.0, 1.0); k = k * k * k * (3.0 - 2.0 * k); return v.z * mix(vec3(1.0), k, v.y); }
void main() { vec2 p = (uv - 0.5) * vec2(_scale_x, _scale_y) * 10.0 + vec2(_offset_x, _offset_y) - 19.0, q = p; float k = _brightness * 0.01, c = 1.0;
  for (int i = 0; i < 16; i++) { if (float(i) >= _iteration) break; float t = _evolution * (0.7 - 0.2 / float(i + 1)); q = p + vec2(cos(t - q.x) + sin(t + q.y), sin(t - q.y) + cos(t + q.x)); c += 1.0 / length(vec2(p.x * k / (2.0 * sin(q.x + t)), p.y * k / cos(q.y + t))); }
  c = 1.5 - abs(c / _iteration); vec3 tint = toLin(_color_rgb.rgb); if (_type > 0.5 && _type < 1.5) tint.g = pow(max(c, 0.0), _intensity) * uv.x; else if (_type > 1.5) tint = wheel(c * _intensity * (_type < 2.5 ? uv.x : 1.0), tint); c *= c; on(tint * c * c); }`,
  nvWaterCaustics2: VIEW + LAY + `uniform float _evolution, _scale_x, _scale_y, _offset_x, _offset_y, _intensity, _strength, _dispersion; uniform vec4 _background_color_rgb;
vec3 step3(vec3 p, float k) { return k * vec3(dot(p, vec3(-2, 3, 1)), dot(p, vec3(-1, -2, 2)), dot(p.xzy, vec3(2, 2, 1))); }
void main() { vec3 p = vec3((uv - 0.5) * VIEW * vec2(_scale_x, _scale_y) * 10.0 + vec2(_offset_x, _offset_y) + 0.5, _evolution), c; float w = 1.0;
  for (int i = 0; i < 4; i++) { float m = 9.0; for (int j = 0; j < 3; j++) { p = step3(p, 0.4 - 0.1 * float(j)); m = min(m, length(0.5 - fract(p))); } if (i < 3) c[i] = m; else w = m; }
  c *= pow(w, 10.0 / _strength) * _intensity * 10.0; on(toLin(_background_color_rgb.rgb) + mix(vec3((c.r + c.g + c.b) / 3.0), c, _dispersion)); }`,
  nvIceCaustics: LAY + `uniform float _speed, _intensity, _evolution, _scale_x, _scale_y, _angle, _phase, _offset_x, _offset_y, _gradient, _iteration; uniform vec4 _color1_rgb, _color2_rgb; mat2 M; float ground;
float h(vec2 p) { return fract(sin(dot(p, vec2(-0.82, -0.84))) * 4757.153); }
/* plates of even brightness with narrow slopes between them, turned and doubled */
float plates(vec2 p) { float s = ground, w = 0.1; for (int i = 0; i < 10; i++) { if (float(i) >= _iteration) break; vec2 c = floor(p), f = min(fract(p) * vec2(10.0, 3.3333), 1.0); f = f * f * (3.0 - 2.0 * f); s += w * mix(mix(h(c), h(c + vec2(1, 0)), f.x), mix(h(c + vec2(0, 1)), h(c + 1.0), f.x), f.y); p = M * p * vec2(_scale_x, _scale_y) + vec2(_offset_x, _offset_y); w *= _intensity; } return s; }
void main() { vec2 p = (uv * 2.0 - 1.0) * _Size.xy / min(_Size.x, _Size.y), g = p * 0.1; float l = 0.0; for (int i = 0; i < 3; i++) { l = length(g); g.x += sin(g.y + _gradient + 0.85) * 2.1; g.y += cos(cos(l) + g.x + _gradient + 0.85); }
  float a = radians(-_angle), t = _T * _speed * 0.1; M = mat2(cos(a), sin(a), -sin(a), cos(a)); ground = (cos(a) - sin(a)) * _evolution; vec2 q = vec2(plates(p * 0.5), plates(p * 0.5 + vec2(-0.45, 0.65))), r = p * 0.5 + q; q = vec2(plates(r - sin(_phase * TAU) * t), plates(r + cos(_phase * TAU) * t));
  float v = plates(p * 0.5 + q); on(mix(toLin(_color1_rgb.rgb), toLin(_color2_rgb.rgb), cos(l - 3.0)) * (v * v * v + 0.6 * v * v + 0.5 * v)); }`,
  // One drop: a ring whose height follows a fading swing.
  nvRipple: VIEW + `uniform float _evolution, _position_x, _position_y, _strength, _intensity; uniform vec4 _color_rgb;
const float AT[11] = float[](0.0, 0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.99), UP[11] = float[](0.5, 1.0, 0.1, 0.8, 0.3, 0.6, 0.4, 0.55, 0.46, 0.52, 0.5);
float swing(float t) { t = clamp(t, 0.0, 0.99); for (int i = 0; i < 10; i++) if (t <= AT[i + 1]) return mix(UP[i], UP[i + 1], smooth01((t - AT[i]) / (AT[i + 1] - AT[i]))) * 2.0 - 1.0; return 0.0; }
float wave(vec2 p) { return swing(_evolution - length(p - vec2(_position_x * _Aspect, _position_y))); }
void main() { vec2 p = uv * vec2(_Aspect, 1.0); float w = wave(p); vec2 d = vec2(wave(p + vec2(0.01, 0.0)), wave(p + vec2(0.0, 0.01))) - w; vec4 s = src(folded(uv + d * vec2(1.0, 1.0 / _Aspect) * 0.2 * _strength)); float r = length(d) * 3.0 * _intensity; done(mix(s, vec4(_color_rgb.rgb, 1.0), min(r * r * r, 1.0))); }`,
  nvRipplePro: `uniform float _center_x, _center_y, _evolution, _radius, _wave_width, _height, _feather, _inner_cutout, _twirl, _enable_light1, _light_offset1, _light_angle1, _light_intensity1, _enable_light2, _light_offset2, _light_angle2, _light_intensity2; uniform vec4 _light_color1_rgb, _light_color2_rgb;
float R, W, F;
float rim(float d) { float k = R * F; return smooth01((R - d + k) / (2.0 * k)); }
float ring(vec2 p) { return sin(atan(p.x, p.y) * _twirl + length(p) / W - _evolution * 5.0) * rim(length(p)); }
float wave(vec2 p) { float in0 = R * _inner_cutout * 0.99 - W; return _height * 1000.0 * ring(p) * smooth01((length(p) - in0) / (R - in0)); }
vec3 lamp(vec2 p, float offs, float angle, float power, vec3 col) { float h = ring(p), a = radians(angle + 90.0); vec2 n2 = vec2(-h / W, 1.0) / length(vec2(h / W, 1.0)); vec3 n = vec3(normalize(uv * _Size.xy) * n2.x, n2.y), l = vec3(vec2(-sin(a), cos(a)) * offs * _Size.xy - p, 200.0); float d2 = dot(l, l), nz = n2.x * -W; 
  vec3 v = n * (2.0 * h) - vec3(0, 0, 1); v = dot(l, v) * v - l; float shine = h * smooth01((100.0 - length(v)) / 40.0) * power; return (dot(n, normalize(l)) / (d2 * 1.6e-5) * power + shine) * col * rim(length(p)) * 0.5; }
void main() { R = _radius * 100.0; W = max(_wave_width * 100.0, 0.01); F = _feather + 1.0; vec2 p = (uv - vec2(_center_x, _center_y)) * _Size.xy; vec4 s = src(uv + vec2(wave(p + vec2(1, 0)) - wave(p - vec2(1, 0)), wave(p + vec2(0, 1)) - wave(p - vec2(0, 1))) * 0.5 / _Size.xy); vec3 l = vec3(0.0);
  if (_enable_light1 > 0.5) l += lamp(p, _light_offset1, _light_angle1, _light_intensity1, _light_color1_rgb.rgb); if (_enable_light2 > 0.5) l += lamp(p, _light_offset2, _light_angle2, _light_intensity2, _light_color2_rgb.rgb); glow(s, l); }`,
  // A water surface under a horizon: waves of halving length, each with its own small detune, tilt the mirrored picture.
  nvWaterReflection3: VIEW + SIMPLEX + `uniform float _horizontal_line, _scale, _offset1, _speed, _strength, _spread, _perspective, _feather, _enable_turbulence, _speed2, _scale2_x, _scale2_y, _amplitude, _frequency, _amp_mult, _octaves, _enable_ripples, _amount, _scale3_x, _scale3_y, _offset_x, _offset_y, _intensity, _speed3, _seed, _enable_light, _light_pos_x, _light_pos_y, _light_intensity, _fade, _scattering, _complexity, _direction, _random_speed, _mirror, _phase; uniform vec4 _color_rgb, _light_color_rgb;
vec2 S, way; float go;
float wave(vec2 p) { vec2 q = p * S; float sum = 0.0, t = _T + 1.5; vec3 b = vec3((q - 0.5) * VIEW * vec2(_scale2_x, _scale2_y) * 0.5 + 0.5 - way * go * t, _T * _speed2);
  for (int i = 0; i < 15; i++) { float f = float(i); if (f >= _complexity) break; float r = fract(f * 0.1378447); r += 3.0 * r * (r + 19.19); r = fract(r * 2.0 * r); float k = TAU / (314.1593 / exp2(f) * (r * 0.1 + 0.75)), v = go * (r + 0.5) * 2.0 * (2.0 - 1.5 * f / max(_complexity - 1.0, 1.0)), bump = 0.0;
    if (_enable_turbulence > 0.5) { vec3 c = b; float a = _amplitude * 0.5; for (int o = 0; o < 8; o++) { if (float(o) >= _octaves) break; bump += a * solid3(c); c.xy *= _frequency * 0.5; a *= _amp_mult; } }
    sum += exp2(-1.1375035 * f) * sin((dot(-way, q) + bump) * k + t * (v * k + r * _random_speed * TAU)); } return sum; }
void main() { vec4 s = src(uv); float deep = _horizontal_line - uv.y; if (deep < 0.0) { done(s); return; }
  float far = abs(1.0 - deep - _horizontal_line), l = log2(far) * _spread, a = radians(_direction), push = pow(max(1.0 - 2.0 * abs(uv.x - 0.5), 0.0), _spread) * exp2(l) * _strength; go = pow(far * 0.8333, _spread * 0.5) * _speed; S = vec2(10.0, _scale * 10.0) * exp2(l * 0.8); way = vec2(-sin(a), cos(a));
  vec2 m = _Size.xy / min(_Size.x, _Size.y), q = uv * m - vec2(0.5, _horizontal_line), p, e = 1.0 / _Size.xy; float d = q.y + _offset1; p = vec2(q.x, d - 1.0) / (d - 2.0);
  float h0 = wave(p - e), h1 = wave(p + e), h2 = wave(p - e.yx), h3 = wave(p + e.yx); vec3 u = normalize(vec3(_phase, h1 - h0, 0.5)), v = vec3(_phase, u.y, h3 - h2) / length(vec3(_phase, h3 - h2, 0.5)); float ui = 0.5 / length(vec3(_phase, h1 - h0, 0.5));
  vec2 n = push * vec2(u.x * v.z - v.y * 0.5, u.y * v.x - v.z * ui), to = vec2(n.x, n.y * 10.0);
  if (_enable_ripples > 0.5) { vec2 r = (uv - vec2(0.5, _horizontal_line)) * m * vec2(_scale3_x, _scale3_y) + vec2(0.0, _offset_y), sum = vec2(0.0); r = r / (r.y - 1.0) - vec2(_offset_x, 0.0); for (int i = 1; i <= 100; i++) { float f = float(i); if (f > _amount) break; vec2 g = r - 4.0 * cos(vec2(_seed * 919.0 * f, 154.0 * f)) + 2.0; float L = length(g); sum += g / (L * L) * sin(clamp(L - fract(_T * _speed3 + f * 0.12), -0.157, 0.157) * 20.0); } to += (sum - r) * _intensity * 0.02; }
  vec2 at = mirrored(vec2(uv.x, _mirror > 0.5 ? _horizontal_line + deep : uv.y) + clamp(way * to, -1.0, 1.0)) - 0.5; at.x /= 1.0 + deep * _perspective; vec4 c = src(at + 0.5);
  if (_enable_light > 0.5) { vec3 k = normalize(vec3(h1 - h0, h3 - h2, -1e-3 / max(_scattering, 0.01) / e.x)), w = normalize(vec3(_light_pos_x, _light_pos_y + _horizontal_line - 0.5, 0.8)); w = w - 2.0 * dot(w, k) * k; c.rgb += _light_color_rgb.rgb * (_light_intensity * 0.05 * pow(deep, _fade) / length(w - normalize(vec3(p, -1.0)))); }
  done(mix(s, vec4(c.rgb * toLin(_color_rgb.rgb), c.a), smooth01(deep / max(_feather * 0.1, 1e-4)))); }`,
  // Ice grows in from the edges: _IceTex = crinkles (r), cloudiness (g); _FrostTex = where it grows first, one type per channel.
  nvFrost2: `uniform sampler2D _IceTex, _FrostTex; uniform float _type, _spread, _refraction, _smoothness, _transparency, _scale_x, _scale_y, _direction, _offset_x, _offset_y; uniform vec4 _color_rgb;
float ice(vec2 p) { return texture(_IceTex, p).r; }
float cover(vec2 p) { vec4 g = texture(_FrostTex, clamp(p, 0.001, 0.999)); return _type < 0.5 ? g.r : _type < 1.5 ? g.g : _type < 2.5 ? g.b : g.a; }
void main() { vec2 p = uv, sc = vec2(_scale_x, _scale_y); if (_type < 0.5) { p = turn(uv - 0.5, radians(180.0 - _direction)); p = p * sc + 0.5; } vec2 q = (p - 0.5) * sc + 0.5 - vec2(_offset_x, _offset_y), e = vec2(1.0 / 512.0, 0.0), n = vec2(ice(q + e) - ice(q - e), ice(q + e.yx) - ice(q - e.yx)) * 1.15;
  float g = texture(_IceTex, q * 0.8 + 0.17).g, k = clamp((cover(p) - 1.0 + 2.0 * _spread * (1.0 - _transparency)) / max(_smoothness, 1e-3), 0.0, 1.0); vec3 tint = toLin(_color_rgb.rgb) * toLin(clamp(vec3(0.585, 0.64, 0.683) + (g - 0.5) * 0.42 + (ice(q) - 0.5) * 0.3, 0.0, 1.0));
  vec4 s = src(uv); vec3 c = src(uv + n * _refraction * k).rgb, screen = 1.0 - (1.0 - c) * (1.0 - tint); done(vec4(mix(c, mix(screen, tint, 0.13725), k), s.a)); }`,
  // Shards shift and grow apart, light runs along the cracks. _CrackTex = three sheets side by side: shard tilt (rg), crack (b).
  nvCrackedGlass: VIEW + SIMPLEX + `uniform sampler2D _CrackTex; uniform float _type, _evolution, _strength, _keep_edge, _noise_offset, _offset_seed, _noise_scale, _scale_seed, _randomize, _tex_offset_x, _tex_offset_y, _tex_scale_x, _tex_scale_y, _tex_angle, _blend_mode, _feather; uniform vec4 _tint_rgb;
vec3 sheet(vec2 p) { p = mirrored(p); return texture(_CrackTex, vec2((clamp(p.x, 0.002, 0.998) + _type) / 3.0, p.y)).rgb; }
void main() { vec2 p = turn((uv - 0.5) * VIEW, radians(_tex_angle)) * vec2(_tex_scale_x, _tex_scale_y) + 0.5 - vec2(_tex_offset_x, _tex_offset_y), q = (p - 0.5) * (_Aspect < 1.0 ? vec2(0.7, 1.0) : vec2(1.0, 1.0 / VIEW.y)) + 0.5; q = _Aspect < 1.0 ? q : (p - 0.5) * vec2(1.0, 1.5) + 0.5;
  float a = _evolution * 0.15, b = _evolution * 0.1485, grown = _type < 0.5 ? 1.0 - smooth01((dot(p - vec2(0.5, 0.55), p - vec2(0.5, 0.55)) * 4.0 - b) / max(a * _feather + a - b, 1e-4)) : 1.0 - smooth01((p.x - _evolution * 1.5 + _feather * 0.1) / max(_feather * 0.1, 1e-4));
  vec3 g = sheet(q); vec2 tilt = _randomize > 0.5 ? vec2(0.0, 1.0) : g.rg - 0.5; tilt = turn(tilt, -solid3(vec3(g.rg, _offset_seed)) * _noise_offset * TAU); float k = grown * _strength, z = solid3(vec3(g.rg, _scale_seed)) * k * _evolution * _noise_scale + 1.0;
  vec2 to = (uv - 0.5) * z + 0.5 - k * tilt * _evolution * 0.4; vec4 s = src(_keep_edge > 0.5 ? mirrored(to) : to); vec3 c = toLin(g.b * vec3(0.9, 0.97, 1.0)) * _tint_rgb.rgb * grown; done(_blend_mode < 0.5 ? vec4(s.rgb * (1.0 - c.r) + c.r * c, s.a) : _blend_mode < 1.5 ? vec4(s.rgb * (1.0 - sqrt(c)), s.a) : vec4(1.0 - (1.0 - s.rgb) * (1.0 - c), s.a)); }`,
};

Object.assign(WATERS, {
  // The water surface worked out by 'pond' below: bends the picture and glints.
  nvRandomRipples: `uniform sampler2D _Pond; uniform float _height, _refraction, _blend;
void main() { vec2 e = _height / _Size.xy; vec3 n = normalize(vec3(texture(_Pond, uv + vec2(e.x, 0.0)).x - texture(_Pond, uv - vec2(e.x, 0.0)).x, texture(_Pond, uv + vec2(0.0, e.y)).x - texture(_Pond, uv - vec2(0.0, e.y)).x, 2.0)), l = vec3(0.2264554, -0.5661385, 0.7925939); float d = dot(n, l); vec4 s = src(uv); vec3 c = src(uv + n.xy * _refraction).rgb * max(d, 0.0) + pow(max(2.0 * d * n.z - l.z, 0.0), 32.0); done(vec4(mix(s.rgb, c, _blend), s.a)); }`,
  // One step of that surface (x = height now, y = before): a drop falls in, waves run on and die away.
  pond: `uniform sampler2D _Pond; uniform vec4 _Grid; uniform float _Tick, _Fresh, _amount, _width, _duration, _seed;
void main() { vec2 e = 1.0 / _Grid.xy, s = texture(_Pond, uv).xy; float w = texture(_Pond, uv - vec2(0.0, e.y)).x + texture(_Pond, uv - vec2(e.x, 0.0)).x + texture(_Pond, uv + vec2(e.x, 0.0)).x + texture(_Pond, uv + vec2(0.0, e.y)).x, k = _Tick * _amount, push = 0.0;
  if (fract(k + 1e-4) < 0.05) push = 1.0 - smooth01((length((fract((_seed + vec2(0.4566, 0.7086)) * floor(k + 1e-4)) - uv) * _Grid.xy) - 2.5) / (_width * 10.0 - 2.5)); if (_Fresh > 0.5) { s = vec2(0.0); w = 0.0; } o = vec4((w * 0.5 - s.y + push) * (1.0 - (1.0 - _duration) * 0.1), s.x, 0.0, 1.0); }`,
  // The tile of light drawn by LIGHT below, laid over the picture as often as it takes.
  nvWaterCaustics3: VIEW + LAY + `uniform sampler2D _Light; uniform float _blend, _color_shift, _color_shift_direction, _tex_offset_x, _tex_offset_y, _tex_scale_x, _tex_scale_y, _tex_angle; uniform vec4 _color1_rgb, _color2_rgb;
void main() { vec2 p = turn((uv - 0.5) * VIEW, radians(_tex_angle)) * vec2(_tex_scale_x, _tex_scale_y) + 0.5 - vec2(_tex_offset_x, _tex_offset_y), d = _color_shift * 0.01 * vec2(sin(radians(_color_shift_direction - 180.0)), cos(radians(_color_shift_direction - 180.0))); p = fract(p); vec3 v = vec3(texture(_Light, p + d).r, texture(_Light, p).g, texture(_Light, p - d).b), a = toLin(_color1_rgb.rgb), b = toLin(_color2_rgb.rgb); on((a * v - b) * pow(max(v.g, 0.0), 1.0 / max(_blend, 1e-3)) + b); }`,
  // Drops on a window: small ones that come and go, bigger ones that slide, long trails (_Trail) and thin streaks.
  nvRaindropPro: VIEW + `uniform sampler2D _Trail; uniform vec4 _View; uniform float _strength, _blur_type, _blur, _enable_static1, _amount1, _intensity1, _scale1, _noise1, _speed1, _enable_static2, _amount2, _intensity2, _scale2, _noise2, _speed2, _enable_dynamic, _amount3, _intensity3, _scale3, _speed3, _enable_trail, _intensity, _enable_trail2, _strength2, _speed4_x, _speed4_y, _scale4_x, _scale4_y, _intensity4_x, _intensity4_y, _rotation, _random_rotation, _random_pos, _seed2;
vec2 still(float amount, float power, float scale, float wob, float speed) { vec2 n = (texture(_NoiseTex, uv * wob * 0.1).rg - 0.5) * 2.0; for (int i = 0; i < 4; i++) { float r = 0.06 - 0.015 * float(i), most = amount * 0.08 * float(i + 1); vec2 x = _Size.xy * scale * r; vec3 d = texture(_NoiseTex, floor(uv * x + 0.25) / x).rgb; if (d.r >= most) continue; vec2 p = uv * 6.28 * x + n, s = sin(p); float v = (s.x + s.y) * max(0.0, 1.0 - 2.0 * fract(_T * speed * (d.b + 0.1) + d.g)); if (d.r < most && v > 0.5) { vec2 c = cos(p); return c / length(vec3(c, 1.8 * (v - 0.5) + 0.2)) * power * 0.25; } } return vec2(0.0); }
float lane(float x) { return fract(sin(floor(x) * 12345.5645) * 7658.76); }
/* one tall cell each: a drop runs down it in jerks and leaves beads behind */
float slide(vec2 p) { vec2 q = p * _scale3; float t = _T * _speed3, y = q.y + t * 0.75 + lane(q.x * 12.0); vec3 c = vec3(q.x * 12.0, y * 2.0, 0.0); vec3 h = fract(vec3(dot(floor(c.xy), vec2(35.2, 2376.1))) * vec3(0.1031, 0.11369, 0.13787)); h += dot(h, h.yzx + 19.19); vec2 r = fract(vec2((h.x + h.y) * h.z, (h.y + h.z) * h.x)); vec2 f = fract(c.xy) - vec2(0.5, 0.0); float x = r.x - 0.5, w = q.y * 20.0; w = sin(w + sin(w)); x = (x + w * (0.5 - abs(x)) * (r.y - 0.5)) * 0.8;
  float k = fract(t + r.y), at = (smooth01(k / 0.85) * smooth01((1.0 - k) / 0.15) - 0.5) * 0.9 + 0.5, drop = smooth01((0.4 - length((f - vec2(x, at)) * vec2(1.0, 6.0))) / 0.4), up = sqrt(smooth01((1.0 - f.y) / (1.0 - at))), front = smooth01((f.y - at + 0.02) / 0.022), bead = smooth01((0.3 - length(vec2(f.x - x, fract(y * 20.0) - 0.5))) / 0.3) ;
  return smooth01((smooth01((_amount3 - 0.25) * 2.0) * (drop + bead * up * front) * _intensity3 - 0.3) / 0.7); }
float rand(float n) { return fract(sin(n * 12345.5645) * 7658.76); }
float rand3(vec3 p) { p = fract(p * vec3(213.897, 653.453, 253.098)); p += dot(p, p.yzx + 79.76); return fract((p.x + p.y) * p.z); }
/* a thin run of water: races down, tears into dashes, then only dots are left */
float streak(vec2 q, float f) { if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return 0.0; float s = (0.73 - q.y) / 0.47, d = q.x - 0.475 + s * 0.11 - 0.004 * sin(s * 17.0), head = smooth01(f / 14.0) * 1.05, dash = step(s, head) * step(0.0, s), torn = clamp((f - 16.0) / 22.0, 0.0, 1.0); dash *= smooth01((rand(floor(s * 13.0 + 3.0 * rand(floor(s * 4.0)))) - torn * 1.1 + 0.08) / 0.05);
  vec2 c = floor(q * 110.0); float r = rand(c.x + c.y * 127.0); if (abs(d) > 0.0045 && r < 0.93) return 0.0;
  float line = dash * smooth01(1.0 - abs(d) / (0.0045 * (1.0 - 0.4 * s) * (1.0 - torn * 0.4))); vec2 g = fract(q * 110.0) - 0.5; float dots = step(0.93, r) * step(s, head) * smooth01(1.0 - abs(d - 0.012) / 0.034) * smooth01(1.0 - length(g) / (0.18 + 0.3 * fract(r * 57.0))); return max(line, dots * 0.8); }
float streaks(vec2 at) { float sum = 0.0; for (int i = 0; i < 10; i++) { float n = float(i) + _seed2, k = (rand(n + 1024.0) * 40.0 + _T * mix(_speed4_x, _speed4_y, rand(n))) / 64.0, f = floor(fract(k) * 64.0); f *= 2.0 - f / 64.0; vec3 b = vec3(floor(k), n, floor(k)); vec3 r = vec3(rand3(b), rand3(vec3(floor(k), n + 1024.0, floor(k))), rand3(b + 7.0)); vec2 p = (at + (r.xy - 0.5) * _random_pos) * VIEW - 0.5; p = turn(p, radians((r.z - 0.5) * _random_rotation * 200.0 + _rotation - 15.0)) * mix(1.0 / max(_scale4_x, 0.05), 1.0 / max(_scale4_y, 0.05), r.z) + 0.5; sum += streak(p, f) * mix(_intensity4_x, _intensity4_y, rand(n + 14.0)) * clamp(1.0 - (f - 50.0) / 14.0, 0.0, 1.0); } return clamp(sum * _strength, 0.0, 1.0); }
vec4 glass(vec2 p, float dry) { if (_blur <= 0.0) return src(p); if (_blur_type > 0.5) return src(p + _blur * 0.025 * fract(sin(dot(p, vec2(92.0, 80.0))) + cos(dot(p, vec2(41.0, 62.0))) * 51.0)); vec4 s = vec4(0.0); float r = _blur * 0.02 * dry; for (int i = 0; i < 48; i++) { float a = float(i) * 161.1443; s += src(p + (fract(sin(dot(vec2(float(i), uv.x + uv.y), vec2(12.9898, 78.233))) * 43758.547) + r) * vec2(cos(a), sin(a)) * r); } return s / 48.0; }
void main() { vec2 push = vec2(0.0); if (_enable_static1 > 0.5) push = max(push, still(_amount1, _intensity1, _scale1, _noise1, _speed1)); if (_enable_dynamic > 0.5) { vec2 p = (uv - 0.5) * VIEW; float e = 1.0 / min(_Size.x, _Size.y), m = slide(p); push = max(push, vec2(slide(p + vec2(e, 0.0)) - m, slide(p + vec2(0.0, e)) - m)); } if (_enable_static2 > 0.5) push = max(push, still(_amount2, _intensity2, _scale2, _noise2, _speed2));
  vec4 t = _enable_trail > 0.5 ? texture(_Trail, uv) : vec4(0.0); NOTHING vec4 c = glass(uv + push * _strength * 0.5, 1.0 - t.a); if (t.a >= 0.95) c = mix(c, src(uv + (t.rg * 255.0 / 127.5 - 1.0) * _intensity * _strength / _View.xy), clamp(t.b * 4.0, 0.0, 1.0));
  if (_enable_trail2 > 0.5) { float a = streaks(uv); vec2 e = 3.0 / _Size.xy / max(vec2(length(dFdx(uv)), length(dFdy(uv))), 1e-6), g = vec2(dFdx(a), dFdy(a)) * e; if (a > 0.003) { vec3 n = normalize(vec3(-g, -0.7)), l = normalize(vec3(0.7071, -0.7071, -2.0)); float d = max(dot(n, l), 0.0), k = _strength2 * 0.1; c = mix(c, src(uv + n.xy * 0.004), a); c.rgb += a * (k * 1.4 * pow(d, 20.0) - k * 0.4 * d); } } done(c); }`,
} satisfies Record<string, string>);

/** Drawn as shapes, not as one picture: v places them (gl_VertexID), f paints them. */
export const SHAPES3: Record<string, { v: string; f: string }> = {
  // One picture, turned: _At = centre and half size in canvas px from the top left, _Turn = cos, sin, opacity.
  sprite: { v: `uniform vec4 _At, _Turn, _Frame; out vec2 st; void main() { int c = gl_VertexID; vec2 q = vec2(c == 1 || c == 2 || c == 4 ? 1.0 : -1.0, c == 2 || c == 4 || c == 5 ? 1.0 : -1.0), p = q * _At.zw; p = vec2(_Turn.x * p.x - _Turn.y * p.y, _Turn.y * p.x + _Turn.x * p.y) + _At.xy; st = vec2(q.x, -q.y) * 0.5 + 0.5; gl_Position = vec4(p.x / _Frame.x * 2.0 - 1.0, 1.0 - p.y / _Frame.y * 2.0, 0.0, 1.0); }`,
    f: `uniform sampler2D _MainTex; uniform vec4 _Turn; in vec2 st; void main() { outColor = texture(_MainTex, st) * _Turn.z; }` },
  // Where the light goes: rays through a moving water surface, bent at every point; closer together = brighter.
  bend: { v: '', f: `uniform vec4 _Wave1, _Wave2, _Shift, _Way, _Sun; uniform float _Cells, _Eta; vec3 perm(vec3 x) { return x; }
vec4 mod289(vec4 x) { return x - floor(x / 289.0) * 289.0; } vec4 mix4(vec4 x) { return mod289((x * 34.0 + 10.0) * x); }
float solid(vec3 v) { vec3 i = floor(v + dot(v, vec3(1.0 / 3.0))), x0 = v - i + dot(i, vec3(1.0 / 6.0)), g = step(x0.yzx, x0.xyz), l = 1.0 - g, i1 = min(g.xyz, l.zxy), i2 = max(g.xyz, l.zxy), x1 = x0 - i1 + 1.0 / 6.0, x2 = x0 - i2 + 1.0 / 3.0, x3 = x0 - 0.5; i -= floor(i / 289.0) * 289.0;
  vec4 p = mix4(mix4(mix4(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0)), j = p - 49.0 * floor(p / 49.0), x_ = floor(j / 7.0), y_ = floor(j - 7.0 * x_), x = x_ * (2.0 / 7.0) + (0.5 / 7.0 - 1.0), y = y_ * (2.0 / 7.0) + (0.5 / 7.0 - 1.0), h = 1.0 - abs(x) - abs(y), b0 = vec4(x.xy, y.xy), b1 = vec4(x.zw, y.zw), s0 = floor(b0) * 2.0 + 1.0, s1 = floor(b1) * 2.0 + 1.0, sh = -step(h, vec4(0.0)), a0 = b0.xzyw + s0.xzyw * sh.xxyy, a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x), p1 = vec3(a0.zw, h.y), p2 = vec3(a1.xy, h.z), p3 = vec3(a1.zw, h.w); vec4 n = 1.0 / sqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3))), m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0); m = m * m; return 105.0 * dot(m * m, n * vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3))); }
float one(vec2 u, vec4 w, vec2 way) { vec2 k = 0.5 - 0.5 * cos(u * PI2 * 0.5), e = (0.5 - 0.5 * cos(u * PI2)) * 0.41421356 + 0.79289322, a = k * e, b = (1.0 - k) * e, p = (u - 0.5) * w.x + vec2(100.0, w.z * 20.0); 
#define AT(q) solid(vec3((q).x * way.x, (q).y, (q).x * way.y + 0.1111))
  return w.y * dot(vec4(a.y * a.x, a.y * b.x, b.y * a.x, b.y * b.x), vec4(AT(p), AT(p + vec2(w.x, 0.0)), AT(p + vec2(0.0, w.x)), AT(p + w.x))); }
float tall(vec2 u) { float h = 0.0; if (_Wave1.w > 0.5) h += one(fract(u + _Shift.xy), _Wave1, _Way.xy); if (_Wave2.w > 0.5) h += one(fract(u + _Shift.zw), _Wave2, _Way.zw); return h; }
vec3 through(vec3 l, vec3 n) { float d = dot(l, -n), k = 1.0 - _Eta * _Eta * (1.0 - d * d); return k < 0.0 ? vec3(0, 0, 1) : _Eta * l + n * (_Eta * d + sqrt(k)); }
vec2 two(float v) { v = floor(clamp(v * 2.0 + 0.5, 0.0, 1.0) * 65535.0 + 0.5); return vec2(floor(v / 256.0), mod(v, 256.0)) / 255.0; }
void main() { vec2 u = floor(gl_FragCoord.xy) / _Cells; float e = 2.0 / _Cells, h = tall(u); vec3 r = through(_Sun.xyz, normalize(vec3(h - tall(u + vec2(e, 0.0)), h - tall(u + vec2(0.0, e)), e))), r0 = through(_Sun.xyz, vec3(0, 0, 1)); vec2 d = r.xy / r.z - r0.xy / r0.z; outColor = vec4(two(d.x), two(d.y)); }` },
  light: { v: `uniform sampler2D _Bend; uniform float _Cells, _Side, _Edge, _Style, _Power, _Gamma, _clamp; out float bright; ivec2 at; vec2 d(ivec2 o) { int n = int(_Cells); vec4 c = floor(texelFetch(_Bend, ((at + o) % n + n) % n, 0) * 255.0 + 0.5); return ((c.xz * 256.0 + c.yw) / 65535.0 - 0.5) * 0.5; }
void main() { int s = int(_Side); at = ivec2(gl_VertexID % s, gl_VertexID / s) - int(_Edge); vec2 p0 = d(ivec2(-1, -1)) * _Cells, p1 = d(ivec2(1, -1)) * _Cells + vec2(2, 0), p2 = d(ivec2(0, 1)) * _Cells + vec2(1, 2), a = p1 - p0, b = p2 - p0; float k = _Style < 0.5 ? 4.0 / max(abs(a.x * b.y - a.y * b.x), 1e-6) : _Style < 1.5 ? 4.472136 / max(length(a) * length(b), 1e-6) : 10.0 / max(length(a) * length(b) * length(p1 - p2), 1e-6);
  bright = min(pow(k, _Gamma) * _Power, _clamp); gl_Position = vec4((vec2(at) / _Cells + d(ivec2(0))) * 2.0 - 1.0, 0.0, 1.0); }`, f: `in float bright; void main() { outColor = vec4(max(bright, 0.0)); }` },
  // Every drop is worked out from its own number: born, slides, leaves a ribbon as long as it is wet, fades.
  streaks: { v: `uniform float _T, _Aspect, _strength, _speed4_x, _speed4_y, _scale4_x, _scale4_y, _intensity4_x, _intensity4_y, _rotation, _random_rotation, _random_pos, _seed2; out vec2 st; flat out vec2 how;
float rand(float n) { return fract(sin(n * 12345.5645) * 7658.76); }
float rand3(vec3 p) { p = fract(p * vec3(213.897, 653.453, 253.098)); p += dot(p, p.yzx + 79.76); return fract((p.x + p.y) * p.z); }
void main() { int i = gl_VertexID / 6, c = gl_VertexID % 6; float n = float(i) + _seed2, k = (rand(n + 1024.0) * 40.0 + _T * mix(_speed4_x, _speed4_y, rand(n))) / 64.0, f = floor(fract(k) * 64.0); f *= 2.0 - f / 64.0; vec3 b = vec3(floor(k), n, floor(k)), r = vec3(rand3(b), rand3(vec3(floor(k), n + 1024.0, floor(k))), rand3(b + 7.0));
  how = vec2(f, mix(_intensity4_x, _intensity4_y, rand(n + 14.0)) * clamp(1.0 - (f - 50.0) / 14.0, 0.0, 1.0) * _strength); gl_Position = vec4(2.0, 2.0, 2.0, 1.0); st = vec2(0.0); if (how.y <= 0.0) return;
  /* only the slanting strip where water can be */ float s = c == 0 || c == 1 || c == 3 ? 1.08 : -0.6; st = vec2(0.475 - s * 0.11 + (c == 1 || c == 2 || c == 4 ? 0.048 : -0.024), 0.73 - s * 0.47);
  float a = -radians((r.z - 0.5) * _random_rotation * 200.0 + _rotation - 15.0); vec2 p = (st - 0.5) / mix(1.0 / max(_scale4_x, 0.05), 1.0 / max(_scale4_y, 0.05), r.z), v = _Aspect > 1.0 ? vec2(1.0, 1.0 / _Aspect) : vec2(_Aspect, 1.0); p = vec2(cos(a) * p.x - sin(a) * p.y, sin(a) * p.x + cos(a) * p.y); gl_Position = vec4(((p + 0.5) / v - (r.xy - 0.5) * _random_pos) * 2.0 - 1.0, 0.0, 1.0); }`, f: '' },
  // Snow: one square for every grid cell that holds a flake (f = the effect's own code for one depth).
  flakes: { v: `uniform float _T, _Aspect, _Layer, _Cols, _direction_x, _direction_y, _direction_z, _speed, _rotation_over_lifetime, _amount, _size, _depth, _opacity, _evolution, _feather, _turbulence, _scale, _gravity; out vec2 at; flat out vec4 one, two; flat out vec2 mid;
float hash(float x) { return fract(sin(fract(x * 46.435894) * 6.28318531) * 94.3286209); }
void main() { int n = gl_VertexID % 6, i = gl_VertexID / 6; vec2 wide = max(vec2(_Aspect, 1.0 / _Aspect), 1.0); float t = _T * _speed + _evolution, life = t * 2.5 + 100.0, go = 2.0 * ((sin(t * 0.5) * 0.5 + 0.5) * 0.2 - t * 0.25), k = _Layer * 0.2, z = fract(k - go * _direction_z * 0.1), big = z * 10.0; vec2 more = k * 172.5 + go * vec2(_direction_x, _direction_y), q0 = (-0.5 * wide * big + more) / max(_scale, 0.01);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); at = mid = vec2(0.0); one = two = vec4(0.0); vec2 cell = vec2(floor(q0.x) + float(i % int(_Cols)), 0.0); float fall = hash(cell.x * 164.36 + 0.5) - _gravity - 0.5; cell.y = floor(q0.y + life * fall) + float(i / int(_Cols)); if (hash(fract(cell.y * 534.36 * (k + 1.0))) > _amount * 0.5 || big <= 0.0) return;
  float a = hash(cell.x * 0.7313 + cell.y * 0.377), b = hash(a * 3.17 + cell.y * 0.113), c = hash(b * 5.31 + a), beat = sin(mod(life * (a + 0.01), 3.14)) * 0.5 + 0.5, r = max(_size * (beat * 0.5 + 0.5), 0.01); vec2 sway = sin(life * _turbulence * vec2(b, a)) * (1.0 - r) * 0.5, e = vec2(n == 1 || n == 2 || n == 4 ? 1.0 : -1.0, n == 2 || n == 4 || n == 5 ? 1.0 : -1.0); mid = 0.5 + sway; at = clamp(mid + e * (r + 0.02), 0.0, 1.0);
  float spin = sway.x * 31.4159 * _rotation_over_lifetime, tilt = cos(sway.y * 31.4159 * _rotation_over_lifetime); one = vec4(r, max(abs(tilt), 0.25), cos(spin), sin(spin)); two = vec4(c, b >= _feather ? 1.0 : 0.0, (abs(cos(spin)) * 0.4 + 0.6) * _opacity * smooth01((1.0 - z) / max(_depth, 0.01)), 0.0);
  vec2 q = cell + at; q.y -= life * fall; gl_Position = vec4((((q * max(_scale, 0.01) - more) / big) / wide + 0.5) * 2.0 - 1.0, 0.0, 1.0); }`,
    f: `uniform sampler2D _NoiseTex; uniform float _noise_scale, _flake_shape_adjust1_x, _flake_shape_adjust1_y, _flake_shape_adjust2_x, _flake_shape_adjust2_y, _flake_thickness; in vec2 at; flat in vec4 one, two; flat in vec2 mid;
float arm(vec2 p, vec2 b, float w) { return smooth01(2.0 - length(p - b * clamp(dot(p, b) / dot(b, b), 0.0, 1.0)) / w); }
void main() { vec2 f = (at - mid) / one.x; if (dot(f, f) > 1.0) discard; float w = _flake_thickness * 0.05, v = 0.0; f = vec2(one.z * f.x - one.w * f.y, one.w * f.x + one.z * f.y); f.x /= one.y;
  if (two.y > 0.5) { float ang = mod(atan(f.y, f.x) + 0.5235988, 1.0471976) - 0.5235988; vec2 g = length(f) * vec2(cos(ang), abs(sin(ang))); v = arm(g, vec2(0.5, 0.0), w);
    for (int j = 0; j < 4; j++) { float x = (j == 0 ? _flake_shape_adjust1_x : j == 1 ? _flake_shape_adjust1_y : j == 2 ? _flake_shape_adjust2_x : _flake_shape_adjust2_y) * 0.5; v = max(v, arm(g - vec2(x, 0.0), vec2(0.5, 0.8660254) * 0.32 * (0.62 - x) * 1.6 * (0.7 + 0.6 * two.x), w)); }
  } else { float grain = texture(_NoiseTex, f / max(_noise_scale * 100.0, 1.0)).r; v = smooth01((1.0 - dot(f, f) * 3.14 - 1.0 + grain * 0.5) / max(grain * 0.6, 0.05)); }
  outColor = vec4(v * two.z); }` },
  trails: { v: `uniform vec4 _View; uniform float _T, _seed, _speed3b, _amount, _start_size_x, _start_size_y, _spread, _start_lifetime_x, _start_lifetime_y, _start_speed_x, _start_speed_y, _direction, _radial, _offset, _noise, _prewarm, _Parts; out vec2 st; out float fade; float n0;
float r(float k) { vec3 p = fract(vec3(n0, k, _seed) * vec3(0.1031, 0.1030, 0.0973) + 0.13); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
vec2 along(float a) { vec2 p = vec2((r(1.0) - 0.5) * 15.0, (r(2.0) - 0.5) * 20.0), v = vec2(mix(_direction, _radial, r(3.0)), -mix(_start_speed_x, _start_speed_y, r(4.0)) - 0.5 - 0.5 * r(5.0)); vec2 o = length(p) > 1e-3 ? normalize(p) : vec2(0.0); float y = v.y * a, k = 6.283 * r(6.0); return p + (v + o * _radial) * a + _noise * vec2(0.45 * sin(y * 1.7 + k) + 0.22 * sin(y * 4.3 + k * 3.0) - 0.45 * sin(k) - 0.22 * sin(k * 3.0), 0.2 * sin(a * 2.3 + k) - 0.2 * sin(k)) + vec2(0.0, _offset); }
void main() { int all = int(_Parts) * 6, i = gl_VertexID / all, c = gl_VertexID % all, g = c / 6; c = c % 6; vec2 q = vec2(c == 1 || c == 2 || c == 4 ? 1.0 : 0.0, c == 2 || c == 4 || c == 5 ? 1.0 : 0.0); float t = _T * _speed3b, rate = max(_amount, 1e-3), last = floor(t * rate) - float(i), age = t - last / rate, u; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); st = vec2(0.0); fade = 0.0; n0 = mod(last, 8192.0); float life = mix(_start_lifetime_x, _start_lifetime_y, r(7.0)); if (age >= life || (_prewarm < 0.5 && last < 0.0)) return;
  u = age / life; float e = 0.1 + 0.3 * clamp(_spread, 0.0, 1.0), u2 = u * u, u3 = u2 * u, size = mix(_start_size_x, _start_size_y, r(8.0)) * 10.0 * max(0.0, 0.22 * (u3 - 2.0 * u2 + u) + e * (3.0 * u2 - 2.0 * u3) + 0.72 * (u3 - u2)), wet = min(life * size, age), k = (float(g) + q.x) / _Parts, a = age - wet * k; vec2 p = along(a), d = along(a + 0.02) - along(a - 0.02); d = length(d) > 1e-5 ? normalize(d) : vec2(0.0, -1.0); p += vec2(-d.y, d.x) * (q.y - 0.5) * size; st = vec2(k, q.y); fade = min(1.0, 2.0 - 2.0 * u); gl_Position = vec4(p / _View.xy * 2.0, 0.0, 1.0); }`,
    // A long bead of water lying in the ribbon, a little crooked: which way its surface leans.
    f: `in vec2 st; in float fade; float bead(vec2 p) { float c = 0.42 + 0.24 * smooth01((0.62 - p.y) / 0.5), w = 0.2, b = smooth01(p.y / 0.3) * smooth01((1.0 - p.y) / 0.28), x = (p.x - c) / w; return exp(-x * x * 1.3) * b; } void main() { float e = 0.02, h = bead(st); vec2 n = vec2(h - bead(st + vec2(e, 0.0)), h - bead(st + vec2(0.0, e))) / e * -0.17; n = clamp(n, -0.7, 0.7); outColor = vec4(floor((n * fade * 0.5 + 0.5) * 255.0 + 0.5) / 255.0, length(n), 1.0); }` },
};
{ // the same code as in the effect itself, for its strip or its cell alone
  const rain = WATERS['nvRaindropPro']!, a = rain.indexOf('float rand(float n)'), b = rain.indexOf('/* a thin run of water'), c = rain.indexOf('float streaks(vec2 at)');
  SHAPES3['streaks']!.f = 'in vec2 st; flat in vec2 how; ' + rain.slice(a, rain.indexOf('float rand3(', a)) + rain.slice(b, c) + 'void main() { outColor = vec4(streak(st, how.x) * how.y); }';
  WATERS['nvRaindropProFast'] = (rain.slice(0, b) + rain.slice(rain.indexOf('vec4 glass(', c))).replace('uniform sampler2D _Trail;', 'uniform sampler2D _Trail, _Streaks;').replace('float a = streaks(uv);', '').replace('NOTHING', 'float a = _enable_trail2 > 0.5 ? texture(_Streaks, uv).r : 0.0; vec2 leans = vec2(dFdx(a), dFdy(a)); if (push == vec2(0.0) && t.a < 0.95 && a <= 0.003 && _blur <= 0.0) { o = texture(_MainTex, uv); return; }').replace('g = vec2(dFdx(a), dFdy(a)) * e', 'g = leans * e');
  WATERS['nvRaindropPro'] = rain.replace('NOTHING', '');
}
const TOP = '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D; const float PI2 = 6.2831853; float smooth01(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }\n';
for (const s of Object.values(SHAPES3)) { if (s.v) s.v = TOP + s.v; s.f = TOP + 'out vec4 outColor;\n' + s.f.replace('vec3 perm(vec3 x) { return x; }', ''); }

/** How the water of Water Caustics 3 stands at a time: numbers for 'bend' and 'light'. */
export function lightWater(v: Record<string, unknown>, time: number): { values: Record<string, number | number[]>; cells: number; etas: number[] } {
  const n = (k: string): number => Number(v['_' + k] ?? 0), rad = Math.PI / 180, t = time * n('speed'), dens = Math.max(n('density'), 0.01), way = (deg: number) => [Math.sin((deg - 180) * rad), Math.cos((deg - 180) * rad)] as const, part = (x: number) => x - Math.floor(x), flow = way(n('flow_direction'));
  const wave = (k: string, i: number) => { const x = n(k + 'density') * dens, d = way(n(k + 'direction')), sp = n(k + 'speed'), turn = 2 * Math.PI * part((n(k + 'turbulence') * t) / (200 * Math.PI)); return { at: [x, (n(k + 'height') * n('height') * 0.5) / (x * x), i, n(k + 'enable') > 0.5 ? 1 : 0], shift: [part(-(flow[0] * n('flow_speed') * t + (d[0] * sp * t) / dens)), part(-(flow[1] * n('flow_speed') * t + (d[1] * sp * t) / dens))], way: [Math.cos(turn), Math.sin(turn)] }; };
  const a = wave('wave1_', 0), b = wave('wave2_', 1), lean = Math.min(n('amplitude') * 90, 89.4) * rad, sun = way(n('light_direction')), style = Math.min(2, Math.max(0, n('style'))), eta = 1 / Math.max(n('refraction'), 0.05), ca = 1 + n('chromaticaberration');
  const cells = [64, 96, 128, 160, 256, 320, 512][Math.min(6, Math.max(0, Math.round(n('resolution'))))]!;
  return { cells, etas: ca > 1.0001 ? [eta * ca, eta, eta / ca] : [eta], values: { _Wave1: a.at, _Wave2: b.at, _Shift: [...a.shift, ...b.shift], _Way: [...a.way, ...b.way], _Sun: [sun[0] * Math.sin(lean), sun[1] * Math.sin(lean), Math.cos(lean), 0], _Cells: cells, _Style: style, _Power: n('brightness') * [1, 1.3, 1.3][style]! * 0.1, _Gamma: n('contrast') * [1, 1.25, 1.02][style]!, _clamp: n('clamp') } };
}

// ---------------------------------------------------------------- our own pictures
const random = (seed: number) => { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export const ICE = 512;
/** Crinkled ice, repeating: many thin creases (r), slow clouds (g). */
export function ice(): Uint8Array {
  const N = ICE, next = random(77), r = new Float32Array(N * N), g = new Float32Array(N * N), at = (x: number, y: number) => (((y % N) + N) % N) * N + (((x % N) + N) % N);
  const crease = (f: Float32Array, x: number, y: number, a: number, len: number, w: number, v: number, bend: number) => { for (let k = 0; k < len; k++) { x += Math.cos(a); y += Math.sin(a); a += bend * (next() - 0.5); const e = v * Math.sin((Math.PI * k) / len), n = Math.ceil(w * 2); for (let j = -n; j <= n; j++) { const i = at(Math.round(x - Math.sin(a) * j), Math.round(y + Math.cos(a) * j)); f[i]! += e * Math.exp(-((j / w) ** 2)); } } };
  for (let i = 0; i < 2600; i++) crease(r, next() * N, next() * N, next() * 7, 14 + 60 * next(), 1 + next() * 1.4, (next() - 0.45) * 0.7, 0.35);
  for (let o = 2; o <= 32; o *= 2) { const c = Array.from({ length: o * o }, next); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = (x / N) * o, v = (y / N) * o, i = Math.floor(u), j = Math.floor(v), s = (t: number) => t * t * (3 - 2 * t), q = (a: number, d: number) => c[(d % o) * o + (a % o)]!, fx = s(u - i), fy = s(v - j); g[y * N + x]! += ((q(i, j) * (1 - fx) + q(i + 1, j) * fx) * (1 - fy) + (q(i, j + 1) * (1 - fx) + q(i + 1, j + 1) * fx) * fy) / Math.sqrt(o); } }
  const out = new Uint8Array(N * N * 4), put = (f: Float32Array, ch: number, spread: number, mid: number) => { let m = 0, d = 0; for (const v of f) m += v; m /= f.length; for (const v of f) d += (v - m) ** 2; d = Math.sqrt(d / f.length); for (let i = 0; i < f.length; i++) out[i * 4 + ch] = Math.max(0, Math.min(255, (mid + ((f[i]! - m) / d) * spread) * 255)); };
  put(r, 0, 0.16, 0.5); put(g, 1, 0.16, 0.5);
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return out;
}
export const FROST_W = 512, FROST_H = 384;
/** Where frost grows first (bright) and last (dark), one kind per channel: from above, blades from a frame, ferns round an
 *  opening, ferns round a heart. */
export function frost(): Uint8Array {
  const W = FROST_W, H = FROST_H, out = new Uint8Array(W * H * 4), fit = (v: number) => Math.max(0, Math.min(1, v)), soft = (v: number) => { v = fit(v); return v * v * (3 - 2 * v); };
  const cloud = (seed: number) => { const next = random(seed), g = [6, 13, 27, 55].map(n => ({ n, v: Array.from({ length: (n + 2) * (n + 2) }, next) })); return (x: number, y: number) => { let s = 0, w = 0; g.forEach(({ n, v }, k) => { const X = x * n, Y = y * n, i = Math.floor(X), j = Math.floor(Y), a = soft(X - i), b = soft(Y - j), q = (c: number, d: number) => v[d * (n + 2) + c]!, m = 1 / (k + 1.4); s += m * ((q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b); w += m; }); return s / w; }; };
  const far: ((x: number, y: number) => number)[] = [(_x, y) => y * 0.5 - 0.35, (x, y) => (Math.abs(x) ** 3 + Math.abs(y) ** 3) ** (1 / 3) - 0.62, (x, y) => Math.hypot(x * 0.95, y * 1.08) - 0.78, (x, y) => { const h = Math.abs(x) * 0.98; return Math.hypot(h, y * 1.02 - 0.02 - 0.42 * Math.sqrt(h) + 0.12) - 0.66; }];
  far.forEach((d, n) => {
    const next = random(300 + n * 17), m = new Float32Array(W * H), fog = cloud(40 + n), qx = (x: number) => ((x + 0.5) / W) * 2 - 1, qy = (y: number) => ((y + 0.5) / H) * 2 - 1, put = (x: number, y: number, v: number) => { const i = Math.round(x), j = Math.round(y); if (i >= 0 && j >= 0 && i < W && j < H && v > m[j * W + i]!) m[j * W + i] = v; };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const f = fog(x / W, y / H) - 0.5, e = d(qx(x), qy(y)); m[y * W + x] = n === 0 ? fit(0.72 + e * 0.8 + f * 0.8) : 0.1 + 0.62 * soft((e + 0.02 + f * 0.5) / 0.42); }
    const line = (x: number, y: number, a: number, len: number, v: number, w: number, bend: number) => { const at: [number, number, number][] = []; for (let k = 0; k < len; k += 0.8) { x += Math.cos(a) * 0.8; y += Math.sin(a) * 0.8; a += bend * (next() - 0.5); const t = k / len, z = v * (1 - 0.45 * t), r = w * (1 - t); put(x, y, z); if (r > 0.5) { put(x + 1, y, z * 0.92); put(x, y + 1, z * 0.92); } if (r > 1.2) { put(x - 1, y, z * 0.86); put(x, y - 1, z * 0.86); } at.push([x, y, a]); } return at; };
    const fern = (x: number, y: number, a: number, len: number, v: number) => { const stem = line(x, y, a, len, v, 1.8, 0.09), side = 0.55 + next() * 0.35; stem.forEach(([X, Y, A], k) => { if (k % 5 !== 2) return; const l = len * 0.34 * Math.sin(Math.PI * (0.12 + (0.86 * k) / stem.length)) * (0.6 + 0.7 * next()); line(X, Y, A + side, l, v * 0.92, 0.9, 0.12); line(X, Y, A - side, l, v * 0.92, 0.9, 0.12); }); };
    const blade = (x: number, y: number, a: number, len: number, v: number, w: number) => { const c = Math.cos(a), s = Math.sin(a); for (let k = 0; k < len; k += 0.7) { const r = w * (1 - k / len); for (let j = 0; j < r; j += 0.7) put(x + c * k - s * j, y + s * k + c * j, v * (1 - 0.5 * (j / w)) * (1 - (0.35 * k) / len)); } };
    for (let i = 0; i < (n === 0 ? 900 : n === 1 ? 700 : 1300); i++) {
      const x = next() * W, y = next() * H, X = qx(x), Y = qy(y), e = d(X, Y), h = 0.02; if (n === 0) { const v = fit(0.68 + e * 0.75 + (next() - 0.5) * 0.5); if (v > 0.12) fern(x, y, next() * 7, 10 + 34 * next(), v * 0.95); continue; }
      if (e < -0.02 && next() > 0.02) continue;
      const a = Math.atan2(-(d(X, Y + h) - e) / H, -(d(X + h, Y) - e) / W) + (next() - 0.5) * (n === 1 ? 1.5 : 1.25), v = fit(0.45 + e * 1.1 + 0.35 * next());
      if (n === 1) blade(x, y, a, 18 + 75 * next(), v, 4 + 18 * next()); else fern(x, y, a, (n === 2 ? 26 : 16) + (n === 2 ? 62 : 38) * next(), v);
    }
    if (n === 2) for (const [x, y, s] of [[0.69, 0.42, 17], [0.75, 0.67, 11], [0.6, 0.55, 5]] as const) for (let k = 0; k < 6; k++) fern(x * W, y * H, (k * Math.PI) / 3 + 0.2, s, 0.5);
    for (let i = 0; i < W * H; i++) out[i * 4 + n] = fit(m[i]!) * 255;
  });
  return out;
}
export const CRACK_W = 768 * 3, CRACK_H = 512;
/** Three broken panes: hit in the middle, long cracks across, a fan from the left edge. */
export function cracks(): Uint8Array {
  const W = 768, H = CRACK_H, out = new Uint8Array(CRACK_W * H * 4), full = Math.PI * 2;
  const panes = [{ x: 0.5, y: 0.57, from: 0, all: full, rays: 19, near: 0.1, webs: 2.6, seed: 8, bend: 0.55, dust: 0, bold: 1, chips: 0 }, { x: -0.12, y: 0.66, from: -1.15, all: 2.1, rays: 7, near: 0.3, webs: 1.1, seed: 21, bend: 0.55, dust: 0, bold: 1.5, chips: 260 }, { x: -0.01, y: 0.38, from: -1.35, all: 2.75, rays: 15, near: 0.05, webs: 0.8, seed: 33, bend: 0.4, dust: 900, bold: 1.25, chips: 60 }];
  panes.forEach((p, n) => {
    const next = random(p.seed), lit = new Float32Array(W * H), wrapAll = p.all === full;
    const cuts = Array.from({ length: p.rays }, (_, i) => p.from + ((i + 0.05 + 0.9 * next()) / p.rays) * p.all).map(a => ({ a, b: (next() - 0.5) * p.bend, c: (next() - 0.5) * (wrapAll ? 0.3 : 0.1), f: 4 + 9 * next(), w: 0.45 + 0.75 * next(), v: 0.55 + 0.45 * next(), to: next() < 0.6 ? 9 : p.near * (2 + 5 * next()) }));
    const angle = (q: (typeof cuts)[0], r: number) => q.a + q.b * r + q.c * Math.sin(r * q.f + q.a * 9) * Math.min(1, r * 4), point = (q: (typeof cuts)[0], r: number): [number, number] => [p.x + Math.cos(angle(q, r)) * r, p.y + Math.sin(angle(q, r)) * r * 1.5];
    const spot = (x: number, y: number, w: number, v: number) => { const X = x * W, Y = y * H, m = Math.ceil(w * 2.2); for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) { const a = Math.floor(X) + i, b = Math.floor(Y) + j; if (a < 0 || b < 0 || a >= W || b >= H) continue; const d = Math.hypot(a + 0.5 - X, b + 0.5 - Y) / w, k = b * W + a; lit[k] = Math.max(lit[k]!, v * Math.exp(-d * d)); } };
    // a broken edge: brightness and thickness jump about along it, with small splinters
    const edge = (at: (t: number) => [number, number], px: number, w: number, v: number, fade: (t: number) => number) => { let k = 0.8, j = 0; for (let i = 0; i <= px; i++) { const t = i / px; if (next() < 0.06) k = 0.35 + 0.65 * next(); if (next() < 0.08) j = (next() - 0.5) * 1.3; const [x, y] = at(t), f = fade(t); spot(x + (j / W) * f, y + (j / H) * f, Math.max(0.45, w * f * (0.6 + 0.6 * k)), v * k * (0.35 + 0.65 * f)); } };
    for (const q of cuts) edge(t => point(q, t * Math.min(1.2, q.to)), Math.min(1.2, q.to) * W, q.w * 1.9 * p.bold, q.v, t => { const r = t * Math.min(1.2, q.to); return (0.45 + 0.75 * Math.exp(-r / (p.near * 1.5))) * (q.to < 9 ? Math.min(1, (1 - t) * 3) : 1); });
    const webs = cuts.map((_, i) => { const m = Math.floor(p.webs * next() * 1.6 + 0.2), last = i === cuts.length - 1 && !wrapAll; return last ? [] : Array.from({ length: m }, () => { const r = p.near * (0.3 + 1.7 * next()) * (next() < 0.16 ? 2.2 : 1); return [r, r * (0.7 + 0.6 * next())] as const; }).sort((a, b) => a[0] - b[0]); });
    webs.forEach((list, i) => { const a = cuts[i]!, b = cuts[(i + 1) % cuts.length]!; for (const [u, v] of list) { const A = point(a, u), B = point(b, v), l = Math.hypot((A[0] - B[0]) * W, (A[1] - B[1]) * H); if (l < W * 0.35) edge(t => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t], Math.max(2, l), 1.9, 0.95, () => 0.9); } });
    for (let i = 0; i < 170; i++) { const a = p.from + next() * p.all, r = p.near * 0.75 * next() ** 1.5, t = a + (next() - 0.5) * 2.2, l = 5 + 26 * next(), x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r * 1.5; edge(k => [x + (Math.cos(t) * l * k) / W, y + (Math.sin(t) * l * k) / H], l, 0.8 + 2 * next(), 0.55 + 0.45 * next(), k => Math.sin(Math.PI * (0.1 + 0.85 * k))); }
    // glass splintered off along the cracks, and flakes lying loose
    for (let i = 0; i < p.chips; i++) { const q = cuts[Math.floor(next() * cuts.length)]!, r = 0.15 + 0.9 * ((Math.floor(next() * 6) + 0.35 * next()) / 6), [x, y] = point(q, r), a = angle(q, r) + (next() - 0.5) * 0.22, l = 14 + 60 * next() ** 2; edge(k => [x + (Math.cos(a) * l * k) / W, y + (Math.sin(a) * l * k) / H], l, 0.6 + 1.3 * next(), 0.4 + 0.6 * next(), k => Math.sin(Math.PI * k)); }
    if (p.dust) for (const [x, y, l, w] of [[0.05, 0.9, 60, 26], [0.36, 0.78, 46, 7], [0.29, 0.91, 40, 12], [0.86, 0.27, 38, 5]] as const) for (let k = 0; k < l * w * 0.35; k++) { const t = next(), u = (next() - 0.5) * w * Math.sin(Math.PI * t); spot(x + (t * l + u) / W, y + (t * l * -0.5 + u) / H, 0.6 + next(), 0.35 + 0.6 * next()); }
    for (let i = 0; i < p.dust; i++) spot(next(), next(), 0.5 + 0.5 * next(), 0.15 + 0.35 * next());
    const tone = new Map<string, [number, number]>();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const X = (x + 0.5) / W, Y = (y + 0.5) / H, dx = X - p.x, dy = (Y - p.y) / 1.5, r = Math.hypot(dx, dy) + 1e-5, a = Math.atan2(dy, dx); let s = cuts.length - 1, best = 99, k = 0;
      cuts.forEach((q, i) => { let d = a - angle(q, r); if (wrapAll) d = (((d % full) + full) % full); if (d >= 0 && d < best) { best = d; s = i; } });
      const A = cuts[s]!, B = cuts[(s + 1) % cuts.length]!; for (const [u, v] of webs[s]!) { const P = point(A, u), Q = point(B, v), side = (Q[0] - P[0]) * (Y - P[1]) - (Q[1] - P[1]) * (X - P[0]), core = (Q[0] - P[0]) * (p.y - P[1]) - (Q[1] - P[1]) * (p.x - P[0]); if (side * core < 0) k++; }
      const id = s + ':' + k; let c = tone.get(id); if (!c) { const m = A.a + p.all / p.rays / 2, z = 0.13 + 0.14 * next(); tone.set(id, (c = [0.52 + Math.cos(m) * z + (next() - 0.5) * 0.2, 0.48 + Math.sin(m) * z + (next() - 0.5) * 0.2])); }
      const i = (y * CRACK_W + n * W + x) * 4; out[i] = c[0] * 255; out[i + 1] = c[1] * 255; out[i + 2] = Math.min(255, lit[y * W + x]! * 255); out[i + 3] = 255;
    }
  });
  return out;
}
