// Mixes two pictures of the same size for a transition (rules/transitions.ts), on a small WebGL canvas of its own. Preview,
// export and the little boxes of the panel all come through `mixPictures`. u = 0..1 from the top left, p = how far.
import type { Mix } from '../rules/transitions.ts';

const HEAD = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o; uniform sampler2D a, b; uniform float p, ratio; uniform vec3 tint;
const float PI = 3.14159265;
vec3 A(vec2 q){ return texture(a, q).rgb; } vec3 B(vec2 q){ return texture(b, q).rgb; }
bool In(vec2 q){ return q.x >= 0. && q.y >= 0. && q.x <= 1. && q.y <= 1.; }
float hash(vec2 q){ q = fract(q * vec2(123.34, 456.21)); q += dot(q, q + 45.32); return fract(q.x * q.y); }
float noise(vec2 q){ vec2 i = floor(q), f = fract(q); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
float fbm(vec2 q){ float v = 0., k = .5; for (int i = 0; i < 5; i++) { v += k * noise(q); q = q * 2.03 + 7.1; k *= .5; } return v / .97; }
vec2 rot(vec2 q, float r){ float s = sin(r), c = cos(r); return vec2(c * q.x - s * q.y, s * q.x + c * q.y); }
#define ss smoothstep
vec3 push(vec2 u, vec2 d, float t){ vec2 q = u + d * t; return In(q) ? A(q) : B(q - d); }
vec3 whip(vec2 u, vec2 d){ vec3 s = vec3(0); float k = 4. * p * (1. - p); for (int i = 0; i < 16; i++) s += push(u, d, clamp(p + (float(i) / 15. - .5) * .3 * k, 0., 1.)); return s / 16.; }
vec3 M(vec2 q, float m){ return mix(A(q), B(q), m); }
vec3 T(vec2 u){ vec2 r2 = vec2(ratio, 1.), c = (u - .5) * r2; float R = length(r2) * .5, L = length(c), k = 4. * p * (1. - p), half_ = ss(.4, .6, p);
`;
/** m = a mask: where the new picture already shows. */
const mask = (m: string): string => `float m = ${m}; return mix(A(u), B(u), clamp(m, 0., 1.));`;
const BODY: Record<string, string> = {
  melt: 'return M(u, p);',
  black: 'return p < .5 ? A(u) * (1. - p * 2.) : B(u) * (p * 2. - 1.);',
  white: 'return p < .5 ? mix(A(u), vec3(1), p * 2.) : mix(vec3(1), B(u), p * 2. - 1.);',
  throughcolour: 'return p < .5 ? mix(A(u), tint, p * 2.) : mix(tint, B(u), p * 2. - 1.);',
  light: 'return M(u, p) * (1. + k * 1.3) + k * .1;',
  luma: mask('ss(0., .3, p * 1.3 - (1. - dot(B(u), vec3(.299, .587, .114))))'),
  film: mask('ss(-.06, .06, p * 1.12 - .06 - (hash(floor(c * 420.) + .5) * .7 + fbm(c * 5.) * .3))'),
  cinema: 'if (abs(u.y - .5) > .5 * (1. - ss(0., .9, k))) return vec3(0); return p < .5 ? A(u) : B(u);',
  slide: 'return push(u, vec2(1, 0), p);', right: 'return push(u, vec2(-1, 0), p);', up: 'return push(u, vec2(0, 1), p);', down: 'return push(u, vec2(0, -1), p);',
  cover: 'vec2 q = u - vec2(1. - p, 0); return In(q) ? B(q) : A(u) * (1. - .55 * p * exp(-(1. - p - u.x) * 9.) - .15 * p);',
  coverup: 'vec2 q = u - vec2(0, 1. - p); return In(q) ? B(q) : A(u) * (1. - .55 * p * exp(-(1. - p - u.y) * 9.) - .15 * p);',
  reveal: 'vec2 q = u + vec2(p, 0); return In(q) ? A(q) : B(u) * (1. - .55 * (1. - p) * exp(-(q.x - 1.) * 9.));',
  parallax: 'vec2 q = u - vec2(1. - p, 0); return In(q) ? B(vec2(u.x * 1. - (1. - p) * .35 - (1. - p) * .0, u.y)) : A(u + vec2(p * .35, 0));',
  stack: 'vec2 q = u - vec2(0, 1. - p); if (In(q)) return B(q); vec2 w = (u - .5) / (1. - .14 * p) + .5; return In(w) ? A(w) * (1. - .6 * p) : vec3(0);',
  doors: 'float s = u.x < .5 ? 1. : -1.; vec2 q = u + vec2(s * p * .5, 0); return (s > 0. ? q.x < .5 : q.x > .5) ? A(q) : B((u - .5) / (1.15 - .15 * p) + .5);',
  doorsclose: 'float s = u.x < .5 ? 1. : -1.; vec2 q = u + vec2(s * (1. - p) * .5, 0); return (s > 0. ? q.x < .5 : q.x > .5) ? B(q) : A(u) * (1. - .4 * p);',
  stripes: 'return push(u, vec2(mod(floor(u.y * 6.), 2.) * 2. - 1., 0), p);',
  columns: 'float i = floor(u.x * 6.); return push(u, vec2(0, 1), ss(0., 1., clamp(p * 1.75 - i * .15, 0., 1.)));',
  zoom: 'vec3 s = vec3(0); for (int i = 0; i < 12; i++) { float j = float(i) / 11. * .16 * k; vec2 q = u - .5; s += mix(A(q / (1. + p * 2. + j) + .5), B(q / (.45 + .55 * p + j) + .5), half_); } return s / 12.;',
  zoomout: 'vec3 s = vec3(0); for (int i = 0; i < 12; i++) { float j = float(i) / 11. * .16 * k; vec2 q = u - .5; s += mix(A(q / (1. - p * .55 + j) + .5), B(q / (3. - 2. * p + j) + .5), half_); } return s / 12.;',
  whip: 'return whip(u, vec2(1, 0));', whipright: 'return whip(u, vec2(-1, 0));', whipup: 'return whip(u, vec2(0, 1));',
  spin: 'vec3 s = vec3(0); for (int i = 0; i < 14; i++) { float t = p + (float(i) / 13. - .5) * .16 * k, z = 1. + .5 * k; s += p < .5 ? A(rot(c, t * PI) / z / r2 + .5) : B(rot(c, (t - 1.) * PI) / z / r2 + .5); } return s / 14.;',
  shake: 'vec2 d = (vec2(noise(vec2(p * 24., 1.)), noise(vec2(p * 24., 9.))) - .5) * .28 * k; vec3 s = vec3(0); for (int i = 0; i < 8; i++) s += M((u - .5) / (1. + .15 * k) + .5 + d * (.7 + float(i) / 12.), step(.5, p)); return s / 8.;',
  cube: 'float e = 1. - p; if (u.x < e) { float x = u.x / max(e, 1e-4), h = 1. - .4 * p * (1. - x); vec2 q = vec2(x, (u.y - .5) / h + .5); return In(q) ? A(q) * (1. - .6 * p) : vec3(0); } float x = (u.x - e) / max(p, 1e-4), h = 1. - .4 * e * x; vec2 q = vec2(x, (u.y - .5) / h + .5); return In(q) ? B(q) * (1. - .6 * e) : vec3(0);',
  flip: 'float s = cos(p * PI), t = sin(p * PI), x = (u.x - .5) / max(abs(s) + (u.x - .5) * t * .5 * sign(s), 1e-3); vec2 q = vec2(x + .5, (u.y - .5) * (1. + x * t * .5 * sign(s)) * (1. + .15 * t) + .5); if (!In(q) || abs(s) < .01) return vec3(0); return (p < .5 ? A(q) : B(q)) * (1. - .4 * t);',
  swing: 'float w = max(cos(p * PI * .5), 1e-3), x = u.x / w; vec2 q = vec2(x, (u.y - .5) / (1. + .35 * p * x) + .5); return In(q) ? A(q) * (1. - .5 * p) : B(u) * (.6 + .4 * p);',
  fall: 'vec2 v = vec2(-.5 * ratio, .5); vec2 q = (rot(c - v - vec2(0, p * p * .9), -p * 1.4) + v) / r2 + .5; return p < 1. && In(q) ? A(q) : B(u) * (.55 + .45 * p);',
  page: 'float r = .12, f = mix(1., -r, p), d = u.x - f; if (d > r) return B(u) * (1. - .5 * exp(-(d - r) * 14.) * (1. - p)); if (d >= 0.) { float th = asin(clamp(d / r, 0., 1.)), x2 = f + (PI - th) * r, x1 = f + th * r; if (x2 <= 1.) return mix(A(vec2(x2, u.y)), vec3(.93), .72) * (.62 + .38 * cos(th)); return x1 <= 1. ? A(vec2(x1, u.y)) * (.6 + .4 * cos(th)) : B(u); } float x = f + PI * r - d; return x <= 1. ? mix(A(vec2(x, u.y)), vec3(.93), .72) : A(u) * (1. - .35 * exp((x - 1.) * -10.) * step(1., x) * step(.001, p));',
  wipe: mask('ss(0., .1, p * 1.1 - u.x)'), wipeleft: mask('ss(0., .1, p * 1.1 - (1. - u.x))'), wipeup: mask('ss(0., .1, p * 1.1 - (1. - u.y))'), wipedown: mask('ss(0., .1, p * 1.1 - u.y)'), diagonal: mask('ss(0., .1, p * 1.1 - (u.x + u.y) * .5)'),
  circle: mask('ss(0., .03, p * (R + .03) - L)'), circleclose: mask('1. - ss(0., .03, (1. - p) * (R + .03) - L)'),
  star: mask('ss(0., .015, p * (R + .02) - min(max(abs(c.x), abs(c.y)), (abs(c.x) + abs(c.y)) * .7071))'),
  arch: 'float s = max(p * 2.3 * max(ratio, 1.), 1e-4); vec2 q = vec2(abs(c.x), c.y) / s; float d = q.y < 0. ? 1. - length(vec2(q.x + .5, q.y)) : min(.5 - q.x, .75 - q.y); return mix(A(u), B(u), p <= 0. ? 0. : ss(0., .012, d));',
  diamond: mask('ss(0., .03, p * (.5 * ratio + .53) - (abs(c.x) + abs(c.y)))'),
  heart: 'float s = max(p * R * 1.75, 1e-4); vec2 q = vec2(c.x, -c.y + .06 * s) / s * 1.15; float d = pow(dot(q, q) - 1., 3.) - q.x * q.x * q.y * q.y * q.y; return mix(A(u), B(u), p <= 0. ? 0. : max(1. - ss(-.02, .0, d), ss(.92, 1., p)));',
  clock: mask('ss(0., .012, p * 1.012 - fract(atan(c.x, -c.y) / (2. * PI)))'),
  blinds: mask('ss(0., .06, p * 1.06 - fract(u.x * 8.))'),
  checker: 'vec2 n = floor(c * 6. + 30.), f = fract(c * 6. + 30.); float m = clamp(p * 2. - mod(n.x + n.y, 2.), 0., 1.); return f.x < m ? B(u) : A(u);',
  tiles: mask('ss(0., .15, p * 1.15 - hash(floor(c * 9. + 40.) + .3))'),
  blur: 'vec3 s = vec3(0); for (int i = 0; i < 32; i++) { float f = float(i), r = sqrt(f / 32.) * .07 * k; s += M(u + vec2(cos(f * 2.4), sin(f * 2.4)) * r / r2, ss(.3, .7, p)); } return s / 32.;',
  sideblur: 'vec3 s = vec3(0); for (int i = 0; i < 24; i++) s += M(u + vec2((float(i) / 23. - .5) * .45 * k, 0), ss(.35, .65, p)); return s / 24.;',
  zoomblur: 'vec3 s = vec3(0); for (int i = 0; i < 24; i++) s += M((u - .5) * (1. - float(i) / 23. * .6 * k) + .5, ss(.35, .65, p)); return s / 24.;',
  whirl: 'vec3 s = vec3(0); for (int i = 0; i < 24; i++) s += M(rot(c, (float(i) / 23. - .5) * 1.1 * k) / r2 + .5, ss(.35, .65, p)); return s / 24.;',
  whiteflash: 'return p < .2 ? mix(A(u), vec3(1), p * 5.) : mix(vec3(1), B(u), ss(0., 1., (p - .2) / .8));',
  leak: 'float n = fbm(u * vec2(2., 1.5) + vec2(-p * 2., p)), h = ss(.15, 1., n * .9 + .75 - abs(u.x - (p * 1.8 - .4)) * 1.5); vec3 s = M(u, ss(.3, .7, p)); return s + (tint * h * 1.5 + vec3(1., .85, .6) * h * h * .7) * k;',
  burn: 'float e = p * 1.3 - .1 - (fbm(c * 4.) * .75 + L / R * .25); vec3 s = e < 0. ? A(u) * ss(.0, .12, -e) : B(u); return s + vec3(1., .42, .08) * exp(-abs(e) * 28.) * 1.6 * ss(0., .08, p) * ss(1., .9, p);',
  glow: 'vec3 s = vec3(0); for (int i = 0; i < 24; i++) { float f = float(i), r = sqrt(f / 24.) * .06 * k; vec3 x = M(u + vec2(cos(f * 2.4), sin(f * 2.4)) * r / r2, ss(.3, .7, p)); s += x * (1. + dot(x, vec3(.33)) * 3. * k); } return s / 24.;',
  sweep: 'float x = (u.x + u.y * .35) / 1.35, e = p * 1.3 - .15 - x; return mix(A(u), B(u), step(0., e)) + vec3(1., .96, .86) * (exp(-abs(e) * 22.) * .95 + exp(-abs(e) * 6.) * .2) * ss(0., .08, p) * ss(1., .92, p);',
  golddust: 'float n = hash(floor(c * 190. + 300.) + .5), e = p * 1.5 - .1 - (u.x * .55 + fbm(c * 5.) * .4 + n * .25); vec3 s = mix(A(u), B(u), step(0., e)); return s + tint * step(.72, n) * exp(-abs(e - .04) * 14.) * 1.7 * ss(0., .06, p) * ss(1., .93, p) + tint * exp(-abs(e) * 16.) * .25 * k;',
  digital: 'float t = floor(p * 14.), y = floor(u.y * 18. + hash(vec2(t, 3.)) * 6.), h = hash(vec2(y, t)), d = step(.45, h) * (h - .72) * .5 * k; vec2 q = u + vec2(d, 0); float m = step(hash(vec2(y * 1.7, t + 2.)) * .6 + .2, p); float s = .025 * k; return vec3(M(q + vec2(s, 0), m).r, M(q, m).g, M(q - vec2(s, 0), m).b);',
  rgb: 'vec2 d = normalize(c + 1e-4) / r2 * .09 * k; float m = ss(.35, .65, p); return vec3(M(u + d, m).r, M(u, m).g, M(u - d, m).b);',
  pixels: 'float n = mix(260., 12., ss(0., .9, k)); vec2 g = vec2(max(1., floor(n * ratio)), n), q = (floor(u * g) + .5) / g; return k < .02 ? M(u, step(.5, p)) : M(q, ss(.4, .6, p));',
  static: 'float n = hash(floor(c * 260.) + floor(p * 40.) * 1.37), w = ss(.1, .75, k); vec2 q = u + vec2((hash(vec2(floor(u.y * 90.), floor(p * 30.))) - .5) * .08 * k, 0); return mix(M(q, step(.5, p)), vec3(n), w * .92);',
  scan: 'float e = u.y - (p * 1.1 - .05), j = exp(-abs(e) * 18.); vec2 q = u + vec2((hash(vec2(floor(u.y * 160.), floor(p * 40.))) - .5) * .12 * j, 0); return (e < 0. ? B(q) : A(q)) + vec3(.5, .9, 1.) * exp(-abs(e) * 90.) * ss(0., .05, p) * ss(1., .95, p);',
  ripple: 'vec2 d = c / max(L, 1e-3) * sin(L * 38. - p * 22.) * .035 * k / r2; return M(u + d, ss(.2, .8, p)) * (1. + .18 * k * sin(L * 38. - p * 22. + 1.));',
  drop: 'float r = p * (R + .2) , e = L - r; vec2 d = c / max(L, 1e-3) * sin(e * 36.) * exp(-e * e * 110.) * .05 / r2; return mix(A(u + d), B(u + d), ss(.01, -.01, e)) + .22 * exp(-e * e * 1400.) * ss(0., .05, p) * (1. - p);',
  wave: 'vec2 d = vec2(sin(u.y * 13. + p * 9.) * .07, cos(u.x * 9. + p * 7.) * .03) * k; return M(u + d, ss(.25, .75, p));',
  swirl: 'float t = max(0., 1. - L / R); return M(rot(c, t * t * 11. * k * (p < .5 ? 1. : -1.)) / r2 + .5, ss(.42, .58, p));',
  ink: mask('ss(0., .035, p * 1.45 - .05 - (L / R * .75 + fbm(c * 5. + 3.) * .5))'),
  smoke: 'float n = fbm(u * vec2(2.6 * ratio, 2.6) + vec2(p * 1.4, p * .3)), f = ss(.0, 1., n * 1.3 + k * 1.5 - 1.25); return mix(M(u, ss(.35, .65, p)), vec3(.9, .92, .95) * (.75 + .35 * n), clamp(f, 0., 1.) * ss(0., .15, k));',
  wind: 'float r = hash(vec2(floor(u.y * 260.), 5.)), e = p * 1.45 - (u.x * .95 + r * .45), m = ss(0., .02, e); vec2 q = vec2(u.x + min(0., e) * 0. - .0, u.y); return mix(A(u + vec2(ss(-.3, 0., e) * .05 * r * ss(0., .05, p), 0)), B(u), m);',
  glass: 'vec2 g = c * 5. + 20., i = floor(g); float d = 9.; vec2 id = i; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 n = i + vec2(x, y), s = n + vec2(hash(n), hash(n + 7.)) - g; float l = dot(s, s); if (l < d) { d = l; id = n; } } float h = hash(id + 3.), f = clamp(p * 1.8 - h * .8, 0., 1.); vec2 q = u + (vec2(h, hash(id + 5.)) - .5) * .35 * f + vec2(0, -f * f * .5); return f >= .999 ? B(u) : mix(A(q), B(u), f * f) * (1. + .25 * (h - .5) * ss(0., .3, f) * (1. - f));',
  kaleido: 'float n = atan(c.y, c.x) + p * 3., s = PI / 4.; n = abs(mod(n, s * 2.) - s); vec2 q = vec2(cos(n), sin(n)) * L / r2 + .5; return M(mix(u, q, ss(0., .35, k)), ss(.3, .7, p));',
};
type Canvas = OffscreenCanvas | HTMLCanvasElement;
interface Program { it: WebGLProgram; at: Record<string, WebGLUniformLocation | null> }
class Mixer {
  readonly canvas: Canvas = typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(2, 2);
  private readonly gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false }) as WebGL2RenderingContext | null;
  private readonly made = new Map<string, Program | null>();
  private readonly tex: WebGLTexture[] = [];
  constructor() {
    const gl = this.gl;
    if (!gl) return;
    for (let i = 0; i < 2; i++) { const t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT], [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v); this.tex.push(t); }
  }
  get lost(): boolean { return !this.gl || this.gl.isContextLost(); }
  program(id: string): Program | null {
    const gl = this.gl, had = this.made.get(id);
    if (had !== undefined || !gl) return had ?? null;
    const it = gl.createProgram()!, add = (type: number, text: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, text); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(`Transition ${id}: ${gl.getShaderInfoLog(s)}`); gl.attachShader(it, s); };
    add(gl.VERTEX_SHADER, '#version 300 es\nout vec2 uv; void main(){ vec2 q = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = vec2(q.x, 1. - q.y); gl_Position = vec4(q * 2. - 1., 0., 1.); }');
    add(gl.FRAGMENT_SHADER, HEAD + (BODY[id] ?? BODY['melt']!) + '}\nvoid main(){ o = vec4(clamp(T(uv), 0., 1.), 1.); }');
    gl.linkProgram(it);
    const ok = gl.getProgramParameter(it, gl.LINK_STATUS) as boolean, out = ok ? { it, at: Object.fromEntries(['a', 'b', 'p', 'ratio', 'tint'].map(n => [n, gl.getUniformLocation(it, n)])) } : null;
    this.made.set(id, out);
    return out;
  }
  run(a: Canvas, b: Canvas, m: Mix): boolean {
    const gl = this.gl, q = !this.lost && this.program(m.id);
    if (!gl || !q) return false;
    if (this.canvas.width !== a.width || this.canvas.height !== a.height) { this.canvas.width = a.width; this.canvas.height = a.height; }
    gl.viewport(0, 0, a.width, a.height);
    gl.useProgram(q.it);
    for (const [i, s] of [a, b].entries()) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.tex[i]!); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, s as TexImageSource); }
    gl.uniform1i(q.at['a']!, 0); gl.uniform1i(q.at['b']!, 1);
    gl.uniform1f(q.at['p']!, m.p); gl.uniform1f(q.at['ratio']!, a.width / a.height);
    gl.uniform3fv(q.at['tint']!, [1, 3, 5].map(i => parseInt(m.colour.slice(i, i + 2), 16) / 255 || 0));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }
}
let mixer: Mixer | null = null;
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** Draws the transition from a to b (both as large as g's canvas). Without WebGL it is a plain melt. */
export function mixPictures(g: Ctx, a: Canvas, b: Canvas, m: Mix): void {
  if (!mixer || mixer.lost) mixer = new Mixer();
  const { width: w, height: h } = g.canvas;
  if (mixer.run(a, b, m)) { g.drawImage(mixer.canvas, 0, 0, w, h); return; }
  g.drawImage(a, 0, 0, w, h); g.globalAlpha = m.p; g.drawImage(b, 0, 0, w, h); g.globalAlpha = 1;
}
export const drawnMixes: readonly string[] = Object.keys(BODY);
/** A picture this small, drawn large again, is soft. */
const tiny = (typeof OffscreenCanvas === 'undefined' ? { canvas: { width: 0, height: 0 } } : new OffscreenCanvas(24, 24).getContext('2d')) as OffscreenCanvasRenderingContext2D;
/** Two canvases to lay the pictures on before they are mixed. */
const sheets: Ctx[] = [];
export function sheet(i: 0 | 1, w: number, h: number): Ctx {
  const g = (sheets[i] ??= (typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(2, 2)).getContext('2d', { alpha: false }) as Ctx);
  if (g.canvas.width !== w || g.canvas.height !== h) { g.canvas.width = w; g.canvas.height = h; }
  g.imageSmoothingQuality = 'high';
  return g;
}
export interface Picture { source: CanvasImageSource; w: number; h: number }
/** Two of the person's own pictures, each whole on black, mixed on g. */
export function mixWhole(g: Ctx, a: Picture | null, b: Picture | null, m: Mix, how: { back?: string; cover?: boolean | undefined; blur?: boolean | undefined } = {}): void {
  const { width: W, height: H } = g.canvas, on = ([a, b] as const).map((x, i) => { const s = sheet(i as 0 | 1, W, H); s.fillStyle = how.back ?? '#000'; s.fillRect(0, 0, W, H); if (x && how.blur && !how.cover) { const k = Math.max(W / x.w, H / x.h), t = tiny.canvas; t.width = 24; t.height = Math.max(2, Math.round((24 * H) / W)); tiny.drawImage(x.source, (t.width - (x.w * k * 24) / W) / 2, (t.height - (x.h * k * 24) / W) / 2, (x.w * k * 24) / W, (x.h * k * 24) / W); s.drawImage(t, 0, 0, W, H); s.fillStyle = 'rgba(0,0,0,.4)'; s.fillRect(0, 0, W, H); } if (x) { const k = (how.cover ? Math.max : Math.min)(W / x.w, H / x.h); s.drawImage(x.source, (W - x.w * k) / 2, (H - x.h * k) / 2, x.w * k, x.h * k); } return s.canvas; });
  mixPictures(g, on[0]!, on[1]!, m);
}
