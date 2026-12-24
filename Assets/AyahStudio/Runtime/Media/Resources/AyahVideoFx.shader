// Video effects, drawn on the video (or the backdrop) under the captions. Our own code.
// Passes (VideoEffects.cs names them): 0 fit a picture on the canvas  1 black and white  2 vignette  3 film
// 4 light leak  5 glitch  6 blur: one direction  7 blur: lay it over  8 snow  9 rain  10 glowing dots  11 sample picture
// 12 slow zoom  13 cuts and ends  14 light streak  15 dim layer
// 8-10 draw a mesh of small quads (vertex z = the particle's number) over a copy of the picture.
Shader "Hidden/AyahVideoFx"
{
    Properties { _MainTex ("Texture", 2D) = "black" {} }

    CGINCLUDE
    #include "UnityCG.cginc"
    #include "AyahFx.cginc"
    sampler2D _MainTex;
    sampler2D _BlurTex;
    float4 _MainTex_TexelSize;
    float _T, _Aspect, _Zoom;       // timeline seconds; canvas width / height; >1 in the small preview boxes
    float4 _Rect, _BackColor, _Step;
    float _Mix;
    float _Shot, _SinceCut, _UntilCut, _UntilEnd;  // seconds since the clip began, since/until a cut, until the end
    float _cut, _length, _fadeIn, _fadeOut, _fade;
    float _ShotIndex, _SinceCap, _UntilCap;              // which clip shows; seconds since/until a caption begins
    float _clips, _atCaptions, _threshold, _reach;
    float4 _tint;
    // Settings, named after their keys in the catalog.
    float _amount, _size, _speed, _shape, _wind, _strength, _contrast, _brightness, _grain, _often, _split;
    float4 _color;
    float _softness;

    struct v2f { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; };
    v2f vert(appdata_img v) { v2f o; o.pos = UnityObjectToClipPos(v.vertex); o.uv = v.texcoord; return o; }

    float4 fragFit(v2f i) : SV_Target
    {
        float2 b = (i.uv - _Rect.xy) / _Rect.zw;
        float inside = step(0, b.x) * step(b.x, 1) * step(0, b.y) * step(b.y, 1);
        return float4(lerp(_BackColor.rgb, tex2D(_MainTex, b).rgb, inside), 1);
    }

    float4 fragBw(v2f i) : SV_Target
    {
        float3 c = tex2D(_MainTex, i.uv).rgb;
        if (_clips > 0.5 && _ShotIndex > 0.5) return float4(c, 1);  // first clip only
        c = lerp(c, dot(c, float3(0.2126, 0.7152, 0.0722)).xxx, _amount);
        c = (c - 0.5) * (1 + _contrast) + 0.5;
        c = _brightness < 0 ? c * (1 + _brightness) : c + (1 - c) * _brightness * 0.6;
        c = saturate(c);
        float l = dot(c, float3(0.2126, 0.7152, 0.0722));
        c *= lerp(_tint.rgb, 1, smoothstep(0.0, 0.75, l));         // the tint lives in the shadows
        return float4(saturate(c), 1);
    }

    // Dim layer: the colour over the picture, evenly or darkest at one side / the middle and fading out.
    // _shape 0 even, 1 bottom, 2 top, 3 middle, 4 left, 5 right; _size = how far it reaches; _softness = fade part.
    float4 fragDim(v2f i) : SV_Target
    {
        float3 c = tex2D(_MainTex, i.uv).rgb;
        float t = _shape < 1.5 ? i.uv.y : _shape < 2.5 ? 1 - i.uv.y : _shape < 3.5 ? abs(i.uv.y - 0.5) * 2
                : _shape < 4.5 ? i.uv.x : 1 - i.uv.x;
        float reach = max(_size, 0.01);
        float d = _shape < 0.5 ? 1 : 1 - smoothstep(reach * (1 - _softness), reach + 1e-4, t);
        float n = Hash21(i.pos.xy) - 0.5;                          // no visible steps in the fade
        return float4(saturate(lerp(c, _color.rgb, d * _amount) + n / 255.0), 1);
    }

    float4 fragVignette(v2f i) : SV_Target
    {
        float3 c = tex2D(_MainTex, i.uv).rgb;
        float r = length(i.uv - 0.5) * 1.4142;                     // 0 centre, 1 corner
        float inner = lerp(0.75, 0.05, _size);
        float dark = smoothstep(inner, inner + 0.65, r) * _amount;
        float n = Hash21(i.pos.xy) - 0.5;                          // no visible steps in the dark
        return float4(saturate(c * (1 - dark) + n / 255.0), 1);
    }

    float4 fragFilm(v2f i) : SV_Target
    {
        float3 c = tex2D(_MainTex, i.uv).rgb;
        float beat = floor(_T * 14.0);                             // film runs in its own few frames a second
        float4 f = Hash4(beat + 3.0);
        float2 p = float2(i.uv.x * _Aspect, i.uv.y);
        c *= 1 + (f.x - 0.5) * 0.10 * _strength;                   // flicker

        float mark = 0;
        [unroll] for (int k = 0; k < 3; k++)                       // long scratches, each stays a moment
        {
            float life = floor(_T * (1.3 + 0.5 * k) + k * 0.37);
            float4 s = Hash4(life * 7.0 + k * 101.0);
            float x = (s.x + (f.y - 0.5) * 0.004) * _Aspect;
            float broken = step(0.35, frac(s.z * 9.0 + i.uv.y * (1.0 + 2.0 * s.w)));
            float w = lerp(0.0007, 0.0016, s.w) * _Zoom;
            mark += step(1 - 0.75 * _amount, s.y) * broken * smoothstep(w, 0, abs(p.x - x)) * 0.5;
        }
        [unroll] for (int m = 0; m < 2; m++)                       // specks of dust, new ones in every film frame
        {
            float cells = (m == 0 ? 9.0 : 22.0) / _Zoom;
            float2 g = p * cells + f.zw * 17.0;
            float2 id = floor(g), at = frac(g) - 0.5;
            float4 s = Hash4(id.x * 37.0 + id.y * 91.0 + beat * 5.0 + m * 300.0);
            float size = lerp(0.02, 0.10, s.w * s.w);
            float2 d = at - (s.xy - 0.5) * 0.7;
            d.x *= lerp(0.6, 1.6, s.x);
            mark += step(1 - 0.10 * _amount, s.z) * smoothstep(size, size * 0.5, length(d)) * (s.y > 0.3 ? 0.9 : -0.8);
        }
        c = mark > 0 ? c + (0.95 - c) * saturate(mark * _strength) : c * (1 + max(mark * _strength, -1));
        float grain = Hash21(floor(i.uv * float2(_Aspect, 1) * 540.0) + beat * 3.0) - 0.5;
        c += grain * 0.28 * _grain;
        return float4(saturate(c), 1);
    }

    float Blob(float2 p, float2 at, float2 size) { float2 d = (p - at) / size; return exp(-dot(d, d)); }

    float4 fragLeak(v2f i) : SV_Target
    {
        float3 c = tex2D(_MainTex, i.uv).rgb;
        float t = _T * _speed;
        float2 p = i.uv;
        // Light coming in at the edges: slow, never twice the same within a video.
        float a = Blob(p, float2(-0.05 + 0.12 * sin(t * 0.53), 0.55 + 0.35 * sin(t * 0.31)), float2(0.34, 0.75));
        float b = Blob(p, float2(1.05 + 0.14 * sin(t * 0.41 + 2.0), 0.35 + 0.4 * sin(t * 0.23 + 1.0)), float2(0.30, 0.65));
        float d = Blob(p, float2(0.5 + 0.5 * sin(t * 0.19 + 4.0), 1.08 + 0.06 * sin(t * 0.67)), float2(0.60, 0.26));
        float breathe = 0.65 + 0.35 * sin(t * 0.9) * sin(t * 0.37 + 1.3);
        float3 warm = _color.rgb, hot = lerp(warm, float3(1, 1, 1), 0.45);
        float3 pink = lerp(warm, float3(1.0, 0.25, 0.65), 0.55);
        float3 light = (warm * a + pink * b + hot * d + hot * pow(saturate(a), 4) * 0.6) * breathe * _strength;
        c = 1 - (1 - c) * (1 - saturate(light));                   // screen
        float n = Hash21(i.pos.xy) - 0.5;
        return float4(saturate(c + n / 255.0), 1);
    }

    float4 fragGlitch(v2f i) : SV_Target
    {
        float on = Burst(_T, _often);
        float2 uv = i.uv;
        if (on < 0.5) return float4(tex2D(_MainTex, uv).rgb, 1);
        float beat = floor(_T * 15.0);
        uv.x += Tear(uv.y, _T) * _strength * 1.6;
        float4 f = Hash4(beat + 55.0);
        float s = (0.004 + 0.016 * f.x) * _split;
        float3 c = float3(tex2D(_MainTex, uv + float2(s, 0)).r, tex2D(_MainTex, uv).g, tex2D(_MainTex, uv - float2(s, 0)).b);
        // Small dead bars, as a broken signal leaves.
        float4 bar = Hash4(floor(i.uv.y * 170.0) + floor(i.uv.x * 14.0 + f.y * 9.0) * 571.0 + beat * 11.0);
        c = lerp(c, bar.y > 0.5 ? 0.85 : 0.02, step(1 - 0.022 * _strength, bar.x));
        c *= 1 + (f.z - 0.5) * 0.25 * _strength;
        return float4(saturate(c), 1);
    }

    float4 fragBlur(v2f i) : SV_Target
    {
        float4 s = 0;
        float sum = 0;
        [unroll] for (int k = -4; k <= 4; k++)
        {
            float w = exp(-0.125 * k * k);
            s += tex2D(_MainTex, i.uv + _Step.xy * k) * w;
            sum += w;
        }
        return s / sum;
    }

    float4 fragBlurOver(v2f i) : SV_Target
    {
        float3 c = lerp(tex2D(_MainTex, i.uv).rgb, tex2D(_BlurTex, i.uv).rgb, _Mix);
        float n = Hash21(i.pos.xy) - 0.5;
        return float4(saturate(c + n / 255.0), 1);
    }

    // ---- particles: canvas units are heights, so 720p and 1080p look the same ----
    struct p2f { float4 pos : SV_POSITION; float2 at : TEXCOORD0; float4 col : COLOR0; float2 look : TEXCOORD1; };

    p2f Place(float2 centre, float2 offset, float2 at, float4 col, float2 look, float shown)
    {
        p2f o;
        float2 xy = float2(centre.x + offset.x / _Aspect, centre.y + offset.y);
        o.pos = UnityObjectToClipPos(float4(shown > 0.5 ? xy : float2(-9, -9), 0, 1));
        o.at = at; o.col = col; o.look = look;
        return o;
    }

    // _amount of all the quads; fewer but larger ones in the small preview boxes.
    float Shown(float id, float total) { return step(id + 0.5, _amount * total / _Zoom); }

    p2f vertSnow(float4 v : POSITION)
    {
        float4 h = Hash4(v.z + 1.0), g = Hash4(v.z + 501.0);
        float near = h.z * h.z;
        float r = lerp(0.0022, 0.0085, near) * _size * _Zoom * (_shape > 0.5 ? 2.3 : 1.0);
        float y = frac(h.y - _T * lerp(0.045, 0.15, h.z) * _speed);
        float x = frac(h.x + _T * (g.z - 0.4) * 0.018 * _speed) + sin(_T * (0.4 + g.x) * _speed + g.y * 6.2832) * 0.012;
        float a = g.w * 6.2832 + _T * (g.x - 0.5) * 1.2 * _speed, s = sin(a), c = cos(a);
        float2 q = v.xy * r;
        return Place(float2(x, y) * 1.08 - 0.04, float2(q.x * c - q.y * s, q.x * s + q.y * c), v.xy,
            float4(_color.rgb, lerp(0.35, 1.0, h.z)), float2(near, 0), Shown(v.z, 400.0));
    }

    float4 fragSnow(p2f i) : SV_Target
    {
        float d = length(i.at);
        float dot1 = smoothstep(1.0, 0.25, d);
        // Six arms with two pairs of twigs each.
        float ang = atan2(i.at.y, i.at.x);
        float sector = 1.0472;
        ang = abs(frac(ang / sector + 0.5) - 0.5) * sector;
        float2 q = d * float2(cos(ang), sin(ang));
        float arm = smoothstep(0.085, 0.03, q.y) * step(q.x, 0.95);
        float twig1 = smoothstep(0.075, 0.025, abs(q.y - (q.x - 0.42) * 0.9)) * step(0.42, q.x) * step(q.x, 0.66);
        float twig2 = smoothstep(0.07, 0.025, abs(q.y - (q.x - 0.68) * 0.9)) * step(0.68, q.x) * step(q.x, 0.84);
        float flake = saturate(max(arm, max(twig1, twig2)) + smoothstep(0.16, 0.08, d));
        float a = i.col.a * (_shape > 0.5 ? flake : dot1);
        return float4(i.col.rgb * a, a);
    }

    p2f vertRain(float4 v : POSITION)
    {
        float4 h = Hash4(v.z + 11.0);
        float fall = h.y + _T * lerp(1.1, 2.1, h.z) * _speed;
        float4 g = Hash4(v.z * 3.0 + floor(fall) * 19.0 + 77.0);   // another place every time it starts again
        float2 dir = normalize(float2(_wind, -1));
        float2 side = float2(-dir.y, dir.x);
        float len = lerp(0.035, 0.10, h.z) * _size * _Zoom, wide = lerp(0.0007, 0.0015, h.z) * _Zoom;
        float y = 1.15 - frac(fall) * 1.3;
        float lean = _wind / _Aspect, room = abs(lean) * 0.7 + 0.05; // a slanted fall still reaches both edges
        float x = g.x * (1 + 2 * room) - room + (0.5 - y) * lean;
        return Place(float2(x, y), side * v.x * wide - dir * v.y * len, v.xy, float4(_color.rgb, lerp(0.16, 0.5, h.z) * _strength), 0,
            Shown(v.z, 400.0));
    }

    float4 fragRain(p2f i) : SV_Target
    {
        float a = i.col.a * (1 - abs(i.at.x)) * smoothstep(1.0, -0.6, i.at.y) * smoothstep(-1.0, -0.8, i.at.y);
        return float4(i.col.rgb * a, a * 0.4);
    }

    p2f vertDots(float4 v : POSITION)
    {
        float4 h = Hash4(v.z + 21.0), g = Hash4(v.z + 921.0);
        float t = _T * _speed;
        float r = lerp(0.006, 0.026, h.z * h.z * h.z) * _size * _Zoom;
        float y = frac(h.y + t * lerp(0.006, 0.028, h.z)) * 1.1 - 0.05 + sin(t * (0.2 + 0.3 * g.x) + g.y * 6.2832) * 0.02;
        float x = frac(h.x + t * (g.z - 0.5) * 0.02) * 1.1 - 0.05 + sin(t * (0.15 + 0.25 * g.w) + h.w * 6.2832) * 0.025;
        float twinkle = 0.55 + 0.45 * sin(t * (0.7 + 1.6 * g.x) + g.w * 6.2832);
        return Place(float2(x, y), v.xy * r, v.xy, float4(_color.rgb, twinkle), 0, Shown(v.z, 160.0));
    }

    float4 fragDots(p2f i) : SV_Target
    {
        float d2 = dot(i.at, i.at);
        float edge = smoothstep(1.0, 0.5, d2);
        float core = exp(-d2 * 60.0), halo = exp(-d2 * 6.0) * 0.45;
        float3 c = (lerp(i.col.rgb, float3(1, 1, 1), 0.75) * core + i.col.rgb * halo) * edge * i.col.a;
        return float4(c, 0);                                       // light only
    }

    // A camera slowly pushing in; every clip starts wide again.
    float4 fragZoom(v2f i) : SV_Target
    {
        float s = 1 + min(_amount, _speed * _Shot / 10.0);
        float2 uv = (i.uv - 0.5) / s + 0.5;
        return float4(tex2D(_MainTex, uv).rgb, 1);
    }

    // At a cut between clips: an overexposed flash (light floods in, then lets go) or a dip to black. The project fades
    // in from black and out to black.
    float4 fragCuts(v2f i) : SV_Target
    {
        float side = max(0.05, _length * 0.5);
        float d = min(_SinceCut, _UntilCut);
        if (_atCaptions > 0.5) d = min(d, min(_SinceCap, _UntilCap));
        float k = saturate(1 - d / side);
        k = k * k * (3 - 2 * k);
        float2 uv = i.uv;
        if (_cut > 2.5 && k > 0.01)
        {
            // Torn signal: bands of the picture thrown sideways, colours pulled apart, scan lines.
            float beat = floor(_T * 30.0);
            float4 band = Hash4(floor(uv.y * 24.0) + beat * 13.0);
            uv.x += (band.x - 0.5) * 0.12 * k * step(0.55, band.y);
        }
        float3 c = tex2D(_MainTex, uv).rgb;
        if (_cut > 2.5)
        {
            float s = 0.012 * k;
            c = lerp(c, float3(tex2D(_MainTex, uv + float2(s, 0)).r, c.g, tex2D(_MainTex, uv - float2(s, 0)).b), step(0.01, k));
            c *= 1 - 0.35 * k * step(0.5, frac(i.pos.y * 0.25));
            c += 0.25 * k * step(0.985, Hash21(floor(i.uv * float2(90, 400)) + floor(_T * 30.0)));
        }
        else if (_cut > 1.5) c *= 1 - k;
        else if (_cut > 0.5)
        {
            float3 hot = 1 - (1 - c) * (1 - _color.rgb);              // the picture burned towards the flash colour
            hot += _color.rgb * k * 0.6;                               // and past it at the peak
            float edge = 1 - 0.35 * length(i.uv - 0.5) * (1 - k);      // brightest in the middle as it comes and goes
            c = lerp(c, hot * edge, k);
        }
        if (_fadeIn > 0.5) c *= saturate(_T / max(0.05, _fade));
        if (_fadeOut > 0.5) c *= saturate(_UntilEnd / max(0.05, _fade));
        float n = Hash21(i.pos.xy) - 0.5;
        return float4(saturate(c + n / 255.0), 1);
    }

    // Bright parts drawn out sideways into a long tinted streak (light only, added over the picture).
    float4 fragStreak(v2f i) : SV_Target
    {
        float3 c = tex2D(_MainTex, i.uv).rgb;
        float3 sum = 0;
        float total = 0;
        [unroll] for (int k = -16; k <= 16; k++)
        {
            float x = k / 16.0;
            float w = exp(-abs(x) * 3.0);
            float3 s = tex2Dlod(_MainTex, float4(i.uv + float2(x * _reach * 0.5, 0), 0, 2)).rgb;
            float b = max(s.r, max(s.g, s.b));
            sum += w * saturate((b - _threshold) / max(0.05, 1 - _threshold));
            total += w;
        }
        float glow = sum.x / total;
        return float4(saturate(c + _color.rgb * glow * _amount * 2.0), 1);
    }

    // What a box shows its effect on when the project has no video: a night sky over hills. Drawn, not a photo.
    float4 fragSample(v2f i) : SV_Target
    {
        float2 p = i.uv;
        float3 c = lerp(float3(0.42, 0.30, 0.30), float3(0.06, 0.10, 0.20), smoothstep(0.25, 0.95, p.y));
        float2 m = (p - float2(0.74, 0.74)) * float2(_Aspect, 1);
        c += float3(1.0, 0.92, 0.75) * (smoothstep(0.085, 0.075, length(m)) * 0.8 + 0.16 * exp(-dot(m, m) * 18.0));
        c = lerp(c, float3(0.10, 0.12, 0.17), step(p.y, 0.36 + 0.09 * sin(p.x * 7.0 + 1.0)));
        c = lerp(c, float3(0.035, 0.045, 0.06), step(p.y, 0.20 + 0.07 * sin(p.x * 5.0 + 3.6)));
        return float4(c, 1);
    }
    ENDCG

    SubShader
    {
        Cull Off ZWrite Off ZTest Always Blend Off
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragFit
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragBw
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragVignette
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragFilm
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragLeak
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragGlitch
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragBlur
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragBlurOver
            ENDCG }
        Pass { Blend One OneMinusSrcAlpha
            CGPROGRAM
            #pragma vertex vertSnow
            #pragma fragment fragSnow
            ENDCG }
        Pass { Blend One OneMinusSrcAlpha
            CGPROGRAM
            #pragma vertex vertRain
            #pragma fragment fragRain
            ENDCG }
        Pass { Blend One OneMinusSrcAlpha
            CGPROGRAM
            #pragma vertex vertDots
            #pragma fragment fragDots
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragSample
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragZoom
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragCuts
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragStreak
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragDim
            ENDCG }
    }
    Fallback Off
}
