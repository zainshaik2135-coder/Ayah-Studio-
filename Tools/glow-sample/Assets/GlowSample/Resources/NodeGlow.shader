// Per-layer glow, built the way Node Video's glow behaves (our own code; see Tools/glow-sample/NODE-GLOW-NOTES.md):
// bright parts are tinted FIRST, then a mip chain is built and every level's light is ADDED on the way back up
// (no averaging). Next to the letters all levels stack far above 1.0 and each colour channel clips in turn:
// white at the letters, then the tint's brighter hues, then a soft tail = the colour band.
// 0 prefilter (blur, clamp to High, hard threshold at Low, tint)  1 downsample  2 tent upsample + finer level
// 3 layer over frame (premultiplied)  4 glow added as light (+ Preserve Alpha)  5 final dither to 8-bit
Shader "GlowSample/NodeGlow"
{
    Properties { _MainTex ("Texture", 2D) = "black" {} }

    CGINCLUDE
    #include "UnityCG.cginc"
    sampler2D _MainTex;
    sampler2D _BaseTex;
    float4 _Texel;
    float _Low, _High, _Spread, _Intensity, _Preserve;
    float4 _Tint;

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
        float br = max(rgb.r, max(rgb.g, rgb.b));
        float k = max(br - _Low, 0) / max(br, 1e-4);              // hard threshold at Low
        return float4(rgb * k * _Tint.rgb, c.a * k);
    }

    float4 fragDown(v2f i) : SV_Target { return Down13(i.uv); }

    // 5x5 Gaussian (sigma 1 tap), taps spaced by _Spread texels of _MainTex (reach 2 x spread).
    float4 Gauss5(float2 uv)
    {
        float2 t = _Texel.xy * _Spread;
        float4 s = 0;
        float wsum = 0;
        [unroll] for (int y = -2; y <= 2; y++)
        {
            [unroll] for (int x = -2; x <= 2; x++)
            {
                float w = exp(-0.5 * (x * x + y * y));
                s += tex2D(_MainTex, uv + float2(x, y) * t) * w;
                wsum += w;
            }
        }
        return s / wsum;
    }

    // Blurred coarser level PLUS the finer level: light from every level adds up.
    float4 fragUp(v2f i) : SV_Target { return Gauss5(i.uv) + tex2D(_BaseTex, i.uv); }

    float4 fragOver(v2f i) : SV_Target { return tex2D(_MainTex, i.uv); }

    // Like Node, the glow is blurred once more as it is laid on: softens the rim at the letters.
    float4 fragAdd(v2f i) : SV_Target
    {
        float3 g = Gauss5(i.uv).rgb * _Intensity;
        if (_Preserve > 0.5) g *= tex2D(_BaseTex, i.uv).a;   // glow stays inside the layer's own shape
        return float4(g, 0);
    }

    float4 fragFinal(v2f i) : SV_Target
    {
        // Frame is LINEAR light (project is in linear colour, like Node). Clipping above 1 is kept: it turns the
        // stacked glow white at the letters. The display target is sRGB, so dither in sRGB steps (encode, add
        // noise, decode; the hardware encodes again on write): no banding in the dark tail.
        float3 c = saturate(tex2D(_MainTex, i.uv).rgb);
        float n = frac(52.9829189 * frac(dot(i.pos.xy, float2(0.06711056, 0.00583715))));
    #if defined(UNITY_COLORSPACE_GAMMA)
        return float4(saturate(c + (n - 0.5) / 255.0), 1);
    #else
        float3 s = saturate(LinearToGammaSpace(c) + (n - 0.5) / 255.0);
        return float4(GammaToLinearSpace(s), 1);
    #endif
    }
    ENDCG

    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass { Blend Off
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragPrefilter
            ENDCG }
        Pass { Blend Off
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragDown
            ENDCG }
        Pass { Blend Off
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragUp
            ENDCG }
        Pass { Blend One OneMinusSrcAlpha
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragOver
            ENDCG }
        Pass { Blend One One
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragAdd
            ENDCG }
        Pass { Blend Off
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragFinal
            ENDCG }
    }
    Fallback Off
}
