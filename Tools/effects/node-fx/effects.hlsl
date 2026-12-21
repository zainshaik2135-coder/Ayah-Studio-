// Node Video effects, rebuilt as OUR OWN shader code. Only the settings (names, defaults, ranges, choices) come from
// Node's effect list (NODE-EFFECTS-SPEC.md); every formula here is written by us. gen.py turns this file into
// Assets/AyahStudio/Runtime/Media/Resources/AyahNodeFx.shader and Editor/Overlays/NodeEffects.cs.
//
// Each effect: a line `// @effect <NodeName> [moves] [targets] [max=key:n] [class=<AEClass>]` (targets = can be laid on the
// video, the Arabic and the translation, so it must carry alpha) then `float4 frag_<NodeName>(v2f i) : SV_Target`.
// A setting `_key` of Node's is the uniform `_key` (numbers, choices = index, switches = 0/1), `_key_x/_y/_z` for a
// vector, `_key_rgb` for a colour. Uniforms are declared by gen.py. Loops are capped at 64 taps (Node allows more).

#define PI 3.14159265
#define TAU 6.2831853

float3 L(float2 uv) { return tex2Dlod(_MainTex, float4(uv, 0, 0)).rgb; }
float Inside(float2 uv) { return step(0, uv.x) * step(uv.x, 1) * step(0, uv.y) * step(uv.y, 1); }
// keep = 1: the picture's edge pixels carry on; 0: black outside the picture.
float3 LE(float2 uv, float keep) { return L(uv) * max(keep, Inside(uv)); }
float3 LMirror(float2 uv) { float2 m = abs(frac(uv * 0.5) * 2 - 1); return L(1 - m); }
float Luma(float3 c) { return dot(c, float3(0.2126, 0.7152, 0.0722)); }
float2 Dir(float deg) { float a = deg * PI / 180.0; return float2(cos(a), sin(a)); }
// Picture space with square pixels (x stretched by the canvas shape) and back.
float2 Sq(float2 p) { return float2(p.x * _Aspect, p.y); }
float2 Un(float2 p) { return float2(p.x / _Aspect, p.y); }
float2 Rot(float2 p, float rad) { float s = sin(rad), c = cos(rad); return float2(c * p.x - s * p.y, s * p.x + c * p.y); }
float VNoise(float2 p)
{
    float2 i = floor(p), f = frac(p);
    f = f * f * (3 - 2 * f);
    float a = Hash21(i), b = Hash21(i + float2(1, 0)), c = Hash21(i + float2(0, 1)), d = Hash21(i + float2(1, 1));
    return lerp(lerp(a, b, f.x), lerp(c, d, f.x), f.y);
}
float Fbm(float2 p, int octaves)
{
    float s = 0, a = 0.5, n = 0;
    for (int k = 0; k < 8; k++) { if (k >= octaves) break; s += a * VNoise(p); n += a; p = p * 2.03 + 17.1; a *= 0.5; }
    return s / max(n, 1e-4);
}
// Wave shapes, all -1..1: 0 sine 1 square 2 triangle 3 saw 4 noise 5 smooth noise.
float Wave(float x, float type)
{
    float f = frac(x / TAU);
    if (type < 0.5) return sin(x);
    if (type < 1.5) return sin(x) >= 0 ? 1 : -1;
    if (type < 2.5) return 1 - 4 * abs(f - 0.5);
    if (type < 3.5) return f * 2 - 1;
    if (type < 4.5) return Hash21(float2(floor(x / TAU * 4), 3.7)) * 2 - 1;
    return VNoise(float2(x / TAU * 4, 3.7)) * 2 - 1;
}
float3 RgbToHsl(float3 c)
{
    float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), l = (mx + mn) * 0.5, d = mx - mn;
    if (d < 1e-5) return float3(0, 0, l);
    float s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    float h = mx == c.r ? (c.g - c.b) / d + (c.g < c.b ? 6 : 0) : mx == c.g ? (c.b - c.r) / d + 2 : (c.r - c.g) / d + 4;
    return float3(h / 6, s, l);
}
float3 HslToRgb(float3 h)
{
    float3 k = saturate(abs(frac(h.x + float3(0, 2.0 / 3, 1.0 / 3)) * 6 - 3) - 1);
    float c = (1 - abs(2 * h.z - 1)) * h.y;
    return (k - 0.5) * c + h.z;
}
float Sobel(float2 uv, float2 px)
{
    float tl = Luma(L(uv + px * float2(-1, 1))), t = Luma(L(uv + px * float2(0, 1))), tr = Luma(L(uv + px * float2(1, 1)));
    float l = Luma(L(uv + px * float2(-1, 0))), r = Luma(L(uv + px * float2(1, 0)));
    float bl = Luma(L(uv + px * float2(-1, -1))), b = Luma(L(uv + px * float2(0, -1))), br = Luma(L(uv + px * float2(1, -1)));
    float gx = -tl - 2 * l - bl + tr + 2 * r + br, gy = -bl - 2 * b - br + tl + 2 * t + tr;
    return sqrt(gx * gx + gy * gy);
}
float2 Px() { return _MainTex_TexelSize.xy * _Zoom * _Res; }
float4 Out(float3 c) { return float4(saturate(c), 1); }

// ---------------------------------------------------------------- Glitch
// Built from a study of how Node's own glitches behave (2026-12-20, NODE-GLITCH-NOTES.md): same movement, sizes, rhythm
// and settings. They also run on the captions' own layer (premultiplied, see through), so every one carries alpha.
// _Linear: 1 = the source is linear light already (captions), 0 = the gamma picture. Node mixes colours in linear light.

