// Puts one frame together on the GPU: picture fitted on the canvas, video effects, elements, captions (with glow, gold,
// sweep, glitch). The app's own shaders (generated/shaders.json). Preview and export each have a Compositor and give it the
// same inputs, so they give the same frame. Everything moves with the timeline time only.
import shaderText from '../generated/shaders.json';
import { getOv, type Caption, type EffectMask, type OverlayEffect, type ProjectDocument, type ProjectElement } from '../model/document.ts';
import { CAMERA, surahOf, Effect, effectDef, effectKey, effectKeys, effectOnNow, effectShows, EFFECTS, TEXT_ONLY, picksTarget, elementLight, resolveEffect, sampleEffect, type EffectDef } from '../rules/effects.ts';
import { look } from '../rules/style.ts';
import { FX, drawOrder, thingLayers, type Step } from '../rules/layers.ts';
import { HEAD, NATURE as GROWN, SHEET, noisePixels, rainSheet } from './natureFx.ts';
import { LOOKS } from './lookFx.ts';
import { FILMS } from './filmFx.ts';
import { CAMERAS_FX } from './cameraFx.ts';
import { between, cameraAt, type Shot as CamShot } from '../rules/camera.ts';
import { FLIGHT, behind } from '../rules/follow.ts';
import { isMoved, thingPose } from '../rules/moves.ts';
import { DUST } from './dustFx.ts';
import { glowLevels, GLOWS } from './glowFx.ts';
import { CRACK_H, CRACK_W, cracks, frost, FROST_H, FROST_W, ICE, ice, lightWater, SHAPES3, WATERS } from './waterFx.ts';
import { FADE_COLOUR, captionClipAt, endsAt, projectEnd, shotAt, transitionAt } from '../rules/timeline.ts';
import { fonts } from '../quran/quran.ts';
import { EYE_FAR, wallAxis, wallRadius } from '../rules/curve.ts';
import { flownFrom, drawArabic, drawFlat, sheetSize, wallSheet, drawElement, drawTranslation, elementsKey, inColour, layoutCaption, layoutKey, motionKey, motionOf, thingTile, type Layout, type Pictures, type Rect, turned } from './captionDraw.ts';
import { filmOn, spoken } from './captionDraw.ts';
import type { Placement } from '../model/document.ts';
import type { Pose } from '../rules/motion.ts';

const NATURE: Record<string, string> = { ...GROWN, ...LOOKS, ...WATERS, ...GLOWS, ...FILMS, ...DUST, ...CAMERAS_FX };
// While the preview moves on a slow device (Compositor.detail < 1): how each effect may be worked out smaller.
// light = adds light or small changes: only the difference it makes is taken from a small copy, so what lies under stays sharp.
// All others (blurs, fire, rain on glass, bends, whatever covers the picture) stay at full size: a small copy of the picture is never stretched
// over the video, playback would look blurry.
const LIGHT = new Set(['fxDust', 'nvGlow', 'fxStreak', 'fxLeak', 'nvSnowFlake', 'nvSnow', 'nvFireFlies', 'nvStarChain', 'nvLightRays', 'nvRays2', 'nvSoftGlow', 'nvSmoke', 'nvRandomRipples']);
const COVERS = new Set(['nvWaterCaustics', 'nvWaterCaustics2', 'nvWaterCaustics3', 'nvIceCaustics']);
const BENDS = ['nvHeatWave', 'nvWater']; // the bend is smooth: a small map of it, the picture itself at full size
const BEND = 'done(src(_keep_edge > 0.5 ? mirrored(to) : to));';
for (const k of BENDS) NATURE[k + 'Map'] = NATURE[k]!.replace(BEND, 'o = vec4(to - uv, 0.0, 1.0);');
NATURE['warp'] = `uniform highp sampler2D _Shift; uniform float _keep_edge; void main() { vec2 to = uv + texture(_Shift, uv).xy; o = texture(_MainTex, _keep_edge > 0.5 ? mirrored(to) : to); }`;
// One point of the picture moved to another place needs no turning into light and back.
for (const k in NATURE) NATURE[k] = NATURE[k]!.replace(/done\(src\(([^;]*)\)\);/g, 'o = texture(_MainTex, $1);');
// Effects made of many small things, worked out once instead of at every point of the picture; the picture is the same.
NATURE['warpFlakes'] = 'uniform highp sampler2D _Shift, _Flakes; uniform float _keep_edge; uniform vec4 _color_rgb; void main() { vec2 to = uv + texture(_Shift, uv).xy; if (_keep_edge > 0.5) to = mirrored(to); float a = texture(_Flakes, to).r; if (a <= 0.0) { o = texture(_MainTex, to); return; } glow(src(to), toLin(_color_rgb.rgb) * a); }';
NATURE['flakesOn'] = 'uniform highp sampler2D _Flakes; uniform vec4 _color_rgb; void main() { float a = texture(_Flakes, uv).r; if (a <= 0.0) { o = texture(_MainTex, uv); return; } glow(src(uv), toLin(_color_rgb.rgb) * a); }';
{ // fire flies: where each one is and how bright, in a row of 300 points
  const f = NATURE['nvFireFlies']!, a = f.indexOf('    float k = float(i), a = pick(k)'), b = f.indexOf('    sum += pow(', a), one = f.slice(a, b);
  NATURE['flies'] = f.slice(0, f.indexOf('void main() {')) + 'void main() { int i = int(gl_FragCoord.x);\n' + one + '    o = vec4(at, pulse, on * min(1.0, max(1.0 - _size_randomness, c))); }';
  NATURE['nvFireFliesFast'] = f.slice(0, f.indexOf('float pick(')) + 'uniform highp sampler2D _Flies;\n' + f.slice(f.indexOf('void main() {'), a) + '    vec4 fly = texelFetch(_Flies, ivec2(i, 0), 0);\n' + f.slice(b).replace('q - at', 'q - fly.xy').replace('* pulse', '* fly.z').replace('* on * min(1.0, max(1.0 - _size_randomness, c))', '* fly.w');
}
// Effects that read the picture many times at every point read it as light at once.
const MANY = new Set(['nvRGBBlur', 'nvDirectionalBlur', 'nvSpinBlur', 'nvRayBlur', 'nvCrossBlur', 'nvRays2', 'nvLightRays', 'nvGlitchPrism', 'nvGlitchWind', 'nvGlitch1']);
{ // smoke: soft everywhere, so half the size holds all of it
  const f = NATURE['nvSmoke']!, a = f.indexOf('if (_blend_mode > 0.5) { on(m.rgb)');
  NATURE['smokeMap'] = f.slice(0, a) + 'o = m; }';
  NATURE['smokeOn'] = f.slice(0, f.indexOf('float g(vec2 p)')) + 'uniform highp sampler2D _Smoke; void main() { vec4 m = texture(_Smoke, uv); ' + f.slice(a);
}
{ // star chain: every star's place and beat in a table (a block of 32 x 24 cells for each depth), one square per cell
  const f = NATURE['nvStarChain']!, a = f.indexOf('  for (int l = 0; l < 20; l++) {'), b = f.indexOf('  vec3 light ='), top = f.slice(0, f.indexOf('void main() {'));
  NATURE['starTable'] = top + `void main() { ivec2 at = ivec2(gl_FragCoord.xy); int l = at.y / 24; float z = float(l) / _amount, clock = _T * _speed + 10.0, big = mix(15.0, 1.0, z); vec2 q0 = vec2(-0.5 * _Aspect, -0.5) * big + vec2(0.0, _offset * 2.0), cell = floor(q0) + vec2(at.x, at.y % 24) - 1.0 + z, v = star(cell, clock); o = vec4(v, 0.0, 1.0); }`;
  NATURE['starsOn'] = f.slice(0, a) + '  all = texture(_Stars, uv).r;\n' + f.slice(b);
  NATURE['starsOn'] = NATURE['starsOn']!.replace(top, top + 'uniform highp sampler2D _Stars;\n');
  SHAPES3['stars'] = {
    v: `#version 300 es
precision highp float; precision highp int; uniform highp sampler2D _Table; uniform float _T, _Aspect, _amount, _line, _offset, _speed, _flicker, _size, _Layer, _Cols; out vec2 f; flat out vec4 s0, s1, s2, s3, l0, l1, l2, b0, b1; flat out vec4 last;
float smooth01(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
void main() { int n = gl_VertexID % 6, i = gl_VertexID / 6, cols = int(_Cols); ivec2 c = ivec2(i % cols, i / cols); float z = _Layer / _amount, clock = _T * _speed + 10.0, bigger = mix(15.0, 1.0, z); vec2 more = vec2(0.0, _offset * 2.0), q0 = vec2(-0.5 * _Aspect, -0.5) * bigger + more; f = vec2(n == 1 || n == 2 || n == 4 ? 0.5 : -0.5, n == 2 || n == 4 || n == 5 ? 0.5 : -0.5);
  vec2 s[9]; float beat[9], w[12]; for (int k = 0; k < 9; k++) { ivec2 d = ivec2(k % 3 - 1, k / 3 - 1); s[k] = vec2(d) + texelFetch(_Table, ivec2(c.x + 1 + d.x, int(_Layer) * 24 + c.y + 1 + d.y), 0).xy; beat[k] = pow(sin((fract(s[k].x) + fract(s[k].y) + clock) * 5.0) * 0.4 + 0.6, _flicker * 10.0); }
  float bond = 0.5 - abs(_line * 0.5), fade = smooth01((0.9 - 2.0 * bond) / 0.3), near = smooth01(z / 0.6) * smooth01((1.0 - z) / 0.2); for (int k = 0; k < 8; k++) w[k] = smooth01(1.5 - bond - length(s[4] - s[k < 4 ? k : k + 1])) * fade; for (int k = 0; k < 4; k++) w[8 + k] = smooth01(1.5 - bond - length(s[k < 2 ? 1 : 7] - s[k % 2 == 0 ? 3 : 5])) * fade;
  s0 = vec4(s[0], s[1]); s1 = vec4(s[2], s[3]); s2 = vec4(s[4], s[5]); s3 = vec4(s[6], s[7]); last = vec4(s[8], beat[8], near); l0 = vec4(w[0], w[1], w[2], w[3]); l1 = vec4(w[4], w[5], w[6], w[7]); l2 = vec4(w[8], w[9], w[10], w[11]); b0 = vec4(beat[0], beat[1], beat[2], beat[3]); b1 = vec4(beat[4], beat[5], beat[6], beat[7]);
  vec2 p = (floor(q0) + vec2(c) + f + 0.5 - more) / bigger / vec2(_Aspect, 1.0); gl_Position = near > 0.0 ? vec4(p * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`,
    f: `#version 300 es
precision highp float; in vec2 f; flat in vec4 s0, s1, s2, s3, l0, l1, l2, b0, b1, last; uniform vec4 _Size; uniform float _size; out vec4 o;
float smooth01(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
float stroke(vec2 p, vec2 a, vec2 b, float w) { vec2 d = b - a; return smooth01(1.0 - length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)) / w); }
float spot(vec2 s, float beat) { vec2 d = f - s; float r2 = max(dot(d, d), 1e-6); return r2 >= 1.0 ? 0.0 : 0.004 / r2 * smooth01((1.0 - sqrt(r2)) / 0.3) * beat; }
void main() { float t = 6.0 / _Size.y, a = 0.0; vec2 m = s2.xy;
#define JOIN(A, B, W) if (W > 0.0) a += stroke(f, A, B, t) * W;
  JOIN(m, s0.xy, l0.x) JOIN(m, s0.zw, l0.y) JOIN(m, s1.xy, l0.z) JOIN(m, s1.zw, l0.w) JOIN(m, s2.zw, l1.x) JOIN(m, s3.xy, l1.y) JOIN(m, s3.zw, l1.z) JOIN(m, last.xy, l1.w) JOIN(s0.zw, s1.zw, l2.x) JOIN(s0.zw, s2.zw, l2.y) JOIN(s3.zw, s1.zw, l2.z) JOIN(s3.zw, s2.zw, l2.w)
  float b = spot(s0.xy, b0.x) + spot(s0.zw, b0.y) + spot(s1.xy, b0.z) + spot(s1.zw, b0.w) + spot(m, b1.x) + spot(s2.zw, b1.y) + spot(s3.xy, b1.z) + spot(s3.zw, b1.w) + spot(last.xy, last.z);
  o = vec4((a + b * smooth01((_size * 0.5 - 0.05) / 0.55)) * last.w); }`,
  };
}
NATURE['fxFilmLook'] = FILMS['fxOldFilm']!; // the same step: what it has no setting for is 0 = off
NATURE['fxFaded'] = 'uniform float _fade; uniform vec4 _black, _white; void main() { vec4 c = texture(_MainTex, uv); o = vec4(mix(c.rgb, mix(_black.rgb, _white.rgb, c.rgb), _fade), c.a); }';
// The way the picture went while the shutter was open: _Smear = right, up (parts of the picture) and ln of how much larger.
NATURE['smear'] = 'uniform vec4 _Smear; void main() { vec4 c = vec4(0.0); for (int i = 0; i < 20; i++) { float s = (float(i) + 0.5) / 20.0 - 0.5; vec2 p = (uv - 0.5 - _Smear.xy * s) * exp(-_Smear.z * s) + 0.5; c += texture(_MainTex, _Smear.w > 0.5 ? clamp(p, 0.0, 1.0) : p) * (_Smear.w > 0.5 || (p.x >= 0.0 && p.y >= 0.0 && p.x <= 1.0 && p.y <= 1.0) ? 1.0 : 0.0); } o = c / 20.0; }';
NATURE['fadeTo'] = 'uniform float _Left; uniform vec4 _To; void main() { vec4 c = texture(_MainTex, uv); o = vec4(mix(_To.rgb, c.rgb, _Left), c.a); }';
// An old television that goes on or off: a bright line that opens to the whole picture, its edges bent.
NATURE['tv'] = 'uniform float _Left; uniform vec4 _To; void main() { float x = (uv.x - 0.5) * 2.0, w = smoothstep(0.0, 0.25, _Left), h = 0.004 + 1.02 * pow(smoothstep(0.18, 1.0, _Left), 1.8), far = h * 0.5 * (1.0 + 0.28 * (1.0 - min(1.0, h)) * x * x), y = abs(uv.y - 0.5); float on = (1.0 - smoothstep(far - 0.002, far + 0.002, y)) * step(abs(x), w); vec4 c = texture(_MainTex, uv); o = vec4(mix(_To.rgb, c.rgb * (1.0 + 0.7 * (1.0 - min(1.0, h))), on), c.a); }';
// Bars around a video of another shape: the video itself, larger, soft and darker.
NATURE['bars'] = 'uniform sampler2D _Wide; uniform vec4 _In; void main() { vec2 p = (uv - _In.xy) / _In.zw; if (p.x >= 0.0 && p.y >= 0.0 && p.x <= 1.0 && p.y <= 1.0) { o = texture(_MainTex, uv); return; } vec3 c = vec3(0.0); float n = 0.0; for (int i = 0; i < 48; i++) { float f = float(i) + 0.5, r = sqrt(f / 48.0), k = exp(-r * r * 1.5); c += texture(_Wide, clamp(uv + vec2(cos(f * 2.39996) / max(_Aspect, 0.01), sin(f * 2.39996)) * r * 0.1, 0.002, 0.998)).rgb * k; n += k; } o = vec4(c / n * 0.6, 1.0); }';
NATURE['faint'] ='uniform float _Faint; void main() { o = texture(_MainTex, uv) * _Faint; }';
// A second gold (and more) over letters that are gold already: the same metal as the app's own pass, on text in linear light.
NATURE['goldAgain'] = `uniform vec4 _ArBox, _TrBox, _Which, _Gold, _GoldLight, _GoldDark;
float away(vec4 b) { vec2 d = abs(uv - b.xy - b.zw * 0.5) - b.zw * 0.5; d.x *= _Aspect; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
void main() { vec4 c = texture(_MainTex, uv); bool ar = _Which.y < 0.5 || away(_ArBox) <= away(_TrBox); vec4 b = ar ? _ArBox : _TrBox; vec2 p = (uv - b.xy) / b.zw;
  float s = clamp((cos((dot(p.yx, vec2(1.7, 0.35)) - 0.2) * TAU) * 0.5 + 0.45) / 0.9, 0.0, 1.0); s = s * s * (3.0 - 2.0 * s);
  o = vec4(mix(c.rgb, mix(_GoldDark.rgb, _GoldLight.rgb, s) * max(c.r, max(c.g, c.b)), ar ? _Gold.x : _Gold.y), c.a); }`;
