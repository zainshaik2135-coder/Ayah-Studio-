// Text glow on the captions: the same glow as the glow sample (Tools/glow-sample NodeGlow.shader), our own code.
// The app is in gamma colour, so the text is first turned into linear light and the last pass turns it back.
// 0 the letters (Arabic and/or translation) in linear light, gold on  1 prefilter  2 downsample  3 tent upsample + finer level
// 4 composite: video or backdrop, plain text, glowing text, glow added as light, dithered to 8-bit
// 5 + 6 = pass 4 in two steps (export): 5 the finished glowing text layer alone, kept while the caption stands
// still; 6 the composite with it. Same arithmetic, so the same picture.  7 the glow's blur, sideways half (before 3, 4, 5)
// Light sweep and glitch (TEXT_FX) work on the finished text in 4 and 6: the glow is never built again for them.
Shader "Hidden/AyahTextGlow"
{
    Properties { _MainTex ("Texture", 2D) = "black" {} }

    CGINCLUDE
    #include "UnityCG.cginc"
    #include "AyahFx.cginc"
    sampler2D _MainTex;
    sampler2D _BaseTex;
    float4 _Texel;
    float _Low, _High, _Spread, _Intensity;
    float4 _Tint, _BackColor, _BaseRect;
    sampler2D _TextTex, _PlainTex;
    sampler2D_float _LayerTex;
    sampler2D _TrTex;
    float4 _Which, _ArBox, _TrBox;                                 // x Arabic, y translation; boxes: uv, bottom-left origin
    float4 _Gold, _GoldLight, _GoldDark, _Sweep, _SweepAt, _SweepColor, _Tear;
    float _T, _Often, _Split, _Wide;                               // _Wide: output width in pixels

    struct v2f { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; };
    v2f vert(appdata_img v) { v2f o; o.pos = UnityObjectToClipPos(v.vertex); o.uv = v.texcoord; return o; }

    float4 Box4(float2 uv)
    {
        float4 d = _Texel.xyxy * float4(-0.5, -0.5, 0.5, 0.5);
        return (tex2D(_MainTex, uv + d.xy) + tex2D(_MainTex, uv + d.zy) + tex2D(_MainTex, uv + d.xw) + tex2D(_MainTex, uv + d.zw)) * 0.25;
    }

    // Wide 13-tap downsample (the public "13-tap" bloom pattern: centre, +-1 diagonals, +-2 cross/corners),
    // reaching ~2 source texels like Node's downsample. A plain 2x2 box leaves the coarse levels blocky and narrow.
    float4 Down13(float2 uv)
    {
        float2 t = _Texel.xy;
        float4 a = tex2D(_MainTex, uv + t * float2(-2,  2)), b = tex2D(_MainTex, uv + t * float2(0,  2)), c = tex2D(_MainTex, uv + t * float2(2,  2));
        float4 d = tex2D(_MainTex, uv + t * float2(-2,  0)), e = tex2D(_MainTex, uv),                     f = tex2D(_MainTex, uv + t * float2(2,  0));
        float4 g = tex2D(_MainTex, uv + t * float2(-2, -2)), h = tex2D(_MainTex, uv + t * float2(0, -2)), k = tex2D(_MainTex, uv + t * float2(2, -2));
        float4 j = tex2D(_MainTex, uv + t * float2(-1,  1)), l = tex2D(_MainTex, uv + t * float2(1,  1));
        float4 m = tex2D(_MainTex, uv + t * float2(-1, -1)), n = tex2D(_MainTex, uv + t * float2(1, -1));
        return e * 0.125 + (a + c + g + k) * 0.03125 + (b + d + f + h) * 0.0625 + (j + l + m + n) * 0.125;
    }

    float4 fragPrefilter(v2f i) : SV_Target
    {
        float4 c = Down13(i.uv);                                  // premultiplied layer colour, blurred like Node's prefilter
        float3 rgb = max(c.rgb, 0);
        float len = length(rgb);
        if (len > _High) rgb *= _High / len;                      // High = brightest a colour may count
        rgb *= 0.909;                                             // Node's prefilter headroom
        float br = max(rgb.r, max(rgb.g, rgb.b));
        float k = max(br - _Low, 0) / max(br, 1e-4);              // hard threshold at Low
        // The glow keeps the layer's (blurred) coverage, like Node: as it is laid on, it COVERS what is under
        // it by that much instead of only adding light. That is what makes the glow take the text's colour
        // over bright video (adding alone washed it out).
        return float4(rgb * k * _Tint.rgb, c.a * _Tint.a);
    }

    float4 fragDown(v2f i) : SV_Target { return Down13(i.uv); }

    // 5x5 Gaussian (sigma 1 tap), taps spaced by _Spread texels (reach 2 x spread), in two steps: pass 7 blurs the
    // source sideways at the width it is wanted in, then the pass that uses it blurs up and down. The weights and
    // the bilinear taps both split by axis, so it is the same blur with 10 taps instead of 25.
    float4 Tap(sampler2D t, float2 uv) { return tex2Dlod(t, float4(uv, 0, 0)); } // no mips anywhere; allowed inside a branch

    float4 Gauss5(float2 uv, float2 t)
    {
        float4 s = 0;
        float wsum = 0;
        [unroll] for (int k = -2; k <= 2; k++)
        {
            float w = exp(-0.5 * k * k);
            s += Tap(_MainTex, uv + t * k) * w;
            wsum += w;
        }
        return s / wsum;
    }
    float4 fragSideways(v2f i) : SV_Target { return Gauss5(i.uv, float2(_Texel.x * _Spread, 0)); }
    float4 UpDown(float2 uv) { return Gauss5(uv, float2(0, _Texel.y * _Spread)); }

    // Blurred coarser level PLUS the finer level: light from every level adds up.
    float4 fragUp(v2f i) : SV_Target { return UpDown(i.uv) + tex2D(_BaseTex, i.uv); }

    float4 ToLinear(float4 c)                                      // premultiplied, gamma
    {
        if (c.a <= 0) return 0;
        return float4(GammaToLinearSpace(saturate(c.rgb / c.a)) * c.a, c.a);
    }

    // Polished metal: two bright bands over the box, a little slanted. A dark shadow or outline stays dark.
    float4 Gilded(float4 c, float2 uv, float4 box, float amount)
    {
        float2 p = (uv - box.xy) / box.zw;
        float shine = 0.5 + 0.5 * cos((p.y * 1.7 + p.x * 0.35 - 0.2) * 6.2832);
        float3 gold = lerp(_GoldDark.rgb, _GoldLight.rgb, smoothstep(0.05, 0.95, shine));
        float bright = max(c.r, max(c.g, c.b));
        return float4(lerp(c.rgb, gold * bright, amount), c.a);
    }

    float4 fragLetters(v2f i) : SV_Target
    {
        float4 a = Gilded(ToLinear(tex2D(_MainTex, i.uv)), i.uv, _ArBox, _Gold.x) * _Which.x;
        float4 t = Gilded(ToLinear(tex2D(_TrTex, i.uv)), i.uv, _TrBox, _Gold.y) * _Which.y;
        return a + t * (1 - a.a);
    }

    // A tint too faint for 8-bit video becomes neutral. Video stores colour in whole chroma steps: a glow that is
    // ALMOST white (#F8F5F5) fades through "one step of olive" and "one step of pink", seen as coloured rings in
    // the exported file and not in the preview. Under 1.5 steps = exactly grey, from 2.5 steps = untouched.
    float3 SettleTint(float3 lin)
    {
        float3 c = LinearToGammaSpace(max(lin, 0));
        float y = dot(c, float3(0.2126, 0.7152, 0.0722));
        float3 d = c - y;
        float steps = 224.0 * max(abs(d.b) / 1.8556, abs(d.r) / 1.5748);
        return GammaToLinearSpace(max(y + d * smoothstep(1.5, 2.5, steps), 0));
    }

    // The glowing text's layer, as Node builds it: text + glow x Intensity, colour AND coverage (the glow
    // is blurred once more as it is laid on), then laid over everything below like any layer.
    float4 GlowLayer(float2 uv)
    {
        float4 t = Tap(_TextTex, uv);                              // glowing text
        float4 g = UpDown(uv) * _Intensity;
        return float4(SettleTint(t.rgb + g.rgb), saturate(t.a + g.a));
    }

    float4 Over(float4 plain, float4 layer) { return float4(plain.rgb * (1 - layer.a) + layer.rgb, plain.a * (1 - layer.a) + layer.a); }

    // Everything the text adds, at one place: the plain text under the glowing one.
    // kept = the finished layer from before (export); always a constant, so only one side is compiled.
    float4 Layer(float2 uv, bool kept)
    {
        if (kept) return tex2Dlod(_LayerTex, float4(uv, 0, 0));
        return GlowLayer(uv);
    }
    float4 Text(float2 uv, bool kept) { return Over(Tap(_PlainTex, uv), Layer(uv, kept)); }

    float InBox(float2 uv, float4 box)                             // with room for marks and glow around the letters
    {
        float2 p = (uv - box.xy) / box.zw;
        float y = 0.18;
        return step(-y, p.y) * step(p.y, 1 + y);
    }

    float Band(float2 uv, float4 box)
    {
        float2 p = (uv - box.xy) / box.zw;
        float d = (p.x + (p.y - 0.5) * 0.08 - _SweepAt.x) / _SweepAt.y;
        return exp(-d * d) * InBox(uv, box);
    }

#ifdef TEXT_FX
    float4 TextWithEffects(float2 uv, bool kept)
    {
        float tear = max(InBox(uv, _ArBox) * _Tear.x, InBox(uv, _TrBox) * _Tear.y) * Burst(_T, _Often);
        float4 t;
        [branch] if (tear > 0)
        {
            // Whole pixels: the export reads its kept layer unfiltered, the preview computes it afresh.
            float2 at = uv + float2(floor(Tear(uv.y, _T) * tear * 0.9 * _Wide + 0.5) / _Wide, 0);
            float s = (0.0015 + 0.005 * Hash4(floor(_T * 15.0) + 55.0).x) * _Split;
            s = floor(s * _Wide + 0.5) / _Wide;
            float4 l = Text(at + float2(s, 0), kept), m = Text(at, kept), r = Text(at - float2(s, 0), kept);
            t = float4(l.r, m.g, r.b, max(m.a, max(l.a, r.a)));
        }
        else t = Text(uv, kept);
        float band = max(Band(uv, _ArBox) * _Sweep.x, Band(uv, _TrBox) * _Sweep.y);
        float bright = max(t.r, max(t.g, t.b));
        t.rgb = lerp(t.rgb, _SweepColor.rgb * bright, saturate(band)) * (1 + band * 1.5);
        return t;
    }
#endif

    float4 Finish(v2f i, bool kept)
    {
        float2 b = (i.uv - _BaseRect.xy) / _BaseRect.zw;           // the picture, fitted inside the canvas
        float inside = step(0, b.x) * step(b.x, 1) * step(0, b.y) * step(b.y, 1);
        float3 col = GammaToLinearSpace(lerp(_BackColor.rgb, tex2D(_BaseTex, b).rgb, inside));
#ifdef TEXT_FX
        float4 t = TextWithEffects(i.uv, kept);
        col = col * (1 - t.a) + t.rgb;
#else
        float4 plain = tex2D(_PlainTex, i.uv), layer = Layer(i.uv, kept);
        col = col * (1 - plain.a) + plain.rgb;                     // text that does not glow
        col = col * (1 - layer.a) + layer.rgb;                     // the glowing text's layer over it
#endif
        float n = frac(52.9829189 * frac(dot(i.pos.xy, float2(0.06711056, 0.00583715))));
        return float4(saturate(LinearToGammaSpace(saturate(col)) + (n - 0.5) / 255.0), 1);
    }

    float4 fragComposite(v2f i) : SV_Target { return Finish(i, false); }
    float4 fragKept(v2f i) : SV_Target { return Finish(i, true); }
    float4 fragLayer(v2f i) : SV_Target { return GlowLayer(i.uv); }

    // The text alone, for effects that lie on the captions too (AyahNodeFx): 8 built now, 9 from the kept layer.
    float4 TextOnly(float2 uv, bool kept)
    {
#ifdef TEXT_FX
        return TextWithEffects(uv, kept);
#else
        return Text(uv, kept);
#endif
    }
    float4 fragText(v2f i) : SV_Target { return TextOnly(i.uv, false); }
    float4 fragTextKept(v2f i) : SV_Target { return TextOnly(i.uv, true); }

    // 10 one of the two texts cut out (_Part 1 = Arabic, 0 = translation): every place belongs to the nearer box,
    // so glow and marks around the letters go with their own text. 11 the moved one over the other.
    float _Part, _Aspect;
    float Away(float2 uv, float4 box)
    {
        float2 d = abs(uv - box.xy - box.zw * 0.5) - box.zw * 0.5;
        d.x *= _Aspect;
        return length(max(d, 0)) + min(max(d.x, d.y), 0);
    }
    float4 fragPart(v2f i) : SV_Target
    {
        float arabic = smoothstep(-0.004, 0.004, Away(i.uv, _TrBox) - Away(i.uv, _ArBox));
        return tex2D(_MainTex, i.uv) * lerp(1 - arabic, arabic, _Part);
    }
    float4 fragJoin(v2f i) : SV_Target { return Over(tex2D(_PlainTex, i.uv), tex2D(_MainTex, i.uv)); }
    ENDCG

    SubShader
    {
        Cull Off ZWrite Off ZTest Always Blend Off
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragLetters
            ENDCG }
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragPrefilter
            ENDCG }
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragDown
            ENDCG }
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragUp
            ENDCG }
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragComposite
            #pragma multi_compile_local _ TEXT_FX
            ENDCG }
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragLayer
            ENDCG }
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragKept
            #pragma multi_compile_local _ TEXT_FX
            ENDCG }
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragSideways
            ENDCG }
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragText
            #pragma multi_compile_local _ TEXT_FX
            ENDCG }
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragTextKept
            #pragma multi_compile_local _ TEXT_FX
            ENDCG }
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragPart
            ENDCG }
        Pass {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragJoin
            ENDCG }
    }
    Fallback Off
}