// Exact sRGB curves: Unity's fast ones change every pixel by 1-2 steps, so a glitch between two bursts was not clean.
float3 ToLin(float3 c) { return c <= 0.04045 ? c / 12.92 : pow((abs(c) + 0.055) / 1.055, 2.4); }
float3 ToGam(float3 c) { return c <= 0.0031308 ? c * 12.92 : 1.055 * pow(abs(c), 1 / 2.4) - 0.055; }
float4 Raw(float2 uv) { return tex2Dlod(_MainTex, float4(uv, 0, 0)); }
float4 Lit(float2 uv)
{
    float4 c = Raw(uv);
    if (_Linear < 0.5) c.rgb = ToLin(c.rgb);
    return c;
}
float4 Back(float4 c)
{
    c = max(c, 0);
    if (_Linear < 0.5) c.rgb = ToGam(saturate(c.rgb));
    return float4(c.rgb, saturate(c.a));
}
float Rand(float2 p) { return frac(sin(dot(p, float2(12.9898, 78.233))) * 43758.5453); }
// Effects that change on every frame do so 30 times a second, like a 30 fps project, on any screen.
float Beat30() { return floor(_T * 30 + 0.01) / 30; }

// 3D simplex noise along a line, 0..1 (Gustavson / Ashima's published algorithm with its polynomial hash).
float3 M289(float3 x) { return x - floor(x / 289) * 289; }
float PermOne(float x) { x = (x * 34 + 1) * x; return x - floor(x / 289) * 289; }
float SimplexCorner(float3 cell, float3 from)
{
    float h = PermOne(PermOne(PermOne(cell.z) + cell.y) + cell.x);
    h -= floor(h / 49) * 49;
    float2 g = float2(floor(h / 7), h - floor(h / 7) * 7) * (2.0 / 7) - 13.0 / 14;
    float up = 1 - abs(g.x) - abs(g.y);
    if (up <= 0) g -= floor(g) * 2 + 1;
    float near = max(0.6 - dot(from, from), 0);
    near *= near;
    return near * near * dot(normalize(float3(g, up)), from);
}
float Simplex01(float x, float z)
{
    float3 p = float3(0, x, z), cell = floor(p + dot(p, 1.0 / 3)), a = p - cell + dot(cell, 1.0 / 6);
    float3 g = step(a.yzx, a), l = 1 - g;
    float3 o1 = min(g, l.zxy), o2 = max(g, l.zxy);
    cell = M289(cell);
    float n = SimplexCorner(cell, a) + SimplexCorner(cell + o1, a - o1 + 1.0 / 6)
        + SimplexCorner(cell + o2, a - o2 + 1.0 / 3) + SimplexCorner(cell + 1, a - 0.5);
    return n * 21 + 0.5;
}

// @effect GlitchBlock moves targets
float4 frag_GlitchBlock(v2f i) : SV_Target
{
    // Whole picture: a fine shake, now and then a thin torn line. Over it, blocks that show a slid copy for a moment.
    float t = Beat30() * _speed, s = _strength, size = max(0.001, _scale);
    float2 half_ = 540 * float2(max(_Aspect, 1), max(1 / _Aspect, 1));      // Node counts in pixels of a 1080p project
    float2 uv = i.uv;
    float2 shake = (float2(Rand(float2(t * 0.05, t)), Rand(float2(t * 2, t * 2))) * 2 - 1) * (8 * s + 0.5) / half_;
    float row = half_.y * uv.y * 0.005;
    float tear = (sin(row + t * 1.6) >= 0.9995 ? 12 : 0) - (sin(row + t * 2) >= 0.9999 ? 18 : 0);
    tear /= half_.x;
    float split = (sin(t * 500 + uv.y * 40) * (20 * s + 1) + 6) / half_.x * _rgb_shift;

    float2 at = uv + float2(tear, 0) + shake;
    float4 g = Lit(at), rb = Lit(at + float2(split, 0));
    float4 base = float4(rb.r, g.g, rb.b, max(g.a, rb.a));

    float k20 = floor(t * 20) * 200, k25 = floor(t * 25) * 300;
    float few = 0.3 * s + 0.12, more = 0.5 * s + 0.12;
    // Rows first: where no block can be (most of the picture) the rest is not worked out at all.
    float big = step(Simplex01(uv.y * 3 / size, k20), few), small = step(Simplex01(uv.y * 8 / size, k25), few);
    [branch] if (big > 0) big = step(Simplex01(uv.x * 3 / size, k20), few);
    [branch] if (small > 0) small = step(Simplex01(uv.x * 2 / size, k25), more);
    float blocks = big + small;
    float4 c = base;
    [branch] if (blocks > 0)
    {
        float2 slid = float2(uv.x + sin(k20) * 0.2 + tear, uv.y);
        float4 l = Lit(slid + float2(split, 0)), m = Lit(slid), r = Lit(slid - float2(split, 0));
        float4 copy = float4(l.r, m.g, r.b, max(m.a, max(l.a, r.a)));
        c = copy * blocks + base * (1 - blocks);
    }
    c.a = saturate(c.a);
    c.rgb -= (sin(uv.y * 1200) + 1) * 0.5 * (0.2 * s + 0.15) * _noise * c.a;  // dark scan lines
    return Back(c);
}

// @effect GlitchJump moves targets
float4 frag_GlitchJump(v2f i) : SV_Target
{
    // Two copies of the picture cross-slide: a wrap line rolls through, and what it passed sits Amount away.
    float2 axis = _direction < 0.5 ? float2(1, 0) : float2(0, 1);
    float p = dot(i.uv, axis);
    float rolled = frac(p + _T * _speed);
    return Raw(i.uv + axis * (frac(lerp(p, rolled, _amount)) - p));
}