NATURE['merge'] = 'uniform sampler2D _Before, _After; void main() { vec4 c = texture(_MainTex, uv); o = vec4(clamp(c.rgb + texture(_After, uv).rgb - texture(_Before, uv).rgb, 0.0, 1.0), c.a); }';
const SHADERS = shaderText as Record<string, { f: string; v?: string }>;
type V = number | readonly number[] | WebGLTexture;
interface Target { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number; float: boolean; /** One channel only. */ thin?: boolean; /** Reads as light (sRGB texture). */ flat?: boolean }
interface Program { id: WebGLProgram; uniforms: { name: string; loc: WebGLUniformLocation; type: number; size: number }[] }
export type Picture = TexImageSource;

const FULL = `#version 300 es
in vec2 p; out highp vec2 vs_TEXCOORD0; void main() { vs_TEXCOORD0 = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
const COPY = `#version 300 es
precision highp float; uniform sampler2D _MainTex; in vec2 vs_TEXCOORD0; out vec4 o; void main() { o = texture(_MainTex, vs_TEXCOORD0); }`;
/** The whole frame moved, turned, sized and faded as one; black where it leaves. */
const POSE = `#version 300 es
precision highp float; uniform sampler2D _MainTex; uniform vec4 _Move; uniform vec4 _Turn; in vec2 vs_TEXCOORD0; out vec4 o;
void main() { vec2 a = vec2(_Turn.w, 1.0), p = (vs_TEXCOORD0 - 0.5 - _Move.xy) * a; p = vec2(_Turn.x * p.x - _Turn.y * p.y, _Turn.y * p.x + _Turn.x * p.y) / a / _Move.zw + 0.5;
  vec2 i = step(vec2(0.0), p) * step(p, vec2(1.0)); o = vec4(texture(_MainTex, clamp(p, 0.0, 1.0)).rgb * _Turn.z * i.x * i.y, 1.0); }`;
/** The effect only inside a shape, mixed in linear light: outside it the picture is as it was (Node's inner mask). */
const MASK = `#version 300 es
precision highp float; uniform sampler2D _MainTex, _Effect; uniform vec4 _At, _Look; uniform float _Shape, _Sides, _Angle, _Aspect, _Linear, _Invert, _Px; in vec2 vs_TEXCOORD0; out vec4 o;
vec3 L(vec3 c) { return mix(c / 12.92, pow((max(c, 0.0) + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 G(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r; }
float corners(vec2 p, float n, float inner) { /* n points at radius 1, the notches between them at radius inner */
  float s = 3.14159265 / n, a = mod(atan(p.x, p.y) + s, 2.0 * s) - s; vec2 q = length(p) * vec2(cos(a), abs(sin(a))), e0 = vec2(1.0, 0.0), e = inner * vec2(cos(s), sin(s)) - e0;
  vec2 d = q - e0 - e * clamp(dot(q - e0, e) / dot(e, e), 0.0, 1.0); return length(d) * sign(e.y * (q.x - 1.0) - e.x * q.y); }
float heart(vec2 p) { p = vec2(abs(p.x), p.y + 0.92) / 1.62; vec2 a = p - vec2(0.25, 0.75), b = p - vec2(0.0, 1.0), c = p - 0.5 * max(p.x + p.y, 0.0);
  return (p.x + p.y > 1.0 ? length(a) - 0.35355339 : sqrt(min(dot(b, b), dot(c, c))) * sign(p.x - p.y)) * 1.62; }
void main() {
  vec2 k = _Aspect > 1.0 ? vec2(_Aspect, 1.0) : vec2(1.0, 1.0 / _Aspect), p = (vs_TEXCOORD0 - _At.xy) * k; float c = cos(_Angle), s = sin(_Angle); p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  vec2 b = max(_At.zw * 0.5, 1e-3), q = p / b; float m = min(b.x, b.y), d;
  if (_Shape < 0.5) d = box(p, b, _Look.y * m); else if (_Shape < 1.5) { float a = length(q), g = length(q / b); d = a * (a - 1.0) / max(g, 1e-4); }
  else if (_Shape < 2.5) d = corners(q, 5.0, 0.45) * m; else if (_Shape < 3.5) d = heart(q) * m; else d = corners(q, _Sides, cos(3.14159265 / _Sides)) * m;
  float soft = max(_Look.x * m, _Px), x = clamp(0.5 - d / soft, 0.0, 1.0), v = x * x * (3.0 - 2.0 * x); v = (_Invert > 0.5 ? 1.0 - v : v) * _Look.z;
  vec4 was = texture(_MainTex, vs_TEXCOORD0), now = texture(_Effect, vs_TEXCOORD0);
  if (v <= 0.0) o = was; else if (v >= 1.0) o = now; else if (_Linear > 0.5) o = mix(was, now, v); else o = vec4(G(mix(L(was.rgb), L(now.rgb), v)), mix(was.a, now.a, v)); }`;
/** An effect with a mask is not worked out where the mask hides it anyway. */
const withSkip = (f: string): string => HEAD + 'uniform vec4 _SkipAt; uniform float _SkipHow, _SkipEdge;\n' + f.replace('void main()', 'void effect()') + `
void main() { if (_SkipHow > 0.5) { vec2 k = _Aspect > 1.0 ? vec2(_Aspect, 1.0) : vec2(1.0, 1.0 / _Aspect), p = abs(uv - _SkipAt.xy) * k, b = max(_SkipAt.zw * 0.5, 1e-3); float a = length(p / b); if (_SkipHow < 1.5 ? a <= _SkipEdge : _SkipHow < 2.5 ? a >= _SkipEdge : max(p.x - b.x, p.y - b.y) >= _SkipEdge * min(b.x, b.y)) { o = texture(_MainTex, uv); return; } } effect(); }`;
function skipOf(m: EffectMask | undefined): Record<string, V> {
  if (!m || Math.abs(m.angle) > 1e-3 || (m.shape !== 'ellipse' && (m.shape !== 'rect' || m.invert))) return {};
  const half = Math.max(m.feather, 0.02) / 2 + 0.02; // a little to spare
  return { _SkipAt: [m.x, 1 - m.y, m.w, m.h], _SkipHow: m.shape === 'rect' ? 3 : m.invert ? 1 : 2, _SkipEdge: m.shape === 'rect' ? half : m.invert ? 1 - half : 1 + half };
}
/** An effect and its mask in one go. */
const MASK_PARTS = MASK.slice(MASK.indexOf('float box('), MASK.indexOf('  vec4 was = ')).replace(/\b(box|corners|heart)\(/g, 'mask_$1(');
const withMask = (f: string): string => withSkip(f).replace('void main() { if (_SkipHow', 'uniform vec4 _At, _Look; uniform float _Shape, _Sides, _Angle, _Invert, _Px;\n' + MASK_PARTS.replace('void main() {', 'float maskAt() {') + '  return v; }\nvoid main() { if (_SkipHow').replace(/effect\(\); }$/, 'float v = maskAt(); vec4 was = texture(_MainTex, uv); if (v <= 0.0) { o = was; return; } effect(); if (v < 1.0) { vec4 now = o; if (_Linear > 0.5) o = mix(was, now, v); else o = vec4(toGam(mix(toLin(was.rgb), toLin(now.rgb), v)), mix(was.a, now.a, v)); } }');
const asLight = (f: string, on: boolean): string => (on ? f.replace(/void main\(\)(?![\s\S]*void main\(\))/, 'void whole()') + '\nvoid main() { whole(); o.rgb = toLin(o.rgb); }' : f);
const SHAPES = ['rect', 'ellipse', 'star', 'heart', 'polygon'];
const linear = (hex: string): number[] => [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).concat(1);
const gamma = (hex: string): number[] => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).concat(1);
const FAR = 1e6, far = (v: number): number => Math.min(FAR, v);
const GLOW = 'AyahTextGlow.';

export interface FrameInput {
  doc: ProjectDocument; time: number;
  /** The picture and its size as shown (null = only the backdrop colour). `serial` changes with its content. */
  picture: Picture | null; pictureSize: readonly [number, number]; serial: number; /** The picture fills the canvas, or its bars show it blurred (its own colour is `back`). */ cover?: boolean | undefined; blur?: boolean | undefined;
  back: string;
  caption: Caption | null;
  /** Seconds since the caption's start; null = at rest (paused preview). */
  local: number | null;
  placement?: Placement | undefined;
  /** How the whole frame stands (rules/motion framePose); null = at rest. */
  pose?: Pose | null;
  /** A preview that stands still: things stand where the user put them, not half on their way in. */ still?: boolean;
  /** The effect that is left out: the camera whose view the user is choosing on the whole picture. */ skip?: string | undefined;
}

export class Compositor {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  readonly gl: WebGL2RenderingContext;
  layout: Layout | null = null;
  lost = false;
  private readonly pictures: Pictures;
  private readonly half: boolean;
  private programs = new Map<string, Program>();
  private pool: Target[] = [];
  private readonly quad: WebGLVertexArrayObject;
  private specks: WebGLVertexArrayObject | null = null;
  private readonly black: WebGLTexture;
  private readonly source: WebGLTexture;
  private sourceKey: unknown = null;
  private readonly text: Record<'ar' | 'tr' | /** The caption the film camera flies out of. */ 'old', Sheet>;
  /** Texts and logos that lie right on each other share a sheet; a new one wherever an effect or a turning picture lies between. */
  private readonly things: { sheet: Sheet; at: Rect | null }[] = [];
  private readonly newSheet: () => Sheet;
  private keys = { layout: '', glow: '' };
  private kept: { layer: Target | null; plain: Target | null } = { layer: null, plain: null };

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas, pictures: Pictures) {
    this.canvas = canvas;
    this.pictures = pictures;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance', preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('This browser has no WebGL 2, which the video preview needs.');
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    this.whole = !!gl.getExtension('EXT_color_buffer_float');
    this.half = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    this.quad = this.mesh(new Float32Array([-1, -1, 3, -1, -1, 3]), 2);
    this.black = this.texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.source = this.texture();
    const sheet = () => ({ tex: this.texture(), ctx: new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: false })!, key: '', any: false });
    this.newSheet = sheet;
    this.text = { ar: sheet(), tr: sheet(), old: sheet() };
  }

  // ---------------------------------------------------------------- GL
  private mesh(data: Float32Array<ArrayBuffer>, size: number): WebGLVertexArrayObject {
    const gl = this.gl, vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, size, gl.FLOAT, false, 0, 0);
    return vao;
  }
  private texture(): WebGLTexture {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  private take(w: number, h: number, float = false, thin = false): Target {
    const gl = this.gl;
    float &&= this.half;
    const i = this.pool.findIndex(t => t.w === w && t.h === h && t.float === float && !!t.thin === thin);
    if (i >= 0) return this.pool.splice(i, 1)[0]!;
    const tex = this.texture(), fb = gl.createFramebuffer()!;
    gl.texImage2D(gl.TEXTURE_2D, 0, thin ? (float ? gl.R16F : gl.R8) : float ? gl.RGBA16F : gl.RGBA8, w, h, 0, thin ? gl.RED : gl.RGBA, float ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h, float, thin };
  }
  private free(...t: (Target | null)[]): void { for (const x of t) if (x && x.fb && !x.flat) this.pool.push(x); }
  /** The canvas itself, for the last step. */
  private get screen(): Target { return { tex: this.black, fb: null as unknown as WebGLFramebuffer, w: this.canvas.width, h: this.canvas.height, float: false }; }
  private direct = false;
  /** The next step reads light: this one writes it. */
  private asLight = false;
  private trim(): void { while (this.pool.length > 40) { const t = this.pool.shift()!; this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fb); } }

  /** Export: settings do not change, so every effect gets programs with its settings written into them. What is switched off
   *  is not in them at all, loops have fixed lengths: the same picture for much less work. */
  fixed = false;
  private stable: { id: string; values: Record<string, V> } | null = null;
  private fix(text: string, values: Record<string, V>): string {
    const num = (n: number): string => { const t = String(n); return /[.e]/.test(t) ? t : t + '.0'; };
    return text.replace(/uniform (highp )?(float|vec4) ([^;()]+);/g, (all: string, _high: string, type: string, names: string) => {
      const left: string[] = [], made: string[] = [];
      for (const n of names.split(',').map(x => x.trim())) {
        const v = values[n];
        if (type === 'float' && typeof v === 'number' && Number.isFinite(v)) made.push(`const float ${n} = ${num(v)};`);
        else if (type === 'vec4' && Array.isArray(v) && v.length >= 3) made.push(`const vec4 ${n} = vec4(${[0, 1, 2, 3].map(i => num((v as number[])[i] ?? 1)).join(', ')});`);
        else left.push(n);
      }
      return made.length ? (left.length ? `uniform ${type} ${left.join(', ')}; ` : '') + made.join(' ') : all;
    });
  }
  private program(key: string): Program {
    const fixed = this.fixed && this.stable && (NATURE[key.replace('+light', '').replace('+mask', '').replace('+flat', '')] || SHADERS[key]) ? this.stable : null, name = fixed ? key + '#' + fixed.id : key;
    let p = this.programs.get(name);
    if (p) return p;
    const gl = this.gl, id = gl.createProgram()!, src = SHADERS[key] ?? SHAPES3[key], lit = key.endsWith('+light'), bare = lit ? key.slice(0, -6) : key, masked = bare.endsWith('+mask'), core = masked ? bare.slice(0, -5) : bare, own = NATURE[core.replace('+flat', '')], whole = (f: string): string => { const t = asLight(masked ? withMask(f) : withSkip(f), lit); return core.endsWith('+flat') ? t.replace(/vec4 src\(vec2 p\) \{[^}]*\}/, 'uniform sampler2D _Flat; vec4 src(vec2 p) { return texture(_Flat, p); }') : t; };
    const add = (type: number, text: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, fixed ? this.fix(text, key.includes('+mask') ? fixed.values : { ...fixed.values, _SkipHow: 0 }) : text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`Effect ${key}: ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(id, s);
    };
    add(gl.VERTEX_SHADER, src?.v || FULL);
    add(gl.FRAGMENT_SHADER, src?.f ?? (own ? whole(own) : key === 'pose' ? POSE : key === 'mask' ? MASK : COPY));
    gl.bindAttribLocation(id, 0, src?.v ? 'in_POSITION0' : 'p');
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Effect ${key}: ${gl.getProgramInfoLog(id)}`);
    p = { id, uniforms: [] };
    for (let i = 0; i < gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i++) {
      const u = gl.getActiveUniform(id, i)!, loc = gl.getUniformLocation(id, u.name);
      if (loc) p.uniforms.push({ name: u.name.replace('[0]', ''), loc, type: u.type, size: u.size });
    }
    this.programs.set(name, p);
    return p;
  }
  /** One pass over dst (null = the screen). A setting the shader wants and nobody gives is 0, a texture is black. */
  private pass(key: string, dst: Target | null, values: Record<string, V>, particles = false): void {
    const gl = this.gl, p = this.program(dst?.flat && key !== 'glowFlat' ? key + '+light' : key);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst?.fb ?? null);
    gl.viewport(0, 0, dst?.w ?? this.canvas.width, dst?.h ?? this.canvas.height);
    gl.useProgram(p.id);
    let unit = 0;
    for (const u of p.uniforms) {
      const v = values[u.name];
      if (u.type === gl.SAMPLER_2D) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, (v as WebGLTexture | undefined) ?? this.black);
        gl.uniform1i(u.loc, unit++);
      } else if (u.type === gl.FLOAT) gl.uniform1f(u.loc, (v as number | undefined) ?? 0);
      else {
        const n = u.type === gl.FLOAT_VEC2 ? 2 : u.type === gl.FLOAT_VEC3 ? 3 : 4, a = new Float32Array(n * u.size);
        if (Array.isArray(v)) a.set((v as number[]).slice(0, a.length));
        if (n === 2) gl.uniform2fv(u.loc, a); else if (n === 3) gl.uniform3fv(u.loc, a); else gl.uniform4fv(u.loc, a);
      }
    }
    if (this.shape) this.shape();
    else if (particles) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.bindVertexArray(this.particleMesh()); gl.drawArrays(gl.TRIANGLES, 0, 2400); gl.disable(gl.BLEND); }
    else { if (dst?.fb && !gl.isEnabled(gl.BLEND)) gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.COLOR_ATTACHMENT0]); gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  }
  /** Shapes a program places by itself from their numbers: `count` corners, or a grid of `side` x `side` points. */
  private shapes(key: string, dst: Target, values: Record<string, V>, count: number, side = 0): void {
    const gl = this.gl, no = (this.bare ??= gl.createVertexArray()!);
    this.shape = () => {
      if (!side) { gl.bindVertexArray(no); gl.drawArrays(gl.TRIANGLES, 0, count); return; }
      if (this.net?.side !== side) {
        if (this.net) { gl.deleteBuffer(this.net.buf); gl.deleteVertexArray(this.net.vao); }
        const vao = gl.createVertexArray()!, buf = gl.createBuffer()!, ix = new Uint32Array((side - 1) * (side - 1) * 6);
        for (let y = 0, k = 0; y < side - 1; y++) for (let x = 0; x < side - 1; x++) { const a = y * side + x; ix[k++] = a; ix[k++] = a + 1; ix[k++] = a + side; ix[k++] = a + 1; ix[k++] = a + side + 1; ix[k++] = a + side; }
        gl.bindVertexArray(vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
        this.net = { side, vao, buf };
      }
      gl.bindVertexArray(this.net.vao); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.drawElements(gl.TRIANGLES, (side - 1) * (side - 1) * 6, gl.UNSIGNED_INT, 0); gl.disable(gl.BLEND);
    };
    try { this.pass(key, dst, values); } finally { this.shape = null; }
  }
  private bare: WebGLVertexArrayObject | null = null;
  private net: { side: number; vao: WebGLVertexArrayObject; buf: WebGLBuffer } | null = null;
  private shape: (() => void) | null = null;
  private clear(t: Target): void { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
  private flatOne: { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number } | null = null;
  /** The picture in an sRGB texture. */
  private flat(src: Target): WebGLTexture { const f = this.flatFor(src.w, src.h); this.pass('glowFlat', f, { _MainTex: src.tex, _Linear: 0 }); return f.tex; }
  private flatFor(w: number, h: number): Target {
    const gl = this.gl, src = { w, h };
    let f = this.flatOne;
    if (!f || f.w !== src.w || f.h !== src.h) {
      if (f) { gl.deleteTexture(f.tex); gl.deleteFramebuffer(f.fb); }
      const tex = this.texture(), fb = gl.createFramebuffer()!;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, src.w, src.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.flatOne = f = { tex, fb, w: src.w, h: src.h };
    }
    return { ...f, float: false, flat: true };
  }
  /** Glow: the bright parts of a picture as light, every size added up. W x H = the picture at a 1080 short edge, as exported. */
  private light(src: Target, v: Record<string, V>, W: number, H: number): { light: Target; texel: number[]; spread: number; flat: WebGLTexture | null } {
    const { sizes: all, spread } = glowLevels(Math.round(W), Math.round(H), v['_scattering'] as number), from = this.detail < 1 ? Math.min(all.length - 1, Math.max(0, all.findIndex(([w]) => w <= src.w * 0.75))) : 0, sizes = all.slice(from), down: Target[] = [], texel = (t: { w: number; h: number }) => [1 / t.w, 1 / t.h, 0, 0];
    const flat = src.flat ? src.tex : !this.slowWay && !(v['_Linear'] as number) ? this.flat(src) : null;
    for (const [w, h] of sizes) { const last = down.at(-1), d = this.take(w, h, true); this.pass(last ? 'glowDown' : flat ? 'glowPickFlat' : 'glowPick', d, { ...v, _MainTex: last?.tex ?? flat ?? src.tex, _Texel: texel(last ?? (from ? src : { w: W, h: H })) }); down.push(d); }
    const side = (t: Target, w: number) => { const s = this.take(w, t.h, true); this.pass('glowSide', s, { _MainTex: t.tex, _Texel: texel(t), _Spread: spread }); return s; };
    let cur = down.pop()!;
    while (down.length) { const finer = down.pop()!, up = this.take(finer.w, finer.h, true), small = finer.w <= 480 && !this.slowWay, s = small ? cur : side(cur, finer.w); this.pass(small ? 'glowBoth' : 'glowUp', up, { _MainTex: s.tex, _Finer: finer.tex, _Texel: texel(cur), _Spread: spread, _More: down.length ? 0 : from }); this.free(cur, finer); if (!small) this.free(s); cur = up; }
    const at = texel(cur);
    let light: Target;
    if (this.slowWay) light = side(cur, src.w);
    else { const s = side(cur, cur.w); light = this.take(cur.w, cur.h, true); this.pass('glowSpread', light, { _MainTex: s.tex, _Texel: texel(cur), _Spread: spread }); this.free(s); }
    this.free(cur);
    return { light, texel: at, spread, flat };
  }
  /** Every snowflake as a small square: their light, added up. null = too many small cells, the long way is better. */
  private flakes(v: Record<string, V>, w: number, h: number): Target | null {
    const n = (k: string): number => v['_' + k] as number, t = (v['_T'] as number) * n('speed') + n('evolution'), go = 2 * ((Math.sin(t * 0.5) * 0.5 + 0.5) * 0.2 - t * 0.25), A = w / h, gl = this.gl;
    const grids = [0, 1, 2, 3, 4].map(l => { const x = l * 0.2 - go * n('direction_z') * 0.1, z = x - Math.floor(x), per = (Math.max(z, 0.001) * 10 * 1.001) / Math.max(n('scale'), 0.01); return [Math.ceil(Math.max(A, 1) * per) + 2, Math.ceil(Math.max(1 / A, 1) * per) + 2] as const; });
    if (grids.reduce((s, [a, b]) => s + a * b, 0) > 40000) return null;
    const out = this.take(w, h, true, true), g = this.grain();
    this.clear(out);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    grids.forEach(([cols, rows], l) => this.shapes('flakes', out, { ...v, _Layer: l, _Cols: cols, _NoiseTex: g.noise }, cols * rows * 6));
    gl.disable(gl.BLEND);
    return out;
  }
  private table: { tex: WebGLTexture; fb: WebGLFramebuffer } | null = null;
  private starLight(v: Record<string, V>, w: number, h: number): Target | null {
    const gl = this.gl, amount = v['_amount'] as number, layers = Math.min(20, Math.ceil(amount - 1e-6)), A = w / h, size = (l: number): [number, number] => { const big = 15 - (14 * l) / amount; return [Math.ceil(A * big) + 1, Math.ceil(big) + 1]; };
    if (layers < 1 || size(0)[0] > 30 || size(0)[1] > 22) return null;
    if (!this.table) {
      const tex = this.texture(), fb = gl.createFramebuffer()!;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 32, 480, 0, gl.RGBA, gl.FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.table = { tex, fb };
    }
    this.pass('starTable', { ...this.table, w: 32, h: 480, float: true }, v);
    const out = this.take(w, h, true, true), k = 1080 / Math.min(w, h);
    this.clear(out);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let l = 0; l < layers; l++) { const [cols, rows] = size(l); this.shapes('stars', out, { ...v, _Table: this.table.tex, _Layer: l, _Cols: cols, _Size: [w * k, h * k, 0, 0] }, cols * rows * 6); }
    gl.disable(gl.BLEND);
    return out;
  }
  private readonly whole: boolean;
  private flyRow: { tex: WebGLTexture; fb: WebGLFramebuffer } | null = null;
  private flies(v: Record<string, V>): WebGLTexture {
    const gl = this.gl;
    if (!this.flyRow) {
      const tex = this.texture(), fb = gl.createFramebuffer()!;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 300, 1, 0, gl.RGBA, gl.FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.flyRow = { tex, fb };
    }
    this.pass('flies', { ...this.flyRow, w: 300, h: 1, float: true }, v);
    return this.flyRow.tex;
  }
  private bendBy(e: Effect): number { return Math.abs(e.num('amplitude')) * (e.def.fields.some(f => f.key === 'scale') ? e.num('scale') : 1); }
  /** Bent by a small map. Strong ones would show its steps: in an export those are worked out at every point. */
  private bends(e: Effect): boolean { return BENDS.includes(e.def.type) && this.half && !this.slowWay && (this.detail < 1 || this.bendBy(e) <= 0.35); }
  private bendOf(e: Effect, v: Record<string, V>, w: number, h: number, now: number): WebGLTexture {
    const mw = this.detail < 1 ? 256 : Math.max(256, Math.round(w / (this.bendBy(e) > 0.06 ? 2 : 5))), at = [e.key, mw, now, look.version].join(), k = 1080 / Math.min(w, h);
    if (this.bendKey !== at || !this.bendMap) { this.free(this.bendMap); this.bendMap = this.take(mw, Math.max(16, Math.round((mw * h) / w)), true); this.pass(e.def.type + 'Map', this.bendMap, { ...v, _Size: [w * k, h * k, 0, 0] }); this.bendKey = at; }
    return this.bendMap.tex;
  }
  private bendMap: Target | null = null;
  private bendKey = '';
  private ponds = new Map<string, { tick: number; now: Target; old: Target }>();
  /** The rippling surface at a time, stepped 60 times a second from still water. Going on = the next steps; any other time =
   *  again from long enough before that nothing older can be seen, so preview and export show the same water. */
  private pond(v: Record<string, V>, w: number, h: number, time: number): WebGLTexture {
    const cut = Math.max(1, Math.round(v['_scale'] as number)), k = 1080 / Math.min(w, h), gw = Math.max(8, Math.round((w * k) / cut)), gh = Math.max(8, Math.round((h * k) / cut)), tick = Math.max(0, Math.round(time * 60)), damp = 1 - (1 - (v['_duration'] as number)) * 0.1, reach = Math.min(720, Math.ceil(Math.log(0.004) / Math.log(Math.sqrt(Math.min(damp, 0.985)))));
    const key = [gw, gh, v['_amount'], v['_width'], v['_duration'], v['_seed']].join(), old = this.ponds.get(key), p = old ?? { tick: -1, now: this.take(gw, gh, true), old: this.take(gw, gh, true) };
    this.ponds.delete(key); this.ponds.set(key, p);
    if (this.ponds.size > 3) { const [first, gone] = [...this.ponds][0]!; this.ponds.delete(first); this.free(gone.now, gone.old); }
    let from = p.tick + 1, fresh = false;
    if (!old || tick < p.tick || tick - p.tick > reach) { from = Math.max(0, tick - reach); fresh = true; }
    for (let i = from; i <= tick; i++, fresh = false) { [p.now, p.old] = [p.old, p.now]; this.pass('pond', p.now, { ...v, _Pond: p.old.tex, _Grid: [gw, gh, 0, 0], _Tick: i / 60, _Fresh: fresh ? 1 : 0 }); }
    p.tick = tick;
    return p.now.tex;
  }
  /** Water Caustics 3's tile: the bent rays drawn as a net that shines where it is pulled together. */
  private causticLight(v: Record<string, V>, time: number): Target {
    const gl = this.gl, l = lightWater(this.detail < 1 ? { ...v, _resolution: Math.min(3, v['_resolution'] as number) } : v, time), tile = this.take(1024, 1024, true), edge = Math.ceil(l.cells * 0.08), side = l.cells + 1 + edge * 2;
    this.clear(tile);
    l.etas.forEach((eta, i) => {
      const bend = this.take(l.cells, l.cells);
      this.pass('bend', bend, { ...l.values, _Eta: eta });
      if (l.etas.length > 1) gl.colorMask(i === 0, i === 1, i === 2, true);
      this.shapes('light', tile, { ...l.values, _Bend: bend.tex, _Edge: edge, _Side: side }, 0, side);
      gl.colorMask(true, true, true, true);
      this.free(bend);
    });
    return tile;
  }
  private particleMesh(): WebGLVertexArrayObject {
    if (this.specks) return this.specks;
    const d: number[] = [];
    for (let i = 0; i < 400; i++) for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) d.push(x!, y!, i);
    return (this.specks = this.mesh(new Float32Array(d), 3));
  }
  /** where = the part that can hold anything (canvas px from the top left); the rest is left alone. */
  private over(tex: WebGLTexture, dst: Target, alpha = 1, where: Rect | null = null): void { // premultiplied
    if (alpha <= 0.001) return;
    const gl = this.gl;
    if (where) { const x = Math.max(0, Math.floor(where.x)), y = Math.max(0, Math.floor(where.y)), r = Math.min(dst.w, Math.ceil(where.x + where.w)), b = Math.min(dst.h, Math.ceil(where.y + where.h)); if (r <= x || b <= y) return; gl.enable(gl.SCISSOR_TEST); gl.scissor(x, dst.h - b, r - x, b - y); }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (alpha >= 1) this.pass('copy', dst, { _MainTex: tex }); else this.pass('faint', dst, { _MainTex: tex, _Faint: Math.min(1, alpha) });
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
  }
  private upload(tex: WebGLTexture, src: Picture): void {
    const gl = this.gl;
    if (src instanceof ImageBitmap) { const c = new OffscreenCanvas(src.width, src.height); c.getContext('2d')!.drawImage(src, 0, 0); src = c; } // browsers do not turn a bitmap over: photos stood on their head
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  // ---------------------------------------------------------------- video effects
  private settings(e: Effect, w: number, h: number, t: { [k: string]: number }, zoom: number, lin: boolean): Record<string, V> {
    const out: Record<string, V> = { ...t, _Zoom: zoom, _Res: 1, _Linear: lin ? 1 : 0, _Aspect: w / h, _MainTex_TexelSize: [1 / w, 1 / h, w, h] };
    for (const f of e.def.fields) {
      const name = '_' + f.key;
      if (f.kind === 'number') out[name] = e.num(f.key) * (f.unit === '%' ? 0.01 : 1);
      else if (f.kind === 'choice') out[name] = f.options.indexOf(e.raw(f.key));
      else if (f.kind === 'color') out[e.def.node ? name + '_rgb' : name] = gamma(e.raw(f.key));
    }
    // Where it drifts to. Never sin(_direction) times the time in a shader: graphics chips round sin differently from the compiler (export writes settings in), and the time makes that grow.
    const way = ((out['_direction'] as number | undefined) ?? 0) * (Math.PI / 180);
    out['_Way'] = [Math.cos(way), Math.sin(way)];
    return out;
  }
  private grains: { noise: WebGLTexture; rain: WebGLTexture } | null = null;
  private frost: { ice: WebGLTexture; grown: WebGLTexture } | null = null;
  private crack: WebGLTexture | null = null;
  private image(w: number, h: number, px: Uint8Array, wrap: boolean): WebGLTexture { const gl = this.gl, t = this.texture(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, px); if (wrap) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT); } return t; }
  /** Repeating pictures of our own that some effects are made of; worked out once. */
  private grain(): { noise: WebGLTexture; rain: WebGLTexture } {
    const gl = this.gl, make = (n: number, px: Uint8Array) => { const t = this.texture(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT); return t; };
    return (this.grains ??= { noise: make(256, noisePixels()), rain: make(SHEET, rainSheet()) });
  }
  /** 1 = everything as exported. Less: heavy effects are worked out on a smaller copy (preview while it moves). */
  detail = 1;
  private inMask: Record<string, V> | null = null;
  /** For tests: everything the long way. */ slowWay = false;
  private shrunk(src: Target): Target {
    const w = Math.max(16, Math.round(src.w * this.detail)), h = Math.max(16, Math.round(src.h * this.detail)), out = this.take(w, h);
    if (this.detail < 0.5) { const half = this.take(src.w >> 1, src.h >> 1); this.pass('copy', half, { _MainTex: src.tex }); this.pass('copy', out, { _MainTex: half.tex }); this.free(half); } else this.pass('copy', out, { _MainTex: src.tex });
    return out;
  }
  /** Effects one after another; takes the frame and gives the new one. */
  private chain(list: readonly Effect[], frame: Target, t: { [k: string]: number }, last = false): Target {
    const next = (e: Effect, x: Target): Target => { const n = this.apply(e, x, t); this.free(x); return n; };
    let before: Target | null = null, after: Target | null = null;
    const merge = (): void => {
      if (!before || !after) return;
      const n = this.take(frame.w, frame.h);
      this.pass('merge', n, { _MainTex: frame.tex, _Before: before.tex, _After: after.tex });
      this.free(frame, before, after);
      frame = n; before = after = null;
    };
    for (let i = 0; i < list.length; i++) {
      const e = list[i]!, bend = list[i + 1];
      if (this.detail >= 1 && !this.slowWay && this.half && e.def.type === 'nvSnowFlake' && bend && !e.mask && !bend.mask && this.bends(bend)) { // snow and the bend after it: one step
        const v: Record<string, V> = { ...this.settings(e, frame.w, frame.h, t, 1, false) }, flakes = this.flakes(v, frame.w, frame.h);
        if (flakes) {
          this.stable = null;
          const b: Record<string, V> = this.settings(bend, frame.w, frame.h, t, 1, false), n = this.take(frame.w, frame.h);
          this.pass('warpFlakes', n, { ...b, _color_rgb: v['_color_rgb']!, _MainTex: frame.tex, _Flakes: flakes.tex, _Shift: this.bendOf(bend, b, frame.w, frame.h, t['_T'] ?? 0) });
          this.free(frame, flakes); frame = n; i++;
          continue;
        }
      }
      this.direct = last && i === list.length - 1 && this.detail >= 1 && !this.slowWay && !!NATURE[e.def.type];
      const after1 = list[i + 1];
      this.asLight = this.detail >= 1 && !this.slowWay && !!NATURE[e.def.type] && after1?.def.type === 'nvGlow' && !after1.mask && !frame.flat && e.def.type !== 'nvGlow' && !MANY.has(e.def.type); // (there is one such sheet: never read and written at once, as with several glows in a row)
      const type = e.def.type, adds = COVERS.has(type) && e.raw('blend_mode') !== 'Overlay';
      if (this.detail >= 1 || !(LIGHT.has(type) || adds)) {
        frame = next(e, frame);
        if (before && after) { before = next(e, before); after = next(e, after); } // what was worked out small is bent or coloured along
      } else {
        before ??= this.shrunk(frame);
        after = after ? next(e, after) : this.apply(e, before, t);
      }
      this.direct = this.asLight = false;
    }
    merge();
    return frame;
  }
  /** Pictures that turn: kept on the graphics chip, so nothing is drawn anew for them. */
  private readonly sprites = new Map<string, { tex: WebGLTexture; w: number; h: number }>();
  private sprite(e: ProjectElement, dst: Target, time: number, light = 1): void {
    const img = this.pictures(e.mediaAssetId), gl = this.gl;
    if (!img) return;
    const key = e.mediaAssetId + (e.tint ? e.color : '');
    let s = this.sprites.get(key);
    if (!s) {
      if (this.sprites.size > 6) { for (const x of this.sprites.values()) gl.deleteTexture(x.tex); this.sprites.clear(); }
      const tex = this.texture();
      this.upload(tex, (e.tint ? inColour(img, e.mediaAssetId, e.color) : img) as Picture);
      gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      this.sprites.set(key, (s = { tex, w: img.width, h: img.height }));
    }
    const W = Math.min(dst.w, dst.h) * 0.22 * Math.max(0.1, e.size), a = (turned(e, time) * Math.PI) / 180;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.shapes('sprite', dst, { _MainTex: s.tex, _At: [e.x * dst.w, e.y * dst.h, W / 2, (W * s.h) / s.w / 2], _Turn: [Math.cos(a), Math.sin(a), e.opacity * light, 0], _Frame: [dst.w, dst.h, 0, 0] }, 6);
    gl.disable(gl.BLEND);
  }
  /** Things that move: drawn once each, then only placed anew. */
  private readonly tiles = new Map<string, { tex: WebGLTexture; w: number; h: number; scale: number; key: string }>();
  private moving(doc: ProjectDocument, e: ProjectElement, dst: Target, time: number, end: number, live: boolean): void {
    const gl = this.gl, { move, x: _x, y: _y, opacity: _o, angle: _a, start: _s, end: _e, layer: _l, spin: _p, ...looks } = e, big = move?.path.length ? Math.max(...move.path.map(m => m.size)) : e.size;
    const key = JSON.stringify([looks, big, e.kind === 'surah' ? surahOf(doc, e) : 0, fonts.version, dst.w, dst.h]);
    let s = this.tiles.get(e.id);
    if (s?.key !== key) {
      const t = thingTile(doc, e, dst.w, dst.h, this.pictures);
      if (!t) return;
      const tex = s?.tex ?? this.texture();
      this.upload(tex, t.canvas);
      gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      this.tiles.set(e.id, (s = { tex, w: t.canvas.width, h: t.canvas.height, scale: t.scale, key }));
      for (const [id, x] of this.tiles) if (id !== e.id && !doc.elements.some(q => q.id === id)) { gl.deleteTexture(x.tex); this.tiles.delete(id); }
    }
    const p = thingPose(e, time, end, live), side = Math.min(dst.w, dst.h), k = Math.max(0.1, p.size) / Math.max(0.1, e.size) / s.scale, a = ((p.angle + turned(e, time)) * Math.PI) / 180, light = Math.min(1, Math.max(0, p.alpha)) * e.opacity * elementLight(e, time, end);
    if (light <= 0.001 || !p.sx || !p.sy) return;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.shapes('sprite', dst, { _MainTex: s.tex, _At: [p.x * dst.w + p.dx * side, p.y * dst.h + p.dy * side, (s.w * k * p.sx) / 2, (s.h * k * p.sy) / 2], _Turn: [Math.cos(a), Math.sin(a), light, 0], _Frame: [dst.w, dst.h, 0, 0] }, 6);
    gl.disable(gl.BLEND);
  }
  private apply(e: Effect, src: Target, t: { [k: string]: number }, zoom = 1, lin = false): Target {
    const { w, h } = src, m = e.mask, shape = m && { _At: [m.x, 1 - m.y, m.w, m.h], _Look: [m.feather, m.round, m.opacity, 0], _Shape: SHAPES.indexOf(m.shape), _Sides: Math.max(3, m.sides), _Angle: (m.angle * Math.PI) / 180, _Aspect: w / h, _Linear: lin ? 1 : 0, _Invert: m.invert ? 1 : 0, _Px: 1.5 / Math.min(w, h) };
    if (this.fixed && e.def.type !== 'nv8Bit') { // (its palette is slower written in)
      const v = { ...this.settings(e, w, h, {}, zoom, lin), ...skipOf(m), ...shape, _SkipHow: m ? skipOf(m)['_SkipHow'] ?? 0 : 0, _Size: [(w * 1080) / Math.min(w, h), (h * 1080) / Math.min(w, h), 0, 0] } as Record<string, V>;
      for (const k of ['_Res', '_Zoom', '_MainTex_TexelSize', ...(v['_drift'] ? ['_evolution'] : [])]) delete v[k];
      this.stable = { id: e.key + lin + w + 'x' + h + look.version, values: v };
    }
    if (!shape) { const all = this.effect(e, src, t, zoom, lin); this.stable = null; return all; }
    this.inMask = !this.slowWay && NATURE[e.def.type] ? shape : null;
    const all = this.effect(e, src, t, zoom, lin), done = !!this.inMask;
    this.inMask = this.stable = null;
    if (done) return all;
    const dst = this.take(w, h, src.float);
    this.pass('mask', dst, { ...shape, _MainTex: src.tex, _Effect: all.tex });
    this.free(all);
    return dst;
  }
  private effect(e: Effect, src: Target, t: { [k: string]: number }, zoom: number, lin: boolean): Target {
    const { w, h } = src, direct = this.direct && !!NATURE[e.def.type], dst = direct ? this.screen : this.asLight ? this.flatFor(w, h) : this.take(w, h, src.float), v: Record<string, V> = { ...this.settings(e, w, h, t, zoom, lin), _MainTex: src.tex };
    if (v['_drift']) v['_evolution'] = (v['_evolution'] as number) + (v['_drift'] as number) * Math.max(0, (t['_T'] ?? 0) - e.start);
    const file = e.def.node ? 'AyahNodeFx.' : 'AyahVideoFx.';
    if (NATURE[e.def.type]) {
      const skip = this.slowWay ? {} : skipOf(e.mask);
      if (this.bends(e)) {
        this.pass(this.inMask ? 'warp+mask' : 'warp', dst, { ...v, ...skip, ...this.inMask, _Shift: this.bendOf(e, v, w, h, t['_T'] ?? 0) });
        return dst;
      }
      const g = this.grain(), k = 1080 / Math.min(w, h), now = t['_T'] ?? 0, more: Record<string, V> = {}, used: Target[] = [];
      let key = e.def.type;
      if (e.def.type === 'nvGlow') { const l = this.light(src, v, w * k, h * k); used.push(l.light); Object.assign(more, { _Light: l.light.tex, _Texel: l.texel, _Spread: l.spread, ...(l.flat ? { _Flat: l.flat, _HasFlat: src.flat ? 2 : 1 } : {}) }); if (!this.slowWay) key = 'nvGlowFast'; }
      else if (e.def.type === CAMERA) { const c = cameraAt(e, now, w / h), a = (c.angle * Math.PI) / 180, q = c.window, rgb = e.raw('around'); more['_Cam'] = [c.x, c.y, c.zoom, q ? 1 : 0]; more['_Win'] = q ? [q.hx, q.hy, q.r, q.soft] : [9, 9, 0, 0]; more['_Around'] = e.raw('behind') === 'Blurred video' ? [0, 0, 0, 1] : e.raw('behind') === 'Black' ? [0, 0, 0, 0] : [...[1, 3, 5].map(i => parseInt(rgb.slice(i, i + 2), 16) / 255), 0]; more['_Tilt'] = [Math.cos(a), Math.sin(a), 0, 0]; }
      else if (e.def.type === 'nvFrost2') { this.frost ??= { ice: this.image(ICE, ICE, ice(), true), grown: this.image(FROST_W, FROST_H, frost(), false) }; more['_IceTex'] = this.frost.ice; more['_FrostTex'] = this.frost.grown; }
      else if (e.def.type === 'nvCrackedGlass') more['_CrackTex'] = this.crack ??= this.image(CRACK_W, CRACK_H, cracks(), false);
      else if (e.def.type === 'nvRandomRipples') more['_Pond'] = this.pond(v, w, h, now);
      else if (e.def.type === 'nvWaterCaustics3') { const l = this.causticLight(v, now); used.push(l); more['_Light'] = l.tex; }
      else if (e.def.type === 'nvRaindropPro') {
        const wide = 10 * Math.max(0.05, e.num('scale')); more['_View'] = w >= h ? [wide, (wide * h) / w, 0, 0] : [(wide * w) / h, wide, 0, 0];
        const parts = this.detail < 1 ? 12 : 24;
        if (v['_enable_trail']) { const l = this.take(w, h); used.push(l); this.clear(l); this.shapes('trails', l, { ...v, ...more, _Parts: parts }, Math.min(2000, Math.ceil(e.num('amount') * e.num('start_lifetime_y')) + 1) * parts * 6); more['_Trail'] = l.tex; }
        if (v['_enable_trail2'] && !this.slowWay) { const l = this.take(w >> 1, h >> 1, false, true), gl = this.gl; /* soft and faint: half the size is enough */ used.push(l); this.clear(l); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); this.shapes('streaks', l, v, 60); gl.disable(gl.BLEND); more['_Streaks'] = l.tex; }
        if (!this.slowWay) key = 'nvRaindropProFast';
      } else if (e.def.type === 'nvSnowFlake' && this.half && !this.slowWay) { const l = this.flakes(v, w, h); if (l) { used.push(l); more['_Flakes'] = l.tex; key = 'flakesOn'; } }
      else if (e.def.type === 'nvFireFlies' && this.whole && !this.slowWay) { more['_Flies'] = this.flies(v); key = 'nvFireFliesFast'; }
      else if (e.def.type === 'nvStarChain' && this.whole && !this.slowWay) { const l = this.starLight(v, w, h); if (l) { used.push(l); more['_Stars'] = l.tex; key = 'starsOn'; } }
      else if (e.def.type === 'nvSmoke' && this.half && !this.slowWay) { const l = this.take(w >> 1, h >> 1, true); used.push(l); this.pass('smokeMap', l, v); more['_Smoke'] = l.tex; key = 'smokeOn'; }
      if (MANY.has(key) && !lin && !this.slowWay) { more['_Flat'] = src.flat ? src.tex : this.flat(src); key += '+flat'; }
      this.pass(this.inMask ? key + '+mask' : key, dst, { ...v, ...more, ...skip, ...this.inMask, _NoiseTex: g.noise, _RainTex: g.rain, _Size: this.detail < 1 && e.def.type === 'nvGlitchPrism' ? [w * k * 0.4, h * k * 0.4, 0, 0] : [w * k, h * k, 0, 0] });
      this.free(...used);
    }
    else if (e.def.type === 'fxBlur') this.blur(src, dst, e.num('amount') / 100);
    else if (!e.def.node && e.def.pass >= 8 && e.def.pass <= 10) {
      this.pass('copy', dst, { _MainTex: src.tex });
      this.pass(file + e.def.pass, dst, { ...v, hlslcc_mtx4x4unity_ObjectToWorld: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], hlslcc_mtx4x4unity_MatrixVP: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, -1, -1, 0, 1] }, true);
    } else this.pass(file + e.def.pass, dst, v);
    return dst;
  }
  /** Worked out on a small copy (270 px short edge): the same look at every output size, and cheap. */
  private blur(src: Target, dst: Target, amount: number): void {
    const s = Math.min(1, 270 / Math.min(src.w, src.h)), w = Math.max(1, Math.round(src.w * s)), h = Math.max(1, Math.round(src.h * s));
    const half = this.take(Math.max(w, src.w >> 1), Math.max(h, src.h >> 1)), a = this.take(w, h), b = this.take(w, h), tap = (amount * 0.035 * Math.min(w, h)) / (2 * Math.sqrt(3));
    this.pass('copy', half, { _MainTex: src.tex });
    this.pass('copy', a, { _MainTex: half.tex });
    for (let i = 0; i < 3; i++) {
      this.pass('AyahVideoFx.6', b, { _MainTex: a.tex, _Step: [tap / w, 0, 0, 0] });
      this.pass('AyahVideoFx.6', a, { _MainTex: b.tex, _Step: [0, tap / h, 0, 0] });
    }
    this.pass('AyahVideoFx.7', dst, { _MainTex: src.tex, _BlurTex: a.tex, _Mix: Math.min(1, amount * 8) });
    this.free(half, a, b);
  }

  // ---------------------------------------------------------------- captions
  private sheet(s: Sheet, key: string, w: number, h: number, draw: (ctx: OffscreenCanvasRenderingContext2D) => boolean): boolean {
    if (s.key === key) return false;
    s.key = key;
    if (s.ctx.canvas.width !== w || s.ctx.canvas.height !== h) { s.ctx.canvas.width = w; s.ctx.canvas.height = h; } else s.ctx.clearRect(0, 0, w, h);
    s.any = draw(s.ctx);
    if (s.any) this.upload(s.tex, s.ctx.canvas);
    return true;
  }
  private box(r: Rect | undefined, w: number, h: number): number[] { return r && r.w > 0 && r.h > 0 ? [r.x / w, 1 - (r.y + r.h) / h, r.w / w, r.h / h] : [0, 0, 1, 1]; }

  /** The caption's layout, worked out once for as long as nothing in it changes. */
  private laid({ doc, caption: c, placement }: FrameInput, w: number, h: number): Layout | null {
    if (!c) { this.keys.layout = ''; return (this.layout = null); }
    const lk = layoutKey(doc, c, w, h) + JSON.stringify(placement ?? c.placement ?? doc.captionPlacement);
    if (lk !== this.keys.layout) { this.layout = layoutCaption(doc, c, w, h, placement); this.keys.layout = lk; }
    return this.layout;
  }
  private rested: { key: string; from: Layout | null; to: Layout | null; end: number; next: number } | null = null;
  /** Between two captions (the reciter breathes) the background goes on from where the camera left it to where it starts again. */
  private pauseShot(doc: ProjectDocument, input: FrameInput, w: number, h: number): CamShot | null {
    const clip = captionClipAt(doc, input.time);
    if (!clip) return null;
    const t = input.time - clip.timelineStart + clip.sourceIn, key = [clip.id, look.version, w, h].join();
    if (!this.rested || this.rested.key !== key || t < this.rested.end || t > this.rested.next) {
      const all = doc.manualCaptions.some(c => c.mediaId === clip.id) ? spoken(doc, clip.id) : [], a = all.findLast(c => c.end <= t + 1e-6), b = all.find(c => c.start > t), lay = (c?: Caption) => { const l = c && filmOn(doc, c) ? layoutCaption(doc, c, w, h) : null; return l?.follow?.film && l.follow.film.depth > 0 ? l : null; };
      this.rested = { key, from: lay(a), to: lay(b), end: a?.end ?? -Infinity, next: b?.start ?? Infinity };
    }
    const { from, to, end, next } = this.rested, a = from ? behind(from.follow!.film!, this.filmShot(from, from.follow!.length)) : null, b = to ? behind(to.follow!.film!, this.filmShot(to, 0)) : null;
    if (!a && !b) return null;
    const long = Math.min(2, next - end), k = !Number.isFinite(long) || long <= 0 ? 1 : Math.min(1, Math.max(0, (t - end) / long));
    if (!a) return b;
    return b ? between(a, b, k * k * (3 - 2 * k)) : a;
  }
  private readonly gone: { key: string; l: Layout | null } = { key: '', l: null };
  /** The caption the film camera still flies out of, laid out once. */
  private left(doc: ProjectDocument, l: Layout, w: number, h: number): Layout | null {
    const c = flownFrom(doc, l), key = c ? layoutKey(doc, c, w, h) : '';
    if (key !== this.gone.key) { this.gone.key = key; this.gone.l = c ? layoutCaption(doc, c, w, h) : null; }
    return this.gone.l;
  }
  /** What the camera does between two moments, as the shutter sees it; null = too little to blur. */
  private smear(a: CamShot, b: CamShot, edge: boolean, ratio: number): number[] | null {
    const ln = Math.log(b.zoom / a.zoom), z = Math.sqrt(a.zoom * b.zoom), t = ((a.angle + b.angle) * Math.PI) / 360, dx = (b.x - a.x) * z, dy = (b.y - a.y) * z, x = -(dx * Math.cos(t) + (dy / ratio) * Math.sin(t)), y = dy * Math.cos(t) - dx * ratio * Math.sin(t); // the way on the screen, also when the camera is turned
    return Math.abs(x) + Math.abs(y) + Math.abs(ln) * 0.5 < 0.0025 ? null : [x, y, ln, edge ? 1 : 0];
  }
  private smeared(tex: WebGLTexture, s: number[] | null, w: number, h: number): Target | null { if (!s) return null; const t = this.take(w, h); this.pass('smear', t, { _MainTex: tex, _Smear: s }); return t; }
  /** The flat words put on the round wall. */
  private onWall(tex: WebGLTexture, l: Layout, at: number, w: number, h: number): Target {
    const f = l.follow!.film!, wall = f.wall!, t = this.take(w, h), [x, y] = wallAxis(f.eye, wall.kind), p = wallSheet(l)!, shot = this.filmShot(l, at);
    if (wall.kind === 'carved') { // the meanings stay flat: they are too small to be cut
      const cut = l.under.length ? (Math.min(...l.under.map(q => q.y - q.px)) - shot.y * h) * shot.zoom + h / 2 : h;
      this.pass('carved', t, { _MainTex: tex, _Aspect: w / h, _Axis: [x, 1 - y, wall.bend, 1 - cut / h] });
      return t;
    }
    this.pass('wall', t, { _MainTex: tex, _Aspect: w / h, _Wall: [wall.way, wallRadius(wall, shot.zoom / Math.exp(f.steady)), EYE_FAR, p.wide], _Axis: [x, 1 - y, p.up, wall.slope], _Kind: wall.kind === 'dome' ? 1 : wall.kind === 'floor' ? 2 : 0 });
    return t;
  }
  /** The words of the film camera, blurred by its own way, bent in depth when asked for. Text on its sheet as `paper` says. */
  private filmed(tex: WebGLTexture, l: Layout, a: number, b: number, at: number, w: number, h: number): Target | null {
    const wall = wallSheet(l), s = b > a ? this.smear(this.filmShot(l, a), this.filmShot(l, b), false, w / h) : null;
    if (!wall) return this.smeared(tex, s, w, h);
    const soft = this.smeared(tex, s && [s[0]! / wall.wide, s[1]! / (1 + wall.up), s[2]!, 0], ...sheetSize(wall, w, h)), out = this.onWall(soft?.tex ?? tex, l, at, w, h);
    this.free(soft);
    return out;
  }
  /** The film camera at a moment of the caption, on the text and on what lies behind it. */
  private filmShot(l: Layout, at: number): CamShot { return motionOf(l, at)!.follow!.shot; }
  private backShot(doc: ProjectDocument, l: Layout, at: number, w: number, h: number): CamShot {
    const f = l.follow!.film!, own = behind(f, this.filmShot(l, at)), over = f.fly ? FLIGHT * 1.4 : Math.min(1.5, l.follow!.length * 0.8), was = at < over ? this.left(doc, l, w, h) : null;
    if (!was?.follow?.film) return own;
    const long = was.follow.length, k = Math.min(1, Math.max(0, at / over));
    return between(behind(was.follow.film, this.filmShot(was, long + Math.min(at, FLIGHT))), own, k * k * (3 - 2 * k)); // one background, one movement: no jump from phrase to phrase
  }
  private captions(base: Target, input: FrameInput): Target {
    const { doc, caption: c } = input, { w, h } = base;
    const l = this.laid(input, w, h), lk = this.keys.layout;
    if (!c || !l) return base;
    const real = motionOf(l, input.local), still = (p: Pose): boolean => !p.x && !p.y && p.sx === 1 && p.sy === 1 && !p.angle;
    // Every one that is on now, the front one last. Several of one kind work one after another.
    const { rows } = thingLayers(doc), at = (e: Effect) => rows.get(FX + e.key) ?? 0, on = (type: string): Effect[] => effectKeys(doc, type, c).filter(k => effectOnNow(doc, k, input.time)).map(k => resolveEffect(doc, k, c)).sort((a, b) => at(b) - at(a));
    const golds = on('textGold'), sweeps = on('textSweep'), glitches = on('textGlitch'), glows = on('textGlow');
    const textFx = !!(golds.length + sweeps.length + glitches.length + glows.length) || doc.overlays.some(o => o.enabled && getOv(o.values, 'layer') === TEXT_ONLY);
    // A caption that only fades is written once and laid on fainter, not written anew for every picture.
    const fades = !!real && !real.follow && !real.ar && !real.tr && still(real.arabic) && still(real.translation) && !textFx && !l.ar.style.on('textBox') && !l.tr?.style.on('textBox');
    const m = fades ? null : real, key = lk + motionKey(m), round = m?.follow ? wallSheet(l) : null;
    const changed = [this.sheet(this.text.ar, key, ...sheetSize(round, w, h), ctx => { if (round) drawFlat(ctx, l, m, round); else drawArabic(ctx, l, m); return true; }), this.sheet(this.text.tr, key, w, h, ctx => { drawTranslation(ctx, l, m); return !!l.tr; })].some(Boolean);
    const ar = this.text.ar, tr = this.text.tr;
    const off = (type: string): Effect => new Effect(effectDef(type)!, false, sampleEffect(effectDef(type)!).map), fx = { glow: glows.at(-1) ?? off('textGlow'), sweep: sweeps[0] ?? off('textSweep'), gold: golds[0] ?? off('textGold'), glitch: glitches[0] ?? off('textGlitch') };
    const shared = SHARED.flatMap(d => doc.overlays.filter(o => o.type === d.type && effectShows(o, input.time)).map(o => resolveEffect(doc, effectKey(o), c))).filter(e => e.raw('layer') === TEXT_ONLY).filter(e => e.onArabic || (tr.any && e.onTranslation));
    shared.sort((a, b) => at(b) - at(a));
    if (!shared.length && !Object.values(fx).some(e => e.enabled)) {
      const near = (b: { reach: Rect; size: number }): Rect | null => (m ? null : { x: b.reach.x - b.size - h * 0.12, y: b.reach.y - b.size - h * 0.12, w: b.reach.w + b.size * 2 + h * 0.24, h: b.reach.h + b.size * 2 + h * 0.24 }); // shadow, line and overhanging marks
      const film = l.follow?.film, local = input.local, open = (film?.blur ?? 0) / 40; // how long the shutter is open
      if (film && local !== null) {
        const was = l.follow!.film!.fly && local < FLIGHT ? this.left(doc, l, w, h) : null, long = was?.follow?.length ?? 0;
        if (was?.follow?.film) {
          const wm = motionOf(was, long + local);
          const oldRound = wallSheet(was);
          this.sheet(this.text.old, 'old' + this.gone.key + motionKey(wm), ...sheetSize(oldRound, w, h), ctx => { if (oldRound) drawFlat(ctx, was, wm, oldRound); else drawArabic(ctx, was, wm); return true; });
          const b = this.filmed(this.text.old.tex, was, long + Math.max(0, local - open / 2), long + local + open / 2, long + local, w, h);
          this.over(b?.tex ?? this.text.old.tex, base);
          this.free(b);
        }
        const b = this.filmed(ar.tex, l, Math.max(0, local - open / 2), local + open / 2, local, w, h);
        this.over(b?.tex ?? ar.tex, base);
        this.free(b);
      } else
        this.over(ar.tex, base, fades ? real.arabic.alpha : 1, l.ar.style.num('barLength') > 60 ? null : near(l.ar));
      if (tr.any && l.tr) this.over(tr.tex, base, fades ? real.translation.alpha : 1, l.tr.style.num('barLength') > 60 ? null : near(l.tr));
      return base;
    }
    const walled = round && input.local !== null ? this.onWall(ar.tex, l, input.local, w, h) : null, arTex = walled?.tex ?? ar.tex; // gold, glow and the others see the words already bent
    // Text in linear light: gold on the letters, glow kept while the text stands still, then sweep and glitch.
    const f = real?.follow?.shot, shownAt = (r: Rect): Rect => (l.follow?.film?.curve || round ? { x: 0, y: 0, w, h } : f ? { x: w / 2 + (r.x - f.x * w) * f.zoom, y: h / 2 + (r.y - f.y * h) * f.zoom, w: r.w * f.zoom, h: r.h * f.zoom } : r);
    const boxes = { _ArBox: this.box(shownAt(l.ar.rect), w, h), _TrBox: this.box(l.tr?.rect, w, h) }, who = (e: Effect, k = 1) => [e.onArabic ? k : 0, tr.any && e.onTranslation ? k : 0, 0, 0];
    const gk = key + look.version + [...golds, ...glows].map(e => e.key).join();
    if (changed || gk !== this.keys.glow || !this.kept.layer) {
      this.keys.glow = gk;
      this.free(this.kept.layer, this.kept.plain);
      this.kept = { layer: null, plain: null };
      const gAr = fx.glow.onArabic, gTr = tr.any && fx.glow.onTranslation, gold = { ...boxes, _Gold: who(fx.gold, fx.gold.num('strength') / 100), _GoldLight: linear(fx.gold.raw('light')), _GoldDark: linear(fx.gold.raw('dark')) };
      const letters = (a: boolean, b: boolean): Target => {
        let t = this.take(w, h, true);
        this.pass(GLOW + 0, t, { ...gold, _MainTex: a ? arTex : this.black, _TrTex: b ? tr.tex : this.black, _Which: [a ? 1 : 0, b ? 1 : 0, 0, 0] });
        for (const g of golds.slice(1)) { // another gold over the letters as they are now
          const n = this.take(w, h, true), [ka, kt] = who(g, g.num('strength') / 100);
          this.pass('goldAgain', n, { ...boxes, _MainTex: t.tex, _Aspect: w / h, _Which: [0, tr.any ? 1 : 0, 0, 0], _Gold: [a ? ka! : 0, b ? kt! : 0, 0, 0], _GoldLight: linear(g.raw('light')), _GoldDark: linear(g.raw('dark')) });
          this.free(t);
          t = n;
        }
        return t;
      };
      this.kept.plain = letters(!gAr, tr.any && !gTr);
      const lit = letters(gAr, gTr);
      this.kept.layer = gAr || gTr ? this.glow(lit, fx.glow) : lit;
      if (this.kept.layer !== lit) this.free(lit);
    }
    const t = input.time, again = Math.max(sweeps.length, glitches.length);
    /** The n-th sweep and the n-th glitch: one step does both. */
    const moving = (n: number): Record<string, V> => {
      const sweep = sweeps[n] ?? off('textSweep'), glitch = glitches[n] ?? off('textGlitch'), every = Math.max(0.5, sweep.num('every')), at = (t - Math.floor(t / every) * every) / Math.min(1.2, every), wide = 0.04 + 0.36 * (sweep.num('width') / 100), x0 = 1 + 2.5 * wide;
      return {
        _Sweep: at <= 1 ? who(sweep, sweep.num('strength') / 100) : [0, 0, 0, 0], _SweepAt: [x0 + (-2.5 * wide - x0) * at, wide, 0, 0], _SweepColor: linear(sweep.raw('color')),
        _Tear: who(glitch, glitch.num('strength') / 100), _Often: glitch.num('often') / 100, _Split: glitch.num('split') / 100,
      };
    };
    const kind = again ? '.TEXT_FX' : '', v: Record<string, V> = { ...boxes, _PlainTex: this.kept.plain!.tex, _LayerTex: this.kept.layer!.tex, _T: t, _Wide: w, _Aspect: w / h, ...moving(0) };
    const out = this.take(w, h), under = { _BaseTex: base.tex, _BaseRect: [0, 0, 1, 1], _BackColor: [0, 0, 0, 1] };
    if (!shared.length && again < 2) this.pass(GLOW + 6 + kind, out, { ...v, ...under });
    else { // effects that lie on the captions too: the same shader and time as on the video, so both move as one
      let text = this.take(w, h, true);
      this.pass(GLOW + 9 + kind, text, v);
      for (let n = 1; n < again; n++) { const more = this.take(w, h, true); this.pass(GLOW + 9 + kind, more, { ...v, ...moving(n), _PlainTex: this.black, _LayerTex: text.tex }); this.free(text); text = more; }
      for (const e of shared) {
        const a = e.onArabic, b = tr.any && e.onTranslation;
        if (a && (b || !tr.any)) { const n = this.apply(e, text, { _T: t }, 1, true); this.free(text); text = n; continue; }
        const one = this.take(w, h, true), other = this.take(w, h, true), joined = this.take(w, h, true);
        this.pass(GLOW + 10, one, { ...v, _MainTex: text.tex, _Part: a ? 1 : 0 });
        this.pass(GLOW + 10, other, { ...v, _MainTex: text.tex, _Part: a ? 0 : 1 });
        const alone = this.apply(e, one, { _T: t }, 1, true);
        this.pass(GLOW + 11, joined, { _MainTex: alone.tex, _PlainTex: other.tex });
        this.free(text, one, other, alone);
        text = joined;
      }
      this.pass(GLOW + 6, out, { ...v, ...under, _PlainTex: this.black, _LayerTex: text.tex });
      this.free(text);
    }
    this.free(base, walled);
    return out;
  }
  /** Node-style glow: a pyramid whose levels all add up. Always built for a 1080 short edge, so 720p and 1080p look alike. */
  private glow(src: Target, g: Effect): Target {
    const k = 1080 / Math.min(src.w, src.h);
    let w = Math.max(1, Math.round(src.w * k * 0.5)), h = Math.max(1, Math.round(src.h * k * 0.5));
    const v = Math.min(10, Math.max(1, g.num('scattering'))) + Math.log2(Math.max(2, w, h)) - 10, steps = Math.max(1, Math.floor(v)), levels = Math.min(steps + 1, 11), low = g.num('low');
    const set = { _Spread: v > 1 ? 0.5 + v - steps : 0.5, _Low: low, _High: Math.max(g.num('high'), low + 0.01), _Tint: linear(g.raw('color')) }, texel = (t: Target) => [1 / t.w, 1 / t.h, 0, 0];
    const down: Target[] = [];
    let last = src;
    for (let i = 0; i < levels; i++) {
      const d = this.take(w, h, true);
      this.pass(GLOW + (i ? 2 : 1), d, { ...set, _MainTex: last.tex, _Texel: texel(last) });
      down.push(d);
      last = d;
      w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
    }
    const sideways = (t: Target, width: number) => { const s = this.take(width, t.h, true); this.pass(GLOW + 7, s, { ...set, _MainTex: t.tex, _Texel: texel(t) }); return s; };
    let cur = down.pop()!;
    while (down.length) {
      const fine = down.pop()!, up = this.take(fine.w, fine.h, true), side = sideways(cur, fine.w);
      this.pass(GLOW + 3, up, { ...set, _MainTex: side.tex, _BaseTex: fine.tex, _Texel: texel(cur) });
      this.free(side, cur, fine);
      cur = up;
    }
    const out = this.take(src.w, src.h, true), side = sideways(cur, src.w);
    this.pass(GLOW + 5, out, { ...set, _MainTex: side.tex, _TextTex: src.tex, _Texel: texel(cur), _Intensity: Math.max(0, g.num('intensity')) });
    this.free(side, cur);
    return out;
  }

  // ---------------------------------------------------------------- frames
  resize(w: number, h: number): void { if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; this.pool.forEach(t => { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fb); }); this.pool = []; if (this.bendMap) { this.gl.deleteTexture(this.bendMap.tex); this.gl.deleteFramebuffer(this.bendMap.fb); } this.bendMap = null; this.bendKey = ''; } }

  private fit(input: Pick<FrameInput, 'picture' | 'pictureSize' | 'serial' | 'back' | 'cover' | 'blur'>, w: number, h: number): Target {
    const key = input.picture ? input.serial : null, [pw, ph] = input.pictureSize, r = pw / ph / (w / h), wide = [Math.max(1, r), Math.max(1, 1 / r)] as const, fw = input.cover ? wide[0] : Math.min(1, r), fh = input.cover ? wide[1] : Math.min(1, 1 / r);
    if (input.picture && key !== this.sourceKey) { this.upload(this.source, input.picture); this.sourceKey = key; }
    const base = this.take(w, h);
    this.pass('AyahVideoFx.0', base, { _MainTex: this.source, _BackColor: gamma(input.back), _Rect: input.picture ? [(1 - fw) / 2, (1 - fh) / 2, fw, fh] : [2, 2, 1, 1] });
    if (input.picture && input.blur && !input.cover && Math.min(fw, fh) < 0.995) {
      const big = this.take(w, h), out = this.take(w, h);
      this.pass('AyahVideoFx.0', big, { _MainTex: this.source, _BackColor: [0, 0, 0, 1], _Rect: [(1 - wide[0]) / 2, (1 - wide[1]) / 2, wide[0], wide[1]] });
      this.pass('bars', out, { _MainTex: base.tex, _Wide: big.tex, _In: [(1 - fw) / 2, (1 - fh) / 2, fw, fh], _Aspect: w / h });
      this.free(base, big);
      return out;
    }
    return base;
  }
  /** Texts, logos and effects from back to front. `sheet` = the first sheet they may use, `last` = nothing is drawn after them. */
  private steps(list: readonly Step[], frame: Target, input: FrameInput, t: { [k: string]: number }, sheet: number, last: boolean): Target {
    const { doc, time } = input, { w, h } = frame, end = projectEnd(doc), turns = (s: Step | undefined): boolean => !!s?.element && (isMoved(s.element) || (s.element.kind === 'logo' && !!s.element.spin && !s.element.glow)), alone = (s: Step | undefined): boolean => !!(s?.element?.fadeIn || s?.element?.fadeOut || (s?.element?.spin && s.element.glow)); // one that comes and goes has a sheet to itself: written once, laid on fainter
    for (let i = 0; i < list.length;) {
      let n = i + 1;
      const s = list[i]!;
      if (s.effect) {
        while (list[n]?.effect) n++;
        frame = this.chain(list.slice(i, n).map(x => resolveEffect(doc, effectKey(x.effect!))), frame, t, last && n === list.length);
      } else if (isMoved(s.element)) this.moving(doc, s.element, frame, time, end, !input.still);
      else if (turns(s)) this.sprite(s.element, frame, time, elementLight(s.element, time, end));
      else {
        while (list[n]?.element && !turns(list[n]) && !alone(s) && !alone(list[n])) n++;
        const on = list.slice(i, n).map(x => x.element!), my = (this.things[sheet + i] ??= { sheet: this.newSheet(), at: null });
        this.sheet(my.sheet, elementsKey({ ...doc, elements: on }, time, alone(s)) + w + 'x' + h, w, h, ctx => {
          const pad = h * 0.08;
          let x = Infinity, y = Infinity, r = 0, b = 0;
          for (const e of on) { const q = drawElement(ctx, doc, e, w, h, this.pictures, time); if (q) { x = Math.min(x, q.x - pad); y = Math.min(y, q.y - pad); r = Math.max(r, q.x + q.w + pad); b = Math.max(b, q.y + q.h + pad); } }
          my.at = r ? { x, y, w: r - x, h: b - y } : null;
          return true;
        });
        if (my.at) this.over(my.sheet.tex, frame, alone(s) ? elementLight(s.element, time, end) : 1, my.at);
      }
      i = n;
    }
    return frame;
  }
  render(input: FrameInput): void {
    if (this.lost) return;
    const { doc, time } = input, w = this.canvas.width, h = this.canvas.height;
    const order = drawOrder(doc, time), kept = <T extends { effect?: OverlayEffect | undefined }>(l: T[]) => (input.skip ? l.filter(x => !x.effect || effectKey(x.effect) !== input.skip) : l);
    if (input.skip) { order.video = order.video.filter(o => effectKey(o) !== input.skip); order.below = kept(order.below); order.above = kept(order.above); }
    const under = order.video.map(o => resolveEffect(doc, effectKey(o))), cover = this.slowWay ? -1 : under.findLastIndex(hides);
    let frame: Target;
    if (cover >= 0) { frame = this.take(w, h); const gl = this.gl, c = gamma(under[cover]!.raw('fill_color2')); gl.bindFramebuffer(gl.FRAMEBUFFER, frame.fb); gl.clearColor(c[0]!, c[1]!, c[2]!, 1); gl.clear(gl.COLOR_BUFFER_BIT); } // a full colour hides whatever is below it
    else frame = this.fit(input, w, h);
    const s = shotAt(doc, time), t = { _T: time, _Shot: s.sinceShot, _SinceCut: far(s.sinceCut), _UntilCut: far(s.untilCut), _SinceScene: far(s.sinceScene), _UntilScene: far(s.untilScene), _UntilEnd: far(s.untilEnd), _ShotIndex: s.index, _SinceCap: far(s.sinceCaption), _UntilCap: far(s.untilCaption) };
    const ends = endsAt(doc, time), fade = (left: number, colour: string) => { const next = this.take(w, h), k = ends?.tv && ends.colour === colour && ends.left === left ? left : left * left * (3 - 2 * left); this.pass(ends?.tv && ends.left === left ? 'tv' : 'fadeTo', next, { _MainTex: frame.tex, _Left: k, _To: gamma(colour) }); this.free(frame); frame = next; };
    const cut = transitionAt(doc, time), cross = (apart: boolean) => {
      if (!cut || cut.apart !== apart) return;
      if (cut.kind === FADE_COLOUR) { fade(Math.min(1, Math.min(cut.since, cut.until) / (cut.length / 2)), cut.colour); return; }
      const next = this.take(w, h);
      this.pass('AyahVideoFx.13', next, { _MainTex: frame.tex, _cut: cut.kind, _length: cut.length, _color: [1, 1, 1, 1], _T: time, _SinceCut: far(cut.since), _UntilCut: far(cut.until), _UntilEnd: FAR });
      this.free(frame);
      frame = next;
    };
    frame = this.chain(under.slice(cover + 1), frame, t);
    { // the video goes along with the camera that follows the words: a little, or as in a film
      const l = this.laid(input, w, h), film = l?.follow?.film, move = (c: CamShot) => { const next = this.take(w, h); this.pass('fxCamera', next, { _MainTex: frame.tex, _Aspect: w / h, _Cam: [c.x, c.y, c.zoom, 0], _Tilt: [1, 0, 0, 0], _Win: [9, 9, 0, 0], _Around: [0, 0, 0, 0] }); this.free(frame); frame = next; };
      if (film && l && input.local !== null) {
        const t = input.local, open = film.blur / 40;
        if (film.depth > 0) {
          move(this.backShot(doc, l, t, w, h));
          const b = open > 0 ? this.smeared(frame.tex, this.smear(this.backShot(doc, l, Math.max(0, t - open / 2), w, h), this.backShot(doc, l, t + open / 2, w, h), true, w / h), w, h) : null;
          if (b) { this.free(frame); frame = b; }
          this.rested = null;
        }
      } else if (l?.follow && !film && l.motions.words.raw('followBack') !== 'Still') {
        const f = motionOf(l, input.local)?.follow, by = (v: number) => 0.5 + Math.max(-0.035, Math.min(0.035, (v - 0.5) * 0.12));
        if (f && f.on > 0) move({ x: by(f.shot.x), y: by(f.shot.y), zoom: 1 + 0.08 * f.on, angle: 0 });
      } else if (!input.caption) { const c = this.pauseShot(doc, input, w, h); if (c) move(c); }
    }
    cross(true);
    if (ends?.apart) fade(ends.left, ends.colour);
    frame = this.steps(order.below, frame, input, t, 0, false);
    frame = this.captions(frame, input);
    frame = this.steps(order.above, frame, input, t, order.below.length, !input.pose && (!cut || cut.apart) && (!ends || ends.apart)); // an effect here lies on the picture and its text as one
    cross(false);
    if (input.pose) {
      const p = input.pose, next = this.take(w, h), k = 0.3 * Math.min(w, h), a = (p.angle * Math.PI) / 180;
      this.pass('pose', next, { _MainTex: frame.tex, _Move: [(p.x * k) / w, (-p.y * k) / h, Math.max(1e-4, p.sx), Math.max(1e-4, p.sy)], _Turn: [Math.cos(a), Math.sin(a), Math.min(1, Math.max(0, p.alpha)), w / h] });
      this.free(frame);
      frame = next;
    }
    if (ends && !ends.apart) fade(ends.left, ends.colour);
    if (frame.fb) this.pass('copy', null, { _MainTex: frame.tex });
    this.free(frame);
    this.trim();
  }
  /** Makes the programs of the effects that are on ready before Play needs them; one a call, false = all are. */
  warm(doc: ProjectDocument): boolean {
    if (this.lost) return false;
    const parts: Record<string, string[]> = { nvGlow: ['glowFlat', 'glowPickFlat', 'glowPick', 'glowDown', 'glowSide', 'glowSpread', 'glowUp', 'glowBoth', 'nvGlowFast'], nvRaindropPro: ['trails', 'streaks', 'nvRaindropProFast'], nvSnowFlake: ['flakes', 'flakesOn', 'warpFlakes'], nvFireFlies: ['flies', 'nvFireFliesFast'], nvStarChain: ['starTable', 'stars', 'starsOn'], nvSmoke: ['smokeMap', 'smokeOn'], nvRandomRipples: ['pond'], nvWaterCaustics3: ['bend', 'light'], fxBlur: ['AyahVideoFx.6', 'AyahVideoFx.7'] };
    const on = doc.overlays.filter(o => o.enabled && effectDef(o.type)?.section === 'video').map(o => effectDef(o.type)!);
    const keys = on.flatMap(d => [['nvRaindropPro', 'nvSnowFlake', 'nvFireFlies', 'nvStarChain', 'nvSmoke'].includes(d.type) ? '' : MANY.has(d.type) ? d.type + '+flat' : NATURE[d.type] ? d.type : d.pass >= 0 ? (d.node ? 'AyahNodeFx.' : 'AyahVideoFx.') + d.pass : '', ...(parts[d.type] ?? []), ...(BENDS.includes(d.type) ? [d.type + 'Map', 'warp'] : [])]);
    for (const o of doc.overlays) if (o.enabled && o.mask) for (const k of [...keys]) if (k && NATURE[k] && (k.startsWith(o.type) || (k === 'warp' && BENDS.includes(o.type)) || (k === 'flakesOn' && o.type === 'nvSnowFlake')) && !k.endsWith('Map')) keys.push(k + '+mask');
    if (on.length) keys.push('merge', 'faint', 'copy');
    if (doc.elements.some(e => e.spin || isMoved(e))) keys.push('sprite');
    const next = keys.find(k => k && (SHADERS[k] || SHAPES3[k] || NATURE[k] || k.endsWith('+mask') || k.endsWith('+flat') || k === 'copy') && !this.programs.has(k));
    if (!next) return false;
    try { this.program(next); } catch (e) { console.warn(e); }
    return true;
  }
  /** One effect alone for its small box, details enlarged, with a made-up cut every 3 s. */
  sample(def: EffectDef, picture: Pick<FrameInput, 'picture' | 'pictureSize' | 'serial' | 'back'> | null, time: number): void {
    const w = this.canvas.width, h = this.canvas.height, cycle = time % 3;
    let base: Target;
    if (picture?.picture) base = this.fit(picture, w, h);
    else { base = this.take(w, h); this.pass('AyahVideoFx.11', base, { _Aspect: w / h }); }
    const out = this.apply(sampleEffect(def), base, { _T: time, _Shot: cycle, _SinceCut: cycle, _UntilCut: 3 - cycle, _SinceScene: cycle, _UntilScene: 3 - cycle, _UntilEnd: FAR, _ShotIndex: Math.floor(time / 3) % 2, _SinceCap: FAR, _UntilCap: FAR }, 2.6);
    this.pass('copy', null, { _MainTex: out.tex });
    this.free(base, out);
  }
  /** The colour under a point (0..1 from the top left), as #RRGGBB. */
  pick(x: number, y: number): string {
    const px = new Uint8Array(4), gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(Math.floor(x * (this.canvas.width - 1)), Math.floor((1 - y) * (this.canvas.height - 1)), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return '#' + [px[0]!, px[1]!, px[2]!].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  dispose(): void { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
interface Sheet { tex: WebGLTexture; ctx: OffscreenCanvasRenderingContext2D; key: string; any: boolean }
/** A colour laid over the whole picture. */
export const hides = (e: Effect): boolean => e.def.type === 'nvFillColor' && e.raw('fill_blend') === 'Alpha' && !e.mask;
const SHARED = EFFECTS.filter(picksTarget).sort((a, b) => a.slot - b.slot);
/** The picture changes with time though nothing in it was edited. */
export const movesByItself = (doc: ProjectDocument): boolean =>
  doc.overlays.some(o => o.enabled && effectDef(o.type)?.moves) || doc.elements.some(e => e.spin || e.fadeIn || e.fadeOut) /* (things that move say it in elementsKey) */ || doc.videoClips.some(c => c.transition) || doc.ends.fadeIn > 0 || doc.ends.fadeOut > 0 || doc.manualCaptions.some(c => c.overlayStyle.values.some(v => v.value === '1' && v.key.endsWith('/on')));
