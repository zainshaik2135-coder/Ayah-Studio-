// Nature effects (and the plain glitch) drawn by our own shaders, made to look and move like Node Video's with the same
// settings. Studied by measuring theirs (Tools/effects/NODE-NATURE-NOTES.md); checked side by side with
// Tools/effects/node-fx/compare_web.py. They replace the first guesses of the same name in generated/shaders.json.
// In: _T seconds, _Size canvas px (1080 px short edge), settings by name (`_x _y _z` for vectors, `_rgb` for colours).
// Light adds up in linear light, as in Node: src() gives linear, done() takes it.
export const HEAD = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D _MainTex, _NoiseTex, _RainTex; uniform float _T, _Linear, _Aspect; uniform vec4 _Size;
in vec2 vs_TEXCOORD0; out vec4 o;
#define uv vs_TEXCOORD0
#define TAU 6.28318531
/* sRGB there and back: polynomials instead of pow (slow on phones), within 0.005 of one 8-bit step */
vec3 toLin(vec3 c) { vec3 q = sqrt(max(c, 0.0) + 0.055); return mix(c / 12.92, ((((((-0.03011164 * q + 0.70669764) * q + 0.28053623) * q - 0.10269313) * q + 0.029700587) * q - 0.0050931545) * q + 0.00037898318), step(0.04045, c)); }
vec3 toGam(vec3 c) { vec3 q = sqrt(sqrt(max(c, 0.0))); return mix(c * 12.92, (((((-0.06813984 * q + 0.28951046) * q - 0.57745689) * q + 1.2553904) * q + 0.16202979) * q - 0.061340548), step(0.0031308, c)); }
vec4 src(vec2 p) { vec4 c = texture(_MainTex, p); if (_Linear < 0.5) c.rgb = toLin(c.rgb); return c; }
void done(vec4 c) { c = max(c, 0.0); if (_Linear < 0.5) c.rgb = toGam(min(c.rgb, 1.0)); o = vec4(c.rgb, min(c.a, 1.0)); }
/* light laid on the picture; on see-through text it brings its own cover */
void glow(vec4 s, vec3 l) { done(vec4(s.rgb + l, _Linear < 0.5 ? 1.0 : max(s.a, max(l.r, max(l.g, l.b))))); }
float rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec2 turn(vec2 p, float a) { float s = sin(a), c = cos(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
/* a point pushed out of the picture comes back mirrored */
vec2 mirrored(vec2 p) { p = (p - 0.5) * 1.01 + 0.5; p = mix(p, 1.0 - fract(p), step(1.0, p)); p = abs(p); return (p - 0.5) / 1.01 + 0.5; }
float smooth01(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
`;
const VALUE_NOISE = `
float valueNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rnd(i), rnd(i + vec2(1, 0)), f.x), mix(rnd(i + vec2(0, 1)), rnd(i + 1.0), f.x), f.y); }`;

export const NATURE: Record<string, string> = {
  // Two sheets of the same white noise slide over each other; only where both are bright a flake lights up.
  nvSnow: `uniform float _amount, _size, _direction, _intensity, _speed, _flicker; uniform vec4 _color_rgb;
void main() {
  vec2 view = _Aspect > 1.0 ? vec2(1.0, 1.0 / _Aspect) : vec2(_Aspect, 1.0);
  vec2 p = turn(uv * view - 0.5, radians(_direction)) / (_size * 9.5 + 0.5) + 0.5;
  float t = _T * _speed, twinkle = _T * _flicker * 0.002, sway = sin(t * 0.1);
  vec2 a = vec2(p.x - sway * 0.5, p.y + t * 0.1) * 0.6 - t * 0.003, b = vec2(p.x + sway / 9.0, p.y + t / 14.0) * 0.9 + twinkle;
  float both = texture(_NoiseTex, a).r * texture(_NoiseTex, b).b;
  glow(src(uv), _color_rgb.rgb * pow(both, 50.0 - 49.0 * _amount) * _intensity * 18.0);
}`,
  // Points that wander on their own small circles, each a 1/distance light sharpened by the glow setting.
  nvFireFlies: `uniform float _flash, _amount, _size, _size_randomness, _offset_x, _offset_y, _speed, _amplitude, _frequency, _scale_x, _scale_y, _glow, _seed; uniform vec4 _color_rgb;