// @effect GlitchLine moves targets
float4 frag_GlitchLine(v2f i) : SV_Target
{
    float2 axis = _direction < 0.5 ? float2(1, 0) : float2(0, 1);
    float across = dot(i.uv, axis.yx), t = _T * _speed;
    // Eight zones, each with its own rhythm, new every quarter second.
    float zone = floor(across * 8) / 8 + floor(t * 4) * 25;
    float rate = max(Rand(zone.xx) * 24, 1e-3);
    float tick = floor(t * rate) / rate;
    float count = max(8 * (_direction < 0.5 ? 10 - 9.99 * _width : _width), 1e-3); // as in Node: vertical counts the other way
    float at = tick * 6 + across;                                           // the bands travel, in jumps
    float v = Rand((floor(at * count) / count).xx) + Rand((floor(at * 7) / 7).xx) - 1;
    float d = sign(v) * saturate((abs(v) - (1 - _amount)) * 2.5) * _offset;

    float4 c = Lit(saturate(i.uv + axis * d * 0.1));
    // RGB Shift turns the hue of the slid bands.
    float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)), span = hi - lo;
    float hue = span < 1e-6 ? 0 : hi == c.r ? (c.g - c.b) / span : hi == c.g ? (c.b - c.r) / span + 2 : (c.r - c.g) / span + 4;
    hue = frac(hue / 6);
    float turn = 1 - 3 * abs(d) * saturate(0.5 - d);
    hue /= abs(turn) < 1e-4 ? 1e-4 : turn;                                  // turned below zero = grey, as in Node
    hi += 0.325 * d * saturate(d - 0.5) * c.a;
    float3 full = saturate(abs(fmod(hue + float3(0, 2.0 / 3, 1.0 / 3), 1) * 6 - 3) - 1);
    float3 turned = hi * lerp(1, full, span / max(max(c.r, max(c.g, c.b)), 1e-6));
    c.rgb = lerp(c.rgb, turned, _rgb_shift);
    return Back(c);
}

// @effect GlitchPrism moves targets
float4 frag_GlitchPrism(v2f i) : SV_Target
{
    // Colours smeared along the direction, blue at the near end, red at the far end; how far wobbles over the picture.
    float a = _direction * PI / 180;
    float2 wobble = sin(i.uv * 20 + _T * _speed);
    float2 reach = -float2(cos(a), sin(a)) * wobble * wobble * wobble * _amplitude * 0.1;
    float n = clamp(ceil(length(reach / _MainTex_TexelSize.xy) / 1.5), 6, 40);
    float4 sum = 0, all = 0;
    for (int k = 0; k < 40; k++)
    {
        if (k >= n) break;
        float f = (k + 0.5) / n, mid = f * (1 - f);
        float4 w = float4(f * f, 46.24 * mid * mid * mid, (1 - f) * (1 - f), 1);
        sum += Lit(i.uv + reach * f) * w;
        all += w;
    }
    return Back(sum / all);
}

// Uneven noise for the wave: a rough surface, long along the first axis (measured: mean 0.31, spread 0.17). p in grains.
float Rough(float2 p)
{
    float n = 0.45 * VNoise(p / float2(2, 1.6)) + 0.45 * VNoise(p / float2(7, 4) + 31.7)
        + 0.6 * VNoise(p / float2(26, 10) + 77.1) + 0.49 * VNoise(p / float2(96, 18) + 139.3);
    return saturate(0.314 + (n - 0.995) * 0.8);
}
float Grains(float2 p)
{
    float2 c = floor(p), f = p - c;
    float4 h = pow(float4(Hash21(c), Hash21(c + float2(1, 0)), Hash21(c + float2(0, 1)), Hash21(c + 1)), 2.2);
    return lerp(lerp(h.x, h.y, f.x), lerp(h.z, h.w, f.x), f.y);
}
float2 Edge(float2 uv, float keep) // keep: the picture is mirrored past its edge, else its edge is drawn out
{
    float2 m = uv < 0 ? -uv : uv > 1 ? 1 - frac(uv) : uv;
    return keep > 0.5 ? m : uv;
}

// @effect GlitchWave moves targets max=type:1
float4 frag_GlitchWave(v2f i) : SV_Target
{
    float across = (_direction < 0.5 ? i.uv.y : i.uv.x) / max(_scale, 0.01);
    float2 p = (_direction < 0.5 ? float2(across, _T * _speed) : float2(_T * _speed, across)) * 256;
    float n = _type < 0.5 ? Rough(p) : Grains(p);
    float2 off = (float2(n, n + (_type < 0.5 ? 0.02 : 0)) - 0.5) * float2(_strength_x, _strength_y) * 0.2;
    float4 r = Raw(Edge(i.uv + off, _keep_edge));
    float4 g = Raw(Edge(i.uv + off * (1 + _rgb_shift), _keep_edge));
    float4 b = Raw(Edge(i.uv + off * (1 + 2 * _rgb_shift), _keep_edge));
    return float4(r.r, g.g, b.b, max(r.a, max(g.a, b.a)));
}

// @effect GlitchWind moves targets
float4 frag_GlitchWind(v2f i) : SV_Target
{
    float t = fmod(Beat30(), 32), s = saturate(_strength);
    float gust = Rand((floor(t * 6) / 6).xx);                               // six gusts a second: their cells and side
    float cells = max(10 * min(1, gust + 0.7 * (1 - s)), 1e-3);
    float2 cell = floor(i.uv * cells) / cells;
    float calm = Rand(float2(cell.x, t)) + 0.5 - 0.5 * s;                   // each column cuts rows of its own height
    float rows = (calm < 1 ? (1 - calm) * 40 : 4.77e-6) / max(_scale, 0.001);
    float row = floor(i.uv.y * rows) / rows;
    float blow = Rand(float2(row, t)) * _strength * 0.05 * (gust > 0.5 ? 1 : -1);
    blow *= 1 + 0.5 * Rand(i.uv + t);
    float2 at = i.uv;
    at.y += (0.9 - min(1, Rand(float2(cell.y, t)) + 0.8)) * _strength * 0.1;
    float4 sum = 0;
    float3 all = 0;
    float n = clamp(_samples, 3, 64);
    for (int k = 0; k < 64; k++)
    {
        if (k >= n) break;
        float f = k / n;
        at.x = saturate(at.x + blow * f);                                   // each step goes further than the last
        float3 w = saturate(float3(1.5 - 3 * f, 1 - abs(3 * f - 1.5), 3 * f - 1.5)); // red first, then green, then blue
        sum += Lit(at) * float4(w, 1);
        all += w;
    }
    return Back(float4(sum.rgb / all, sum.a / n));
}

// ---------------------------------------------------------------- RGB

