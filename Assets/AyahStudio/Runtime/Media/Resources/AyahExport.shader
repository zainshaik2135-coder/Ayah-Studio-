// Export frame passes (our own code). All coordinates: canvas uv, v = 1 at the top.
// 0 video frame from NV12 (Y R8 + interleaved UV RG16) (rotation, fitted inside _Rect, black outside)
// 1 picture fitted inside _Rect (images, backdrop pictures), _BackColor outside
// 2 / 3 pack Y / interleaved UV (NV12) of the finished frame: 4 bytes per RGBA texel, rows top first (BT.709, limited)
Shader "Hidden/AyahExport"
{
    Properties { _MainTex ("Texture", 2D) = "black" {} }

    CGINCLUDE
    #include "UnityCG.cginc"
    sampler2D _MainTex, _YTex, _UVTex;
    float4 _Rect;       // x, y (top-left, canvas uv), width, height of the picture
    float4 _BackColor;
    float4 _Size;       // output width, height in pixels of the FRAME (not of the packed target)
    float _Rot, _Bt709, _FullRange;

    struct v2f { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; };
    v2f vert(appdata_img v) { v2f o; o.pos = UnityObjectToClipPos(v.vertex); o.uv = v.texcoord; return o; }

    // Canvas uv (v up) -> picture uv (top-left origin); outside = -1.
    float2 InPicture(float2 uv)
    {
        float2 p = float2(uv.x, 1 - uv.y);
        float2 q = (p - _Rect.xy) / _Rect.zw;
        return (q.x < 0 || q.y < 0 || q.x > 1 || q.y > 1) ? float2(-1, -1) : q;
    }

    float4 fragVideo(v2f i) : SV_Target
    {
        float2 d = InPicture(i.uv);
        if (d.x < 0) return float4(0, 0, 0, 1);
        float2 c = d;                                              // display -> coded (clockwise rotation)
        if (_Rot > 45 && _Rot < 135) c = float2(d.y, 1 - d.x);
        else if (_Rot >= 135 && _Rot < 225) c = float2(1 - d.x, 1 - d.y);
        else if (_Rot >= 225) c = float2(1 - d.y, d.x);
        float2 t = c;                                              // planes were uploaded top row first: v = 0 is the TOP
        float y = tex2D(_YTex, t).r;
        float2 uv = tex2D(_UVTex, t).rg - 0.5;
        float u = uv.x, v = uv.y;
        if (_FullRange < 0.5) { y = (y - 16.0 / 255.0) * 255.0 / 219.0; u *= 255.0 / 224.0; v *= 255.0 / 224.0; }
        float3 rgb = _Bt709 > 0.5
            ? float3(y + 1.5748 * v, y - 0.1873 * u - 0.4681 * v, y + 1.8556 * u)
            : float3(y + 1.402 * v, y - 0.344136 * u - 0.714136 * v, y + 1.772 * u);
        return float4(saturate(rgb), 1);
    }

    float4 fragPicture(v2f i) : SV_Target
    {
        float2 d = InPicture(i.uv);
        if (d.x < 0) return float4(_BackColor.rgb, 1);
        return float4(tex2D(_MainTex, float2(d.x, 1 - d.y)).rgb, 1);
    }

    // The frame pixel (x, y), y counted from the TOP.
    float3 Pixel(float x, float y) { return saturate(tex2D(_MainTex, float2((x + 0.5) / _Size.x, 1 - (y + 0.5) / _Size.y)).rgb); }
    float Luma(float3 c) { return 16.0 / 255.0 + (219.0 / 255.0) * dot(c, float3(0.2126, 0.7152, 0.0722)); }
    float Cb(float3 c) { return 0.5 + (224.0 / 255.0) * dot(c, float3(-0.1146, -0.3854, 0.5)); }
    float Cr(float3 c) { return 0.5 + (224.0 / 255.0) * dot(c, float3(0.5, -0.4542, -0.0458)); }

    // Packed target texel -> its row (top first) and first pixel. _ScreenParams = packed target size.
    float2 Texel(v2f i) { return floor(i.pos.xy); }

    float4 fragY(v2f i) : SV_Target
    {
        float2 t = Texel(i);
        float row = t.y;                                           // GL: target row 0 = first row read back
        float4 o;
        o.r = Luma(Pixel(t.x * 4 + 0, row)); o.g = Luma(Pixel(t.x * 4 + 1, row));
        o.b = Luma(Pixel(t.x * 4 + 2, row)); o.a = Luma(Pixel(t.x * 4 + 3, row));
        return o;
    }

    float3 Avg(float x, float y) { return (Pixel(x, y) + Pixel(x + 1, y) + Pixel(x, y + 1) + Pixel(x + 1, y + 1)) * 0.25; }

    // Two chroma samples per texel: U0 V0 U1 V1.
    float4 fragUV(v2f i) : SV_Target
    {
        float2 t = Texel(i);
        float3 a = Avg((t.x * 2 + 0) * 2, t.y * 2), b = Avg((t.x * 2 + 1) * 2, t.y * 2);
        return float4(Cb(a), Cr(a), Cb(b), Cr(b));
    }
    ENDCG

    SubShader
    {
        Cull Off ZWrite Off ZTest Always Blend Off
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragVideo
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragPicture
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragY
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragUV
            ENDCG }
    }
    Fallback Off
}