float pick(float k) { return fract(sin(k) * (43758.5453 + _seed)); }
void main() {
  vec2 q = (uv * 2.0 - 1.0) / max(vec2(_scale_x, _scale_y), 1e-3), rim = clamp(abs(q), 0.8, 1.0) * 5.0 - 4.0;
  float reach = (1.0 - max(rim.x, rim.y)) * _size * 0.0005, sum = 0.0;
  q.y /= _Aspect;
  int n = int(ceil(_amount * 10.0));
  for (int i = 0; i < 300; i++) {
    if (i >= n) break;
    float k = float(i), a = pick(k), b = pick(k * 1.3), c = pick(k * 4.0);
    vec2 drift = vec2(-_offset_x, -_offset_y) / floor(k * 0.1 + 5.0) * 2.0;
    vec2 at = (vec2(a, b) * 13.0 + vec2(cos(a * _T * _speed + a), sin(b * _T * _speed + b)) * _amplitude - drift) * 0.5;
    at = sign(at) * fract(abs(at)) * 2.0 - 1.0;
    float pulse = sin(_T * _frequency * 10.0 + k) + 1.0, on = 1.0;
    if (_flash > 0.5) { float h = fract((k + _T) * 0.1031); h *= h + 33.33; on = fract(2.0 * h * h); }
    sum += pow(max(reach / max(length(q - at), 1e-6) * pulse, 1e-9), 1.0 / max(_glow, 0.01)) * on * min(1.0, max(1.0 - _size_randomness, c));
  }
  glow(src(uv), toLin(_color_rgb.rgb) * sum);
}`,
  // Layers of a grid with one star per cell, coming nearer; neighbours close enough are joined by a line. The moon is a disc.
  nvStarChain: VALUE_NOISE + `uniform float _amount, _size, _line, _offset, _speed, _flicker, _enable_moon, _position_x, _position_y, _radius, _glow; uniform vec4 _color_rgb, _color2_rgb;
float cellRnd(vec2 p) { vec3 a = fract(p.xyx * vec3(213.897, 653.453, 253.098)); a += dot(a, a.yzx + 79.76); return fract((a.x + a.y) * a.z); }
vec2 star(vec2 cell, float clock) { float h = cellRnd(cell); vec2 v = fract(h * vec2(10.0, 100.0)) * (clock + h); return vec2(sin(v.x), cos(v.y)) * 0.4; }
float stroke(vec2 p, vec2 a, vec2 b, float w) { vec2 d = b - a; return smooth01(1.0 - length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)) / w); }
void main() {
  vec2 p = (uv - 0.5) * vec2(_Aspect, 1.0);
  float clock = _T * _speed + 10.0, thin = 6.0 / _Size.y, bond = 0.5 - abs(_line * 0.5), fade = smooth01((0.9 - 2.0 * bond) / 0.3), big = smooth01((_size * 0.5 - 0.05) / 0.55), all = 0.0;
  for (int l = 0; l < 20; l++) {
    float z = float(l) / _amount;
    if (z >= 1.0) break;
    float near = smooth01(z / 0.6) * smooth01((1.0 - z) / 0.2);
    vec2 q = p * mix(15.0, 1.0, z) + vec2(0.0, _offset * 2.0), cell = floor(q) + z, f = fract(q) - 0.5, s[9];
    for (int k = 0; k < 9; k++) { vec2 n = vec2(k % 3 - 1, k / 3 - 1); s[k] = n + star(cell + n, clock); }
    float lines = 0.0, stars = 0.0;
    for (int k = 0; k < 9; k++) {
      if (k != 4) lines += stroke(f, s[4], s[k], thin) * smooth01(1.5 - bond - length(s[4] - s[k])) * fade;
      vec2 d = f - s[k]; float r2 = max(dot(d, d), 1e-6), beat = sin((fract(s[k].x) + fract(s[k].y) + clock) * 5.0) * 0.4 + 0.6;
      stars += 0.004 / r2 * smooth01((1.0 - sqrt(r2)) / 0.3) * pow(beat, _flicker * 10.0);
    }
    for (int k = 0; k < 4; k++) lines += stroke(f, s[k == 0 || k == 1 ? 1 : 7], s[k % 2 == 0 ? 3 : 5], thin) * smooth01(1.5 - bond - length(s[k < 2 ? 1 : 7] - s[k % 2 == 0 ? 3 : 5])) * fade;
    all += (lines + stars * big) * near;
  }
  vec3 light = _color_rgb.rgb * all * 0.2;
  if (_enable_moon > 0.5) { // a mottled ball with a halo that falls off fast
    vec2 m = p - vec2(_position_x, _position_y); float R = _radius * 0.7, d = max(length(m), 1e-3), disc = smooth01((R - d + 0.002) / 0.004), spots = 0.0;
    if (d < R) { vec2 q = m * 5.0 / sqrt(max(1.0 - d * d / ((R + 0.015) * (R + 0.015)), 0.02)); float k = 1.0; for (int i = 0; i < 4; i++) { spots += (valueNoise(q * k * 1.7 + float(i) * 9.0) - 0.5) * 1.6 / k; k *= 2.0; } }
    light += _color2_rgb.rgb * (mix(_glow * 0.0007 / (d * d * d), 0.4, disc) + disc * (0.5 + spots * 0.27));
  }
  glow(src(uv), min(light, 1.0));
}`,
  // Rings of flame around a centre: colour divided by folded noise, so it burns white where the noise is thin.
  nvFire: `uniform float _center_x, _center_y, _ring, _scale_x, _scale_y, _intensity, _blend, _distort, _speed, _invert; uniform vec4 _color_rgb;