// @effect ChromaticAberration
float4 frag_ChromaticAberration(v2f i) : SV_Target
{
    float2 d = Un(Dir(_direction)) * _separate * 0.02;
    float3 c = float3(L(i.uv + d).r, L(i.uv).g, L(i.uv - d).b);
    c = lerp(Luma(c).xxx, c, _black_white);
    if (_scanline > 0.5) c *= 0.82 + 0.18 * step(0.5, frac(i.pos.y * 0.25 / (_Zoom * _Res)));
    if (_vignette > 0.5) c *= 1 - smoothstep(0.35, 1.0, length(i.uv - 0.5) * 1.4142) * 0.7;
    return Out(c);
}

// @effect RGBBlur
float4 frag_RGBBlur(v2f i) : SV_Target
{
    float2 d = Un(Dir(_direction));
    float2 sep = d * _separate * 0.02;
    float3 sum = 0;
    for (int k = -8; k <= 8; k++)
    {
        float2 o = d * _radius * 0.06 * k / 8.0;
        sum += float3(L(i.uv + sep + o * _red).r, L(i.uv + o * _green).g, L(i.uv - sep + o * _blue).b);
    }
    float3 c = sum / 17.0;
    return Out(lerp(Luma(c).xxx, c, _black_white));
}

// @effect RGBRadial
float4 frag_RGBRadial(v2f i) : SV_Target
{
    float2 c0 = float2(_center_x, _center_y);
    float2 p = i.uv - c0;
    float r = length(Sq(p));
    float s = _spread * 0.08 * r * (1 + 0.5 * sin(r * _frequency * 200.0));
    float3 c = float3(L(c0 + p * (1 + s)).r, L(i.uv).g, L(c0 + p * (1 - s)).b);
    return Out(lerp(L(i.uv), c, _blend));
}

// ---------------------------------------------------------------- Blur

float Turb(float2 uv, float on, float2 scale, float evolution, float strength)
{
    if (on < 0.5) return 1;
    return max(0, 1 + strength * (Fbm(Sq(uv) * 3.0 * scale + evolution, 4) - 0.5) * 2.0);
}

// @effect DirectionalBlur
float4 frag_DirectionalBlur(v2f i) : SV_Target
{
    float2 d = Un(Dir(_direction)) * _radius * 0.15 * Turb(i.uv, _enable_turbulence, float2(_scale_x, _scale_y), _evolution, _strength);
    int n = (int)clamp(_samples, 1, 64);
    float3 sum = 0;
    for (int k = 0; k < 64; k++)
    {
        if (k >= n) break;
        float f = n > 1 ? k / (float)(n - 1) - 0.5 : 0;
        float3 disp = 1 + _dispersion * float3(0.3, 0, -0.3);
        sum += float3(L(i.uv + d * f * disp.r).r, L(i.uv + d * f).g, L(i.uv + d * f * disp.b).b);
    }
    return Out(sum / n);
}

// @effect SpinBlur
float4 frag_SpinBlur(v2f i) : SV_Target
{
    float2 c0 = float2(_center_x, _center_y);
    float2 p = Sq(i.uv - c0);
    int n = (int)clamp(_samples, 1, 64);
    float3 sum = 0;
    for (int k = 0; k < 64; k++)
    {
        if (k >= n) break;
        float f = n > 1 ? k / (float)(n - 1) - 0.5 : 0;
        sum += L(c0 + Un(Rot(p, f * _angle * PI / 180.0)));
    }
    return Out(sum / n);
}

// @effect RayBlur
float4 frag_RayBlur(v2f i) : SV_Target
{
    float2 c0 = float2(_start_pos_x, _start_pos_y);
    float len = _amount * 0.5 * Turb(i.uv, _enable_turbulence, float2(_scale_x, _scale_y), _evolution, _strength);
    int n = (int)clamp(_samples, 1, 64);
    float3 sum = 0;
    for (int k = 0; k < 64; k++)
    {
        if (k >= n) break;
        float f = k / (float)max(1, n) * len;
        float3 disp = 1 + _dispersion * float3(0.15, 0, -0.15);
        sum += float3(L(lerp(i.uv, c0, f * disp.r)).r, L(lerp(i.uv, c0, f)).g, L(lerp(i.uv, c0, f * disp.b)).b);
    }
    float3 c = sum / n;
    return Out(lerp(L(i.uv), c * (0.5 + _brightness), 1));
}

// @effect CrossBlur
float4 frag_CrossBlur(v2f i) : SV_Target
{
    int n = (int)clamp(_samples, 1, 64);
    float3 sum = 0;
    for (int k = 0; k < 64; k++)
    {
        if (k >= n) break;
        float f = n > 1 ? k / (float)(n - 1) - 0.5 : 0;
        sum += L(i.uv + float2(_radius_x * 0.2 * f / _Aspect, 0)) + L(i.uv + float2(0, _radius_y * 0.2 * f));
    }
    return Out(sum / (2 * n));
}

// ---------------------------------------------------------------- Distort

// @effect Mirror
float4 frag_Mirror(v2f i) : SV_Target
{
    float2 c0 = float2(_reflection_center_x, _reflection_center_y);
    float2 p = Sq(i.uv - c0);
    float2 nrm = Rot(float2(0, 1), _reflection_angle * PI / 180.0);
    float side = dot(p, nrm) * (_invert > 0.5 ? -1 : 1);
    if (side < 0) p -= 2 * dot(p, nrm) * nrm;
    return Out(L(c0 + Un(p)));
}

// @effect PinchBulge
float4 frag_PinchBulge(v2f i) : SV_Target
{
    float2 c0 = float2(_center_x, _center_y);
    float2 p = Sq(i.uv - c0);
    float r = length(p), R = max(_radius, 1e-3);
    float t = saturate(r / R);
    float edge = 1 - smoothstep(1 - max(_feather, 0.02), 1, t);
    float k = (1 - t) * (1 - t) * edge;
    float scale = 1 - _strength * k;
    return Out(L(c0 + Un(p * scale)));
}

// @effect Twirl
float4 frag_Twirl(v2f i) : SV_Target
{
    float2 c0 = float2(_center_x, _center_y);
    float2 p = Sq(i.uv - c0);
    float t = saturate(length(p) / max(_radius, 1e-3));
    float a = _angle * PI / 180.0 * (1 - t) * (1 - t);
    return Out(L(c0 + Un(Rot(p, a))));
}

