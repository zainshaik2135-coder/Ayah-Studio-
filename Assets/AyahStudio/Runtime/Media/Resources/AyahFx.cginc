// Shared by the video effects (AyahVideoFx) and the text effects (AyahTextGlow). Our own code.
#ifndef AYAH_FX_INCLUDED
#define AYAH_FX_INCLUDED

// Everything that moves is computed from the timeline time and these fixed numbers, never from the frame before:
// the same time gives the same picture after a seek, on the preview and in the export.
float4 Hash4(float n)
{
    float4 p = frac(n * float4(0.1031, 0.1030, 0.0973, 0.1099));
    p += dot(p, p.wzxy + 33.33);
    return frac((p.xxyz + p.yzzw) * p.zywx);
}

float Hash21(float2 v)
{
    float3 p = frac(v.xyx * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return frac((p.x + p.y) * p.z);
}

// Short bursts: 1 while one runs, else 0. often 0..1 = about every 6 s .. every second.
float Burst(float t, float often)
{
    float period = lerp(6.0, 1.0, saturate(often));
    float k = floor(t / period);
    float4 h = Hash4(k + 7.0);
    float from = h.x * 0.55 * period;
    float at = t - k * period;
    return step(from, at) * step(at, from + lerp(0.22, 0.42, h.y));
}

// A signal tear: how far this row slides sideways (in picture widths). Three strip heights, new ones 15 times a second.
float Tear(float y, float t)
{
    float beat = floor(t * 15.0);
    float4 a = Hash4(floor(y * 7.0 + beat * 0.37) + beat * 13.0);
    float4 b = Hash4(floor(y * 26.0) + beat * 31.0 + 400.0);
    float4 c = Hash4(floor(y * 90.0) + beat * 17.0 + 900.0);
    return step(0.72, a.x) * (a.y - 0.5) * 0.10 + step(0.80, b.x) * (b.y - 0.5) * 0.16 + step(0.86, c.x) * (c.y - 0.5) * 0.08;
}
#endif