float folds(vec2 p) { float s = 0.0, w = 0.5; for (int i = 0; i < 5; i++) { s += abs(texture(_NoiseTex, p * 0.01).r - 0.5) * 2.0 * w; w *= 0.5; p *= 2.0; } return s; }
void main() {
  vec2 c = vec2(_center_x, _center_y), p = (uv - c) * vec2(_Aspect, 1.0), q = p * vec2(_scale_x, _scale_y) * 4.0;
  float t = _T * _speed;
  vec2 bent = q + (vec2(folds(q * 0.7 - t * 1.6), folds(q * 0.7 + t * 1.7)) - 0.5) * 0.76;
  float n = folds(turn(bent, t * 0.72));
  float r = sqrt(length(q / exp2(-fract(_ring) * 4.53235626))), ring = log2(max(r, 1e-6)) * 0.441271186;
  ring = abs(sign(ring) * fract(abs(ring)) * TAU - 3.14) / max(_intensity, 1e-3);
  vec3 fire = min(_color_rgb.rgb / max(pow(ring + 0.1, 0.9) * n, 1e-4), 12.0);
  float d = length(p), edge = d > 1.0 ? max(0.0, 1.0 - (d - 1.0) * 10.0) : 1.0;
  fire *= edge; fire = fire * (fire * (fire * 0.305306 + 0.682171) + 0.012523); // Node's colour curve, let run past 1: the hard white core
  vec4 s = src(uv); vec3 back = src(uv + n * _distort * 0.1 * (1.0 - _blend)).rgb;
  done(vec4(_invert > 0.5 ? (_blend - fire) * back : back * _blend + fire * (1.0 - _blend), s.a));
}`,
  // Falling streaks in five depths, a brightening that wanders across, and splashes that sit on the picture's edges.
  nvRainy: `uniform float _intensity, _distortion, _scale, _direction, _speed, _flash, _drops, _blend;