// @effect WaveWarp moves
float4 frag_WaveWarp(v2f i) : SV_Target
{
    float2 d = Dir(_direction), side = float2(-d.y, d.x);
    float s = dot(Sq(i.uv), d);
    float x = s / max(_width * 0.25, 1e-3) * TAU + _phase * TAU + _T * _speed * TAU;
    float2 uv = i.uv + Un(side) * Wave(x, _type) * _height * 0.04;
    return Out(LE(uv, _keep_edge));
}

// @effect Squeeze
float4 frag_Squeeze(v2f i) : SV_Target
{
    float y = i.uv.y * 2 - 1;
    float k = 1 + _strength * (1 - y * y);
    float2 uv = float2((i.uv.x - 0.5) * k, (i.uv.y - 0.5)) / max(_zoom, 0.05) + 0.5;
    float3 c = _border < 0.5 ? LE(uv, 0) : _border < 1.5 ? L(uv) : LMirror(uv);
    return Out(c);
}

// @effect PolarCoordinates
float4 frag_PolarCoordinates(v2f i) : SV_Target
{
    float2 p = i.uv - 0.5, uv;
    if (_conversion_type < 0.5) uv = float2(atan2(p.y, p.x) / TAU + 0.5, length(Sq(p)) * 2.0 / max(1, _Aspect));
    else { float a = (i.uv.x - 0.5) * TAU; uv = 0.5 + Un(float2(cos(a), sin(a))) * i.uv.y * 0.5; }
    return Out(L(lerp(i.uv, uv, _interpolation)));
}

// @effect StretchSegment
float4 frag_StretchSegment(v2f i) : SV_Target
{
    float2 c0 = float2(_center_x, _center_y);
    float2 p = Sq(i.uv - c0);
    float2 n = Rot(float2(0, 1), _angle * PI / 180.0), along = float2(n.y, -n.x);
    float d = dot(p, n), band = _amount * 0.5;
    float d2 = sign(d) * max(abs(d) - band, 0);
    return Out(L(c0 + Un(along * dot(p, along) + n * d2)));
}

// ---------------------------------------------------------------- Displacement

// @effect Mosaic
float4 frag_Mosaic(v2f i) : SV_Target
{
    float2 cell = max(1.0, _pixelisation) * float2(_horizontal_size, _vertical_size) * Px();
    float2 uv = (floor(i.uv / cell) + 0.5) * cell;
    return Out(L(uv));
}

// @effect Halftone
float4 frag_Halftone(v2f i) : SV_Target
{
    float3 src = L(i.uv);
    float size = max(2.0, 10.0 * _amount) * _Zoom * _Res;
    float2 p = Rot(i.pos.xy, _angle * PI / 180.0) / size + _phase;
    float l = Luma(src);
    float ink;
    float3 c;
    if (_type < 1.5)
    {
        float dark = pow(1 - l, lerp(1.6, 0.6, _intensity));
        if (_type < 0.5) ink = step(length(frac(p) - 0.5), sqrt(dark) * 0.7);
        else ink = step(abs(frac(p.y) - 0.5), dark * 0.5);
        float3 inkCol = lerp(src * 0.35, _color1_rgb.rgb, _black_white);
        c = lerp(_color2_rgb.rgb, inkCol, ink);
    }
    else
    {
        float k = 1 - max(src.r, max(src.g, src.b));
        float3 cmy = (1 - src - k) / max(1 - k, 1e-3);
        float4 amt = float4(cmy, k);
        float3 paper = 1;
        float4 angles = float4(15, 75, 0, 45) * PI / 180.0;
        float3 inks[4] = { float3(0, 1, 1), float3(1, 0, 1), float3(1, 1, 0), float3(0, 0, 0) };
        c = paper;
        for (int s = 0; s < 4; s++)
        {
            float2 q = Rot(i.pos.xy, angles[s] + _angle * PI / 180.0) / size + _phase;
            float dot1 = step(length(frac(q) - 0.5), sqrt(amt[s]) * 0.7);
            c *= lerp(1, inks[s], dot1);
        }
        c = lerp(c, Luma(c).xxx, _black_white);
    }
    return Out(lerp(src, c, _blend));
}

// @effect RandomShift
float4 frag_RandomShift(v2f i) : SV_Target
{
    float2 grid = float2(8, 6) / max(_scale, 1e-3);
    float2 cell = floor(i.uv * grid);
    float4 h = Hash4(dot(cell, float2(13.1, 57.3)) + 3.0);
    float2 off = (h.xy - 0.5) * _strength * 0.12;
    float s = _rgb_shift * 0.02 * (h.z - 0.5) * 2;
    float2 uv = i.uv + off;
    return Out(float3(L(uv + float2(s, 0)).r, L(uv).g, L(uv - float2(s, 0)).b));
}

// @effect TileShift
float4 frag_TileShift(v2f i) : SV_Target
{
    float2 p = Rot(Sq(i.uv - 0.5), _rotation * PI / 180.0) / max(float2(_stretch_x, _stretch_y), 0.01);
    float rows = max(1.0, _scale * 8.0);
    float row = floor(p.y * rows + 0.5);
    float shift = (fmod(abs(row), 2.0) < 0.5 ? 1 : -1) * _strength;
    float2 q = p + float2(shift + _offset_x, _offset_y);
    q = Rot(q * max(float2(_stretch_x, _stretch_y), 0.01), -_rotation * PI / 180.0);
    float2 uv = Un(q) + 0.5;
    float s = _rgb_shift * 0.02 * sign(shift);
    return Out(float3(LMirror(uv + float2(s, 0)).r, LMirror(uv).g, LMirror(uv - float2(s, 0)).b));
}

// ---------------------------------------------------------------- Stylize

// @effect Vignette
float4 frag_Vignette(v2f i) : SV_Target
{
    float3 c = L(i.uv);
    float2 p = i.uv - 0.5;
    if (_keep_aspect > 0.5) p = Sq(p) / _Aspect;
    float v = smoothstep(0.25, 0.75, length(p) * 1.15);
    c = _amount >= 0 ? c * (1 - _amount * v) : lerp(c, 1, -_amount * v);
    return Out(c + (Hash21(i.pos.xy) - 0.5) / 255.0);
}

