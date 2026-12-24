// Glow as Node Video's works (Tools/glow-sample/NODE-GLOW-NOTES.md), our own code: whatever is brighter than the threshold
// (video, letters, logos) is picked out and tinted, blurred to half size again and again, and every size's light is added up.
// Checked with Tools/effects/node-fx/compare_water.py.
const SOFT = `uniform vec4 _Texel; const float AT[4] = float[](-1.45, -0.45, 0.45, 1.45);
/* 3 x 3 points 0.9 apart, 4 x 4 points between them, the inner four again: a third each */
#define SOFTEN(READ) vec4 soften() { vec4 a = vec4(0.0), b = vec4(0.0), c = vec4(0.0); \\
  for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) a += READ(uv + vec2(x, y) * 0.9 * _Texel.xy) * float((2 - abs(x)) * (2 - abs(y))); \\
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { bool in4 = (x == 1 || x == 2) && (y == 1 || y == 2); float w = (x == 1 || x == 2 ? 2.0 : 1.0) * (y == 1 || y == 2 ? 2.0 : 1.0); \\
    vec4 s = READ(uv + vec2(AT[x], AT[y]) * _Texel.xy); b += s * w; if (in4) c += s; } \\
  return a * 0.0208333 + b * 0.0092333 + c * 0.0833333; }
`;
const LINE = `uniform vec4 _Texel; uniform float _Spread;
vec4 line(vec2 way) { vec2 d = way * _Texel.xy * _Spread; return texture(_MainTex, uv) * 0.4 + (texture(_MainTex, uv + d) + texture(_MainTex, uv - d)) * 0.2 + (texture(_MainTex, uv + d * 2.0) + texture(_MainTex, uv - d * 2.0)) * 0.1; }
`;
export const GLOWS: Record<string, string> = {
  glowPick: SOFT + `uniform float _low, _high; uniform vec4 _color_rgb; SOFTEN(src)
void main() { vec4 c = max(soften(), 0.0); float l = length(c.rgb); c.rgb *= min(1.0, _high / max(l, 1e-6)) * 0.909; float b = max(c.r, max(c.g, c.b)), k = clamp(b - _low + 1e-4, 0.0, 2e-4); o = vec4(c.rgb * max(b - _low, k * k * 2000.0) / max(b, 1e-4) * _color_rgb.rgb, c.a); }`,
  glowFlat: 'void main() { o = src(uv); }', // into an sRGB texture: the chip turns it linear when it is read
  glowSpread: LINE + 'void main() { o = line(vec2(0.0, 1.0)); }',
  glowDown: SOFT + `vec4 raw(vec2 p) { return texture(_MainTex, p); } SOFTEN(raw)
void main() { o = soften(); }`,
  glowSide: LINE + 'void main() { o = line(vec2(1.0, 0.0)); }',
  glowUp: LINE + 'uniform sampler2D _Finer; uniform float _More; void main() { o = line(vec2(0.0, 1.0)) + texture(_Finer, uv) * (1.0 + _More); }',
  // Side and up in one go, for the small sizes: a pass costs more there than its few points.
  glowBoth: `uniform vec4 _Texel; uniform float _Spread, _More; uniform sampler2D _Finer; const float W[5] = float[](0.1, 0.2, 0.4, 0.2, 0.1);
void main() { vec2 d = _Texel.xy * _Spread; vec4 s = vec4(0.0); for (int y = 0; y < 5; y++) for (int x = 0; x < 5; x++) s += texture(_MainTex, uv + vec2(x - 2, y - 2) * d) * (W[x] * W[y]); o = s + texture(_Finer, uv) * (1.0 + _More); }`,
  // _MainTex = the picture; _Light = the summed light, already spread sideways.
  nvGlow: `uniform sampler2D _Light; uniform vec4 _Texel; uniform float _Spread, _intensity;
void main() { vec2 d = vec2(0.0, _Texel.y * _Spread); vec4 g = texture(_Light, uv) * 0.4 + (texture(_Light, uv + d) + texture(_Light, uv - d)) * 0.2 + (texture(_Light, uv + d * 2.0) + texture(_Light, uv - d * 2.0)) * 0.1, s = src(uv); s.rgb += g.rgb * _intensity; if (_Linear > 0.5) s.a += g.a * _intensity; done(s); }`,
};
/** Sizes of the levels for a picture of w x h (Node's Scattering: 10 = down to one point). */
export function glowLevels(w: number, h: number, scattering: number): { sizes: [number, number][]; spread: number } {
  const v = Math.min(10, Math.max(1, scattering)) + Math.log2(Math.max(2, Math.floor(Math.max(w, h) / 2))) - 10, steps = Math.max(1, Math.floor(v)), sizes: [number, number][] = [];
  let a = Math.max(1, Math.floor(w / 2)), b = Math.max(1, Math.floor(h / 2));
  for (let i = 0; i <= steps; i++) { sizes.push([a, b]); a = Math.max(1, a >> 1); b = Math.max(1, b >> 1); }
  return { sizes, spread: v > 1 ? 0.5 + v - steps : 0.5 };
}
{ // the same picking, from a picture that reads linear by itself; and the last step with the light already spread both ways
  const p = GLOWS['glowPick']!;
  GLOWS['glowPickFlat'] = p.replace('SOFTEN(src)', 'vec4 raw(vec2 p) { return texture(_MainTex, p); } SOFTEN(raw)');
  GLOWS['nvGlowFast'] = 'uniform sampler2D _Light, _Flat; uniform float _intensity, _HasFlat; void main() { vec4 g = texture(_Light, uv); if (max(g.r, max(g.g, g.b)) * _intensity < 1e-5 && _HasFlat < 1.5) { o = texture(_MainTex, uv); return; } vec4 s = _HasFlat > 0.5 ? texture(_Flat, uv) : src(uv); if (_HasFlat > 0.5) s.a = 1.0; s.rgb += g.rgb * _intensity; if (_Linear > 0.5) s.a += g.a * _intensity; done(s); }';
}