void main() {
  float t = _T * _speed, power = _intensity * 0.25; vec2 p = uv * _scale;
  p = vec2((p.x + _direction * p.y) * 3.0 + 0.1, p.y * 3.0 + t * 0.8);
  float rain = 0.3 * texture(_RainTex, p).r;
  p = vec2(p.x * 0.65 + 0.1, p.y * 0.65 + t);       rain += 0.5 * texture(_RainTex, p).r;
  p = vec2(p.x * 0.65 + 0.1, p.y * 0.65 + t * 1.2); rain += 0.7 * texture(_RainTex, p).r;
  p = vec2(p.x * 0.5 + 0.1, p.y * 0.5 + t * 1.2);   rain += 0.9 * texture(_RainTex, p).r;
  p = vec2(p.x * 0.4 + 0.1, p.y * 0.4 + t * 1.2);   rain += 0.9 * texture(_RainTex, p).r;
  rain *= power;
  vec4 s = src(uv), c = mix(s, src(uv + rain * _distortion) + rain, _blend);
  c += 2.0 * _flash * power * texture(_RainTex, vec2(uv.x * 0.001 + t * 0.2, t * 0.01)).g;
  float step32 = floor(t * 32.0);
  vec2 at = vec2(uv.x * 2.0 + step32 / 16.0 - t * _direction * 0.55, uv.y + step32 / 18.0 + t * 0.15), px = 3.0 / _Size.xy;
  vec4 e0 = src(uv + px), e1 = src(uv + px * vec2(1, -1)), e2 = src(uv + px * vec2(-1, 1));
  c += _drops * texture(_RainTex, at).b * length((abs(e0 - e1) + abs(e0 - e2)) * 0.5);
  c = mix(s, c, _blend); done(vec4(c.rgb, s.a));
}`,
  // Hot air: two layers of rough noise drift along the direction and push the picture sideways and up.
  nvHeatWave: VALUE_NOISE + `uniform float _direction, _speed, _offset_x, _offset_y, _scale, _amplitude, _frequency, _octaves, _keep_edge, _form;
float rough(vec2 p) { float s = 0.0, w = 0.5; for (int i = 0; i < 10; i++) { if (i >= int(_octaves)) break; s += w * valueNoise(p); p = p * 2.0 + vec2(-_offset_x, _offset_y); w *= _frequency; } return s; }
void main() {
  vec2 view = _Aspect > 1.0 ? vec2(1.0, 1.0 / _Aspect) : vec2(_Aspect, 1.0); float a = radians(_direction - 90.0);
  vec2 p = uv * view - _T * _speed * vec2(-sin(a), cos(a)).xy;
  /* Even, measured from the user's reference video: one swing in 2.95 s at speed 0.5, a wave as long as 3.43 short sides */
  vec2 push = _form > 0.5 ? vec2(0.0, min(_Aspect, 1.0) * sin(TAU * (_T * _speed * 0.678 + uv.x * max(_Aspect, 1.0) * _scale / 3.43))) : vec2(rough((p - 0.5) * _scale * 3.0 + 0.5), rough((p + vec2(24.8, 12.4)) * _scale * 3.0 + 0.5)) - 0.5, to = uv + push * _amplitude;
  done(src(_keep_edge > 0.5 ? mirrored(to) : to));
}`,
  // Water: noise bent by more noise; the picture slides along the diagonal with it.
  nvWater: `uniform float _direction, _amplitude, _speed, _keep_edge, _octaves, _frequency, _amp_mult;
float h(vec2 p) { return fract(sin(dot(p, vec2(17.1, 311.7))) * 4358.5453) * 2.0 - 1.0; }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y); }
void main() {
  float a = radians(_direction + 90.0), t = _T * _speed, sum = 0.0; vec2 p = uv * vec2(_Aspect, 1.0) + t * vec2(-sin(a), cos(a));
  float whole = ceil(_octaves - 1e-4), part = fract(_octaves);
  for (int i = 0; i < 16; i++) { if (float(i) >= whole) break; sum += noise(p + vec2(noise(p), noise(p + t + 0.33))) * pow(_frequency, -_amp_mult * float(i)); p *= _frequency; }
  if (part > 0.0) sum += part * noise(p) * pow(_frequency, -_amp_mult * whole);
  vec2 to = uv + sum * _amplitude * 0.04; done(src(_keep_edge > 0.5 ? mirrored(to) : to));
}`,
  // Six-armed flakes and soft round ones, one per grid cell, in five depths that come nearer.
  nvSnowFlake: `uniform float _direction_x, _direction_y, _direction_z, _speed, _rotation_over_lifetime, _amount, _size, _depth, _opacity, _evolution, _feather, _noise_scale, _flake_shape_adjust1_x, _flake_shape_adjust1_y, _flake_shape_adjust2_x, _flake_shape_adjust2_y, _flake_thickness, _turbulence, _scale, _gravity; uniform vec4 _color_rgb;