// @effect Grain moves class=AESinglePass
float4 frag_Grain(v2f i) : SV_Target
{
    float3 c = L(i.uv);
    float n = Hash21(floor(i.pos.xy / (_Zoom * _Res)) + floor(_T * 30.0) * 17.0) - 0.5;
    float a = _amount / 100.0;
    c = _blend_mode < 0.5 ? c * (1 + n * a) : c + n * a;
    return Out(c);
}

// @effect Invert class=AESinglePass
float4 frag_Invert(v2f i) : SV_Target
{
    float3 c = L(i.uv), o = c;
    int ch = (int)(_channel + 0.5);
    if (ch == 0) o = 1 - c;
    else if (ch == 1) o.r = 1 - c.r;
    else if (ch == 2) o.g = 1 - c.g;
    else if (ch == 3) o.b = 1 - c.b;
    else if (ch == 4) o = c;                       // alpha: the video has none to invert
    else { float3 h = RgbToHsl(c); if (ch == 5) h.x = frac(h.x + 0.5); else if (ch == 6) h.z = 1 - h.z; else h.y = 1 - h.y; o = HslToRgb(h); }
    return Out(lerp(o, c, _blend_with_original));
}

// @effect FillColor class=AESinglePass
float4 frag_FillColor(v2f i) : SV_Target
{
    float3 c = L(i.uv), f = _fill_color2_rgb.rgb;
    float3 o = _fill_blend < 0.5 ? f : _fill_blend < 1.5 ? c * f : c + f;
    return Out(o);
}

// @effect FindEdges
float4 frag_FindEdges(v2f i) : SV_Target
{
    float3 c = L(i.uv);
    float e = Sobel(i.uv, Px());
    e = e > _threshold ? saturate(e) : 0;
    float3 edges = _invert > 0.5 ? e.xxx * c * 2 : 1 - e.xxx;
    return Out(lerp(edges, c, _blend_with_original));
}

// @effect Emboss
float4 frag_Emboss(v2f i) : SV_Target
{
    float2 d = Dir(_direction) * Px() * max(_relief, 0.0) * 0.5;
    float3 a = L(i.uv + d), b = L(i.uv - d);
    float3 e = (a - b) * (_contrast * 4.0);
    if (_invert > 0.5) e = -e;
    float3 c = 0.5 + (_bw > 0.5 ? Luma(e).xxx : e);
    return Out(c);
}

// @effect Flicker moves
float4 frag_Flicker(v2f i) : SV_Target
{
    float3 c = L(i.uv);
    float t = _T * _frequency;
    float3 ph = float3(_phase_r, _phase_g, _phase_b);
    float3 f;
    if (_type < 0.5)
        f = float3(Hash21(float2(floor(t + ph.r), _seed)), Hash21(float2(floor(t + ph.g) + 0.3, _seed)),
            Hash21(float2(floor(t + ph.b) + 0.6, _seed))) * 2 - 1;
    else f = sin((t + ph) * TAU);
    float lum = _enable_lum > 0.5 ? (_type < 0.5 ? Hash21(float2(floor(t), _seed + 9)) * 2 - 1 : sin(t * TAU)) * _amplitude_lum * 0.5 : 0;
    float3 rgb = _enable_rgb > 0.5 ? f * float3(_amplitude_r, _amplitude_g, _amplitude_b) * 0.25 : 0;
    c = c * _brightness * (1 + (lum + rgb) * _amplitude);
    return Out(c);
}

// @effect Toon
float4 frag_Toon(v2f i) : SV_Target
{
    float3 c = L(i.uv);
    float levels = max(2.0, _brightness * 2.0);
    float3 h = RgbToHsl(c);
    h.z = floor(h.z * levels + 0.5) / levels;
    h.y = saturate(h.y * _intensity);
    float3 o = HslToRgb(h);
    float e = Sobel(i.uv, Px() * max(_outline, 0.0));
    o *= 1 - step(_threshold * 0.25, e) * saturate(_outline);
    return Out(o);
}

// @effect Manga
float4 frag_Manga(v2f i) : SV_Target
{
    float l = Luma(L(i.uv));
    l = saturate((l - 0.5) * (1 + _intensity) + 0.5);
    float e = Sobel(i.uv, Px());
    float2 p = Rot(i.pos.xy / (_Zoom * _Res), 0.785) / 5.0;
    float tone = step(length(frac(p) - 0.5), sqrt(saturate(1 - l)) * 0.6);
    float ink = l < 0.2 ? 1 : l > 0.75 ? 0 : tone;
    ink = max(ink, step(0.3, e));
    return Out((1 - ink).xxx);
}

// @effect 8Bit
float4 frag_8Bit(v2f i) : SV_Target
{
    float3 src = L(i.uv);
    float2 cell = max(1.0, _mosaic) * Px();
    float2 uv = (floor(i.uv / cell) + 0.5) * cell;
    float3 c = L(uv);
    float2 q = fmod(floor(i.uv / cell), 4.0);
    float bayer[16] = { 0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5 };
    c += (bayer[(int)(q.y * 4 + q.x)] / 16.0 - 0.5) * _dithering * 0.5;
    float3 pal[8] = { _color1_rgb.rgb, _color2_rgb.rgb, _color3_rgb.rgb, _color4_rgb.rgb, _color5_rgb.rgb, _color6_rgb.rgb, _color7_rgb.rgb, _color8_rgb.rgb };
    float3 best = pal[0];
    float bd = 1e9;
    for (int k = 0; k < 8; k++) { float3 d = c - pal[k]; float dd = dot(d, d); if (dd < bd) { bd = dd; best = pal[k]; } }
    return Out(lerp(src, best, _blend));
}

// ---------------------------------------------------------------- Colour correction

