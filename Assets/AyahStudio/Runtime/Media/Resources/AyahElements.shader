// Elements (surah name, reciter, own text, logos) laid over a video frame in the export. Our own code.
// Pass 0: copy the picture. Pass 1: lay the elements' panel texture over it (UI Toolkit draws into a cleared
// transparent target, so its colours are already multiplied by their coverage: premultiplied).
Shader "Hidden/AyahElements"
{
    Properties { _MainTex ("Texture", 2D) = "black" {} }

    CGINCLUDE
    #include "UnityCG.cginc"
    sampler2D _MainTex;
    struct v2f { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; };
    v2f vert(appdata_img v) { v2f o; o.pos = UnityObjectToClipPos(v.vertex); o.uv = v.texcoord; return o; }
    float4 fragCopy(v2f i) : SV_Target { return float4(tex2D(_MainTex, i.uv).rgb, 1); }
    float4 fragOver(v2f i) : SV_Target { return tex2D(_MainTex, i.uv); }
    ENDCG

    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass { CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragCopy
            ENDCG }
        Pass { Blend One OneMinusSrcAlpha
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment fragOver
            ENDCG }
    }
    Fallback Off
}