float hash(float x) { return fract(sin(fract(x * 46.435894) * TAU) * 94.3286209); }
float arm(vec2 p, vec2 b, float w) { return smooth01(2.0 - length(p - b * clamp(dot(p, b) / dot(b, b), 0.0, 1.0)) / w); }
void main() {
  vec2 p = (uv - 0.5) * max(vec2(_Aspect, 1.0 / _Aspect), 1.0); float t = _T * _speed + _evolution, all = 0.0, w = _flake_thickness * 0.05, life = t * 2.5 + 100.0, go = 2.0 * ((sin(t * 0.5) * 0.5 + 0.5) * 0.2 - t * 0.25);
  for (int l = 0; l < 5; l++) {
    float k = float(l) * 0.2, z = fract(k - go * _direction_z * 0.1);
    vec2 q = (p * z * 10.0 + k * 172.5 + go * vec2(_direction_x, _direction_y)) / max(_scale, 0.01);
    float col = floor(q.x), fall = hash(col * 164.36 + 0.5) - _gravity - 0.5; q.y += life * fall;
    vec2 cell = floor(q); if (hash(fract(cell.y * 534.36 * (k + 1.0))) > _amount * 0.5) continue; // the rows repeat every 25: that is how thinly Node sows them
    float a = hash(cell.x * 0.7313 + cell.y * 0.377), b = hash(a * 3.17 + cell.y * 0.113), c = hash(b * 5.31 + a), beat = sin(mod(life * (a + 0.01), 3.14)) * 0.5 + 0.5, r = max(_size * (beat * 0.5 + 0.5), 0.01);
    vec2 sway = sin(life * _turbulence * vec2(b, a)) * (1.0 - r) * 0.5, f = (fract(q) - 0.5 - sway) / r;
    if (dot(f, f) > 1.0) continue;
    float spin = sway.x * 31.4159 * _rotation_over_lifetime, tilt = cos(sway.y * 31.4159 * _rotation_over_lifetime), v = 0.0;
    f = turn(f, spin); f.x /= max(abs(tilt), 0.25);
    if (b >= _feather) {
      float ang = mod(atan(f.y, f.x) + 0.5235988, 1.0471976) - 0.5235988; vec2 g = length(f) * vec2(cos(ang), abs(sin(ang)));
      v = arm(g, vec2(0.5, 0.0), w);
      for (int j = 0; j < 4; j++) { float at = (j == 0 ? _flake_shape_adjust1_x : j == 1 ? _flake_shape_adjust1_y : j == 2 ? _flake_shape_adjust2_x : _flake_shape_adjust2_y) * 0.5; v = max(v, arm(g - vec2(at, 0.0), vec2(0.5, 0.8660254) * 0.32 * (0.62 - at) * 1.6 * (0.7 + 0.6 * c), w)); }
    } else { float grain = texture(_NoiseTex, f / max(_noise_scale * 100.0, 1.0)).r; v = smooth01((1.0 - dot(f, f) * 3.14 - 1.0 + grain * 0.5) / max(grain * 0.6, 0.05)); }
    all += v * (abs(cos(spin)) * 0.4 + 0.6) * _opacity * smooth01((1.0 - z) / max(_depth, 0.01));
  }
  glow(src(uv), toLin(_color_rgb.rgb) * all);
}`,
  // Colours smeared along the direction, blue at the near end, red at the far end; how far wobbles over the picture.
  nvGlitchPrism: `uniform float _amplitude, _speed, _direction, _blur;