// @effect BasicCorrection
float4 frag_BasicCorrection(v2f i) : SV_Target
{
    float3 c = L(i.uv);
    if (_sharpen > 0)
    {
        float2 px = Px();
        float3 blur = (L(i.uv + float2(px.x, 0)) + L(i.uv - float2(px.x, 0)) + L(i.uv + float2(0, px.y)) + L(i.uv - float2(0, px.y))) * 0.25;
        c += (c - blur) * _sharpen * 1.5;
    }
    c *= float3(1 + _temperature * 0.25, 1 - _tint * 0.15, 1 - _temperature * 0.25) * float3(1 + _tint * 0.08, 1, 1 + _tint * 0.08);
    c *= exp2(_exposure * 2.0);
    c = pow(max(c, 0), exp2(-_gamma));
    c = (c - 0.5) * (1 + _contrast) + 0.5;
    float l = Luma(saturate(c));
    float hi = smoothstep(0.5, 1.0, l), lo = 1 - smoothstep(0.0, 0.5, l);
    c += _highlights * 0.3 * hi + _shadows * 0.3 * lo;
    c += _whites * 0.2 * smoothstep(0.7, 1.0, l) + _blacks * 0.2 * (1 - smoothstep(0.0, 0.3, l));
    c = lerp(Luma(c).xxx, c, 1 + _saturation);
    return Out(c);
}

// @effect Tint
float4 frag_Tint(v2f i) : SV_Target
{
    float3 c = L(i.uv);
    float3 t = lerp(_map_black_to_rgb.rgb, _map_white_to_rgb.rgb, Luma(c));
    return Out(lerp(c, t, _amount_to_tint));
}

float Channel(float3 c, float3 hsl, float pick)
{
    int k = (int)(pick + 0.5);
    return k == 0 ? c.r : k == 1 ? c.g : k == 2 ? c.b : k == 3 ? 1 : k == 4 ? Luma(c) : k == 5 ? hsl.x : k == 6 ? hsl.z : k == 7 ? hsl.y : k == 8 ? 1 : 0;
}

// @effect ShiftChannels skip=a_source
float4 frag_ShiftChannels(v2f i) : SV_Target
{
    float3 c = L(i.uv), h = RgbToHsl(c);
    return Out(float3(Channel(c, h, _r_source), Channel(c, h, _g_source), Channel(c, h, _b_source)));
}

// Soft blur: 24 taps on a golden spiral.
float3 Soft(float2 uv, float radius)
{
    float3 sum = L(uv);
    float total = 1;
    for (int k = 1; k < 24; k++)
    {
        float r = sqrt(k / 24.0) * radius;
        float a = k * 2.39996;
        float w = 1 - k / 26.0;
        sum += L(uv + Un(float2(cos(a), sin(a))) * r) * w;
        total += w;
    }
    return sum / total;
}

// @effect Soften
float4 frag_Soften(v2f i) : SV_Target
{
    float3 c = L(i.uv);
    float3 s = Soft(i.uv, _radius * 0.012 * _Zoom);
    float keep = 1;
    if (_skin_mask > 0.5)
    {
        float3 h = RgbToHsl(c);
        float hue = h.x < 0.5 ? h.x : h.x - 1;
        keep = smoothstep(0.02, 0.0, abs(hue - 0.06) - 0.06) * smoothstep(0.1, 0.25, h.y) * smoothstep(0.15, 0.3, h.z);
    }
    float d = abs(Luma(s) - Luma(c));
    return Out(lerp(c, s, keep * (1 - smoothstep(0.08, 0.2, d))));
}

// ---------------------------------------------------------------- Shine

// @effect LightRays moves
float4 frag_LightRays(v2f i) : SV_Target
{
    float3 c = L(i.uv);
    float2 p = Sq(i.uv - float2(_center_x, _center_y));
    float r = length(p);
    float a = atan2(p.y, p.x) / TAU;
    float ev = _evolution + _T * 0.15;
    float rays = VNoise(float2(a * lerp(30.0, 90.0, _spread), ev)) * VNoise(float2(a * 13.0 + 5.0, ev * 0.7));
    rays = pow(saturate(rays * 1.6), lerp(4.0, 1.5, _amount));
    float fall = exp(-r / max(_radius * 2.0, 1e-3));
    float core = exp(-r * r / max(0.0004, _core_size * _radius * _radius * 0.25));
    float light = (rays * fall + core) * _intensity;
    float3 l = _tint_rgb.rgb * light;
    return Out(_blend_mode < 0.5 ? c + l : c * (1 + l));
}

// @effect SoftGlow
float4 frag_SoftGlow(v2f i) : SV_Target
{
    float3 c = L(i.uv);
    float3 s = Soft(i.uv, _spread * 0.08 * _Zoom);
    float l = Luma(s);
    float3 g = s * smoothstep(1 - _highlights, 1.0, l + 0.1) * _brightness * _color_rgb.rgb * 2.0;
    g = pow(saturate(g), 1 + _contrast * 2.0);
    float3 o = 1 - (1 - c) * (1 - saturate(g));
    return Out(lerp(c, o, _blend));
}

// @effect Rays2
float4 frag_Rays2(v2f i) : SV_Target
{
    float3 src = L(i.uv);
    float2 c0 = float2(_center_x, _center_y);
    int n = (int)clamp(_samples, 1, 64);
    float3 sum = 0;
    for (int k = 0; k < 64; k++)
    {
        if (k >= n) break;
        float f = k / (float)n * _length * 0.5;
        float3 disp = 1 + _dispersion * float3(0.2, 0, -0.2);
        float3 s = float3(L(lerp(i.uv, c0, f * disp.r)).r, L(lerp(i.uv, c0, f)).g, L(lerp(i.uv, c0, f * disp.b)).b);
        float3 hsl = RgbToHsl(s);
        float base = _base_on < 0.5 ? Luma(s) : _base_on < 1.5 ? hsl.x : hsl.y;
        sum += s * step(_threshold, base) * (1 - k / (float)n);
    }
    float3 ray = sum / n * _brightness * _amount;
    float d = saturate(length(Sq(i.uv - c0)) * _color_offset);
    float3 tint = _colorize < 0.5 ? _color1_rgb.rgb
        : _colorize < 1.5 ? lerp(_color1_rgb.rgb, _color2_rgb.rgb, d)
        : (d < 0.5 ? lerp(_color1_rgb.rgb, _color2_rgb.rgb, d * 2) : lerp(_color2_rgb.rgb, _color3_rgb.rgb, d * 2 - 1));
    ray = Luma(ray) * tint * _ray_opacity;
    return Out(src * _source_opacity + ray);
}