void main() {
  float a = radians(_direction); vec2 w = sin(uv * 20.0 + _T * _speed), reach = -vec2(cos(a), sin(a)) * w * w * w * _amplitude * 0.1;
  if (_blur < 0.5) { vec4 r = src(uv + reach * 0.75), g = src(uv + reach * 0.5), b = src(uv + reach * 0.25); done(vec4(r.r, g.g, b.b, max(r.a, max(g.a, b.a)))); return; } // three clean copies where the smear has its middle
  int n = int(clamp(ceil(length(reach * _Size.xy) / 1.5), 6.0, 40.0)); vec4 sum = vec4(0.0), all = vec4(0.0);
  for (int k = 0; k < 40; k++) { if (k >= n) break; float f = (float(k) + 0.5) / float(n), m = f * (1.0 - f); vec4 v = vec4(f * f, 46.24 * m * m * m, (1.0 - f) * (1.0 - f), 1.0); sum += src(uv + reach * f) * v; all += v; }
  done(sum / all);
}`,
  // Bands of the picture are torn sideways six times a second; the tear smears into red, green and blue.
  // Six gusts a second blow rows sideways, each colour further than the one before.
  nvGlitchWind: `uniform float _strength, _scale, _samples, _blur;
void main() {
  float t = mod(floor(_T * 30.0 + 0.001) / 30.0, 32.0), s = clamp(_strength, 0.0, 1.0), gust = rnd(vec2(floor(t * 6.0) / 6.0)), cells = max(10.0 * min(1.0, gust + 0.7 * (1.0 - s)), 1e-3);
  vec2 cell = floor(uv * cells) / cells; float calm = rnd(vec2(cell.x, t)) + 0.5 - 0.5 * s, rows = (calm < 1.0 ? (1.0 - calm) * 40.0 : 4.77e-6) / max(_scale, 0.001), blow = rnd(vec2(floor(uv.y * rows) / rows, t)) * _strength * 0.05 * (gust > 0.5 ? 1.0 : -1.0), n = clamp(_samples, 3.0, 64.0);
  vec2 at = vec2(uv.x, uv.y + (0.9 - min(1.0, rnd(vec2(cell.y, t)) + 0.8)) * _strength * 0.1);
  if (_blur < 0.5) { vec3 x = clamp(at.x + blow * n * 0.5 * vec3(0.04, 0.25, 0.64), 0.0, 1.0); vec4 r = src(vec2(x.r, at.y)), g = src(vec2(x.g, at.y)), b = src(vec2(x.b, at.y)); done(vec4(r.r, g.g, b.b, max(r.a, max(g.a, b.a)))); return; }
  blow *= 1.0 + 0.5 * rnd(uv + t); vec4 sum = vec4(0.0); vec3 all = vec3(0.0);
  for (int k = 0; k < 64; k++) { if (float(k) >= n) break; float f = float(k) / n; at.x = clamp(at.x + blow * f, 0.0, 1.0); vec3 w = clamp(vec3(1.5 - 3.0 * f, 1.0 - abs(3.0 * f - 1.5), 3.0 * f - 1.5), 0.0, 1.0); sum += src(at) * vec4(w, 1.0); all += w; }
  done(vec4(sum.rgb / all, sum.a / n));
}`,
  nvGlitch1: `uniform float _intensity, _blur;
void main() {
  float t = mod(_T, 32.0), hard = clamp(_intensity, 0.0, 1.0), tick = rnd(vec2(floor(t * 6.0) / 6.0)), n = min(1.0, (1.0 - hard) * 0.7 + tick) * 10.0;
  vec2 cell = floor(uv * n) / n;
  float rows = rnd(vec2(cell.x, t)) - hard * 0.5 + 0.5; rows = rows < 1.0 ? (1.0 - rows) * 40.0 : 4.7683716e-6;
  float tear = rnd(vec2(floor(uv.y * rows) / rows, t)) * _intensity * 0.05 * (tick > 0.5 ? 1.0 : -1.0);
  if (_blur > 0.5) tear += tear * rnd(uv + t) * 0.5;
  vec2 p = vec2(uv.x, uv.y + (0.9 - min(1.0, rnd(vec2(cell.y, t)) + 0.8)) * _intensity * 0.1); vec4 sum = vec4(0.0);
  if (_blur < 0.5) { vec3 x = clamp(p.x + tear * vec3(0.15, 1.5, 3.6), 0.0, 1.0); vec4 r = src(vec2(x.r, p.y)), g = src(vec2(x.g, p.y)), b = src(vec2(x.b, p.y)); done(vec4(r.r, g.g, b.b, max(r.a, max(g.a, b.a)))); return; }
  for (int i = 0; i < 10; i++) { float k = float(i), at = k * 0.3 - 1.5; p.x = clamp(p.x + tear * k * 0.1, 0.0, 1.0); vec4 c = src(p); sum += vec4(c.rgb * clamp(vec3(-at, 1.0 - abs(at), at), 0.0, 1.0), c.a); }
  done(sum / vec4(3.8, 3.4, 2.8, 10.0));
}`,
};

function random(seed: number): () => number { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** White noise (as sRGB steps) and a sheet of rain: streaks (red), wandering brightness (green), splashes (blue). Our own, always the same. */
export function noisePixels(): Uint8Array {
  const next = random(1234567);
  return Uint8Array.from({ length: 256 * 256 * 4 }, (_, i) => (i % 4 === 3 ? 255 : Math.floor(next() * 256)));
}
export const SHEET = 1024;
export function rainSheet(): Uint8Array {
  const N = SHEET, px = new Uint8Array(N * N * 4), next = random(9), at = (x: number, y: number) => ((((y % N) + N) % N) * N + (((x % N) + N) % N)) * 4;
  const add = (x: number, y: number, ch: number, v: number) => { const i = at(Math.round(x), Math.round(y)) + ch; px[i] = Math.min(255, px[i]! + v); };
  for (let i = 3; i < px.length; i += 4) px[i] = 255;
  for (let i = 0; i < 5200; i++) { // streaks, brighter towards their lower end
    const x = next() * N, y = next() * N, h = 14 + 55 * next() ** 2, v = 34 + 190 * next() ** 2.4;
    for (let k = 0; k < h; k++) { const f = v * Math.sin(Math.PI * (k / h) ** 1.6); add(x, y - k, 0, f); if (v > 90) add(x + 1, y - k, 0, f * 0.55); }
  }
  for (const [mid, half, v] of [[0.52, 11, 120], [0.4, 2.5, 90], [0.7, 4, 100], [0.76, 3, 100]] as const) for (let y = 0; y < N; y++) {
    const a = (y / N) * Math.PI * 2, x = (mid + 0.11 * Math.sin(a + 0.6) + 0.045 * Math.sin(2 * a + 2) + 0.02 * Math.sin(5 * a) + 0.008 * Math.sin(11 * a)) * N;
    for (let k = Math.ceil(-half * 2); k <= half * 2; k++) add(x + k, y, 1, v * Math.exp(-((k / half) ** 2)));
  }
  for (let i = 0; i < 40; i++) { // a flat ring with a few beads thrown up
    const x = next() * N, y = next() * N, r = 13 + 22 * next();
    const dot = (cx: number, cy: number, rx: number, ry: number, v: number) => { for (let b = Math.floor(-ry - 1); b <= ry + 1; b++) for (let a = Math.floor(-rx - 1); a <= rx + 1; a++) { const d = Math.hypot(a / rx, b / ry); if (d < 1.2) add(cx + a, cy + b, 2, v * Math.min(1, (1.2 - d) * 3)); } };
    dot(x, y, r, r * 0.12, 215);
    for (let k = 0; k < 9; k++) { const a = (next() - 0.5) * 2, d = r * (0.35 + 1.25 * next()), size = 0.8 + r * 0.05 * next(); for (let t = 0; t < d; t++) add(x + Math.sin(a) * (r * 0.35 + t * 0.6), y + Math.cos(a) * t, 2, 70 * (t / d)); dot(x + Math.sin(a) * (r * 0.35 + d * 0.6), y + Math.cos(a) * d, size, size, 170); }
  }
  return px;
}