// ---------------------------------------------------------------- Nature

// @effect Snow moves class=AESinglePass
float4 frag_Snow(v2f i) : SV_Target
{
    float3 c = L(i.uv);
    float2 p = Sq(i.uv);
    float2 fall = Dir(_direction - 90.0);
    float snow = 0;
    for (int k = 0; k < 6; k++)
    {
        float depth = 1.0 + k * 0.6;
        float2 q = p * depth * 6.0 / max(_size * 10.0, 0.1) - fall * _T * _speed * -1.0 * (1.5 / depth) * 3.0;
        q.x += sin(q.y * 0.7 + k * 3.0 + _T * 0.6) * 0.3;
        float2 cell = floor(q);
        float4 h = Hash4(dot(cell, float2(12.9, 78.2)) + k * 41.0);
        float show = step(1 - _amount, h.w);
        float2 f = frac(q) - (0.2 + 0.6 * h.xy);
        float r = (0.05 + 0.06 * h.z) / sqrt(depth);
        float tw = 1 + (sin(_T * (2 + 4 * h.z) + h.x * TAU) * 0.5) * _flicker * 0.5;
        snow += show * smoothstep(r, r * 0.3, length(f)) * tw / sqrt(depth);
    }
    return Out(c + _color_rgb.rgb * saturate(snow) * _intensity);
}

// @effect FireFlies moves
float4 frag_FireFlies(v2f i) : SV_Target
{
    float3 c = L(i.uv);
    float2 grid = max(float2(_scale_x, _scale_y), 0.1) * 2.0;
    float2 p = Sq(i.uv) * grid + float2(_offset_x, _offset_y);
    float light = 0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)
    {
        float2 cell = floor(p) + float2(x, y);
        float4 h = Hash4(dot(cell, float2(31.7, 17.3)) + _seed * 7.0);
        if (h.w > _amount / 30.0) continue;
        float t = _T * _speed;
        float2 pos = cell + 0.5 + 0.35 * float2(sin(t * (0.6 + h.x) + h.y * TAU), cos(t * (0.5 + h.y) + h.z * TAU))
            + _amplitude * float2(sin(t * _frequency * 20.0 + h.x * TAU), cos(t * _frequency * 17.0 + h.y * TAU));
        float size = _size * 0.02 * (1 - _size_randomness * h.z) * grid.y * _Zoom;
        float d = length(p - pos);
        float blink = _flash > 0.5 ? saturate(sin(t * (1.0 + h.z * 2.0) + h.w * 40.0) * 2.0) : 1;
        light += (smoothstep(size, size * 0.2, d) + exp(-d * d / max(1e-4, size * size * 30.0 * _glow * _glow)) * _glow) * blink;
    }
    return Out(c + _color_rgb.rgb * light);
}

// @effect StarChain moves
float4 frag_StarChain(v2f i) : SV_Target
{
    float3 c = L(i.uv);
    float2 p = Sq(i.uv);
    float light = 0;
    int n = (int)clamp(_amount, 1, 20);
    float2 prev = 0;
    for (int k = 0; k < 20; k++)
    {
        if (k >= n) break;
        float4 h = Hash4(k * 13.0 + 5.0);
        float2 s = float2(frac(h.x + _offset * 0.1) * _Aspect, 0.45 + 0.5 * h.y);
        float tw = 0.6 + 0.4 * sin(_T * _speed * (1 + h.z) + h.w * TAU) * saturate(_flicker * 0.5);
        float d = length(p - s);
        float r = _size * 0.01 * _Zoom;
        float2 q = abs(p - s);
        light += (exp(-d * d / (r * r)) + exp(-q.x * 300.0 / _Zoom) * exp(-q.y / (r * 6.0)) * 0.3 + exp(-q.y * 300.0 / _Zoom) * exp(-q.x / (r * 6.0)) * 0.3) * tw;
        if (k > 0)
        {
            float2 ab = s - prev, ap = p - prev;
            float t = saturate(dot(ap, ab) / dot(ab, ab));
            float dl = length(ap - ab * t);
            light += exp(-dl * dl / (0.000004 * _Zoom * _Zoom)) * _line * 0.35;
        }
        prev = s;
    }
    float3 o = c + _color_rgb.rgb * light;
    if (_enable_moon > 0.5)
    {
        float2 m = Sq(float2(0.5, 0.5) + float2(_position_x, _position_y) * 0.5);
        float d = length(p - m);
        o += _color2_rgb.rgb * (smoothstep(_radius * 0.5, _radius * 0.48, d) + exp(-d * d / max(1e-4, _radius * _radius)) * _glow * 0.5);
    }
    return Out(o);
}

// @effect Fire moves
float4 frag_Fire(v2f i) : SV_Target
{
    float3 c = L(i.uv);
    float2 p = (i.uv - float2(_center_x, _center_y) + float2(0, 0.5)) / max(float2(_scale_x, _scale_y), 0.1);
    p.x *= _Aspect;
    float h = p.y;
    if (_ring > 0) h = lerp(h, abs(length(Sq(i.uv - float2(_center_x, _center_y))) - 0.25), _ring);
    float t = _T * _speed * 5.0;
    float n = Fbm(float2(p.x * 3.0, p.y * 2.0 - t), 5);
    float flame = saturate((1 - h * 1.6) * n * _intensity - 0.2);
    if (_invert > 0.5) flame = 1 - flame;
    float3 col = lerp(_color_rgb.rgb, float3(1.0, 0.55, 0.12), smoothstep(0.1, 0.5, flame));
    col = lerp(col, float3(1.0, 0.95, 0.75), smoothstep(0.5, 0.9, flame));
    float3 bent = L(i.uv + (n - 0.5) * _distort * 0.05 * flame);
    float3 o = bent + col * flame;
    return Out(lerp(bent, o, _blend));
}
