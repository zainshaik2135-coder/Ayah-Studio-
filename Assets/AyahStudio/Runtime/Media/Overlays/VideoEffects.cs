using System.Collections.Generic;
using UnityEngine;
using AyahStudio.Editor;

namespace AyahStudio.Media
{
    /// <summary>The video effects' shared material and the passes of AyahVideoFx.shader.</summary>
    public sealed class FxMaterial
    {
        public const int PassFit = 0, PassBw = 1, PassVignette = 2, PassFilm = 3, PassLeak = 4, PassGlitch = 5, PassBlur = 6, PassBlurOver = 7,
            PassSnow = 8, PassRain = 9, PassDots = 10, PassSample = 11, PassZoom = 12, PassCuts = 13, PassStreak = 14, PassDim = 15;

        private readonly string _shaderName;
        private Material _material;
        private bool _failed;

        public FxMaterial(string shader = "AyahVideoFx") { _shaderName = shader; }

        /// <summary>Null when the phone cannot run the shader (the effects then draw nothing).</summary>
        public Material Get()
        {
            if (_material != null || _failed) return _material;
            var shader = Resources.Load<Shader>(_shaderName);
            if (shader == null || !shader.isSupported)
            {
                _failed = true;
                Debug.LogWarning("[AyahDbg] video effects shader unavailable: " + _shaderName);
                return null;
            }
            return _material = new Material(shader);
        }

        /// <summary>Every setting under its own name: percent as 0..1, a choice as its number.</summary>
        /// <param name="linear">The source is the captions' layer in linear light, not the gamma picture.</param>
        public Material Set(ResolvedOverlay settings, RenderTexture dst, in FxTime at, bool linear = false)
        {
            var m = Get();
            var def = OverlayCatalog.Find(settings.Type);
            foreach (var f in def.Fields)
            {
                string name = "_" + f.Key;
                if (f.Kind == StyleFieldKind.Number) m.SetFloat(name, settings.Number(f.Key) * (f.Unit == "%" ? 0.01f : 1f));
                else if (f.Kind == StyleFieldKind.Choice) m.SetFloat(name, System.Array.IndexOf(f.Options, settings.Raw(f.Key)));
                else if (f.Kind == StyleFieldKind.Color) m.SetVector(def.Node ? name + "_rgb" : name, settings.Colour(f.Key));
            }
            m.SetFloat("_Linear", linear ? 1f : 0f);
            m.SetFloat("_T", at.Seconds);
            m.SetFloat("_Shot", at.Shot);
            m.SetFloat("_SinceCut", at.SinceCut);
            m.SetFloat("_UntilCut", at.UntilCut);
            m.SetFloat("_UntilEnd", at.UntilEnd);
            m.SetFloat("_ShotIndex", at.ShotIndex);
            m.SetFloat("_SinceCap", at.SinceCaption);
            m.SetFloat("_UntilCap", at.UntilCaption);
            m.SetFloat("_Zoom", at.Zoom);
            m.SetFloat("_Res", at.Res);
            m.SetFloat("_Aspect", dst.width / (float)dst.height);
            return m;
        }

        public void Dispose()
        {
            if (_material != null) Object.Destroy(_material);
            _material = null;
        }
    }

    /// <summary>When an effect is drawn: timeline seconds, and how much larger its details are (small preview boxes).</summary>
    public readonly struct FxTime
    {
        private const float Far = 1e6f;
        public readonly float Seconds, Zoom;
        /// <summary>Seconds since the clip started, since / until the nearest cut, until the project ends (far = none).</summary>
        public readonly float Shot, SinceCut, UntilCut, UntilEnd, ShotIndex, SinceCaption, UntilCaption;

        /// <summary>Working size / the picture's size: details counted in pixels keep their size in a smaller working copy.</summary>
        public readonly float Res;

        public FxTime(double seconds, float zoom = 1f, float res = 1f)
        {
            Seconds = (float)seconds; Zoom = zoom; Res = res;
            Shot = Seconds; SinceCut = UntilCut = UntilEnd = SinceCaption = UntilCaption = Far; ShotIndex = 0;
        }

        public FxTime(double seconds, ShotPlace place, float zoom = 1f, float res = 1f)
        {
            Seconds = (float)seconds; Zoom = zoom; Res = res;
            Shot = (float)place.SinceShot;
            SinceCut = Clamp(place.SinceCut); UntilCut = Clamp(place.UntilCut); UntilEnd = Clamp(place.UntilEnd);
            ShotIndex = place.ShotIndex; SinceCaption = Clamp(place.SinceCaption); UntilCaption = Clamp(place.UntilCaption);
        }

        private static float Clamp(double v) => double.IsInfinity(v) || v > Far ? Far : (float)v;
    }

    /// <summary>An effect that is one pass over the whole picture.</summary>
    public sealed class PassEffect : IOverlayRenderer
    {
        private readonly FxMaterial _fx;
        private readonly int _pass;
        public string Type { get; }
        public bool Ready => _fx.Get() != null;
        public PassEffect(string type, FxMaterial fx, int pass) { Type = type; _fx = fx; _pass = pass; }
        public void Apply(RenderTexture src, RenderTexture dst, ResolvedOverlay settings, in FxTime at) =>
            Graphics.Blit(src, dst, _fx.Set(settings, dst, at), _pass);
        public void Dispose() { }
    }

    /// <summary>Snow, rain, dots: small quads over the picture, placed by the shader from the time alone.</summary>
    public sealed class ParticleEffect : IOverlayRenderer
    {
        private const int Count = 400; // the shader's largest total
        private static Mesh _quads;
        private readonly FxMaterial _fx;
        private readonly int _pass;
        public string Type { get; }
        public bool Ready => _fx.Get() != null;
        public ParticleEffect(string type, FxMaterial fx, int pass) { Type = type; _fx = fx; _pass = pass; }

        public void Apply(RenderTexture src, RenderTexture dst, ResolvedOverlay settings, in FxTime at)
        {
            Graphics.Blit(src, dst);
            var material = _fx.Set(settings, dst, at);
            var previous = RenderTexture.active;
            Graphics.SetRenderTarget(dst);
            GL.PushMatrix();
            GL.LoadOrtho(); // 0..1 over the picture, bottom-left origin
            if (material.SetPass(_pass)) Graphics.DrawMeshNow(Quads(), Matrix4x4.identity);
            GL.PopMatrix();
            RenderTexture.active = previous;
        }

        private static Mesh Quads()
        {
            if (_quads != null) return _quads;
            var corners = new List<Vector3>(Count * 4);
            var index = new List<int>(Count * 6);
            for (int i = 0; i < Count; i++)
            {
                int v = corners.Count;
                corners.Add(new Vector3(-1, -1, i)); corners.Add(new Vector3(1, -1, i));
                corners.Add(new Vector3(1, 1, i)); corners.Add(new Vector3(-1, 1, i));
                index.AddRange(new[] { v, v + 1, v + 2, v, v + 2, v + 3 });
            }
            _quads = new Mesh { name = "FxQuads", hideFlags = HideFlags.HideAndDontSave };
            _quads.SetVertices(corners);
            _quads.SetTriangles(index, 0);
            return _quads;
        }

        public void Dispose() { }
    }

    /// <summary>
    /// A soft blur of the whole picture, worked out on a small copy (270 px short edge, whatever the output size: the same
    /// look in every export, and cheap).
    /// </summary>
    public sealed class BlurEffect : IOverlayRenderer
    {
        private const int Edge = 270, Rounds = 3;
        private const float Widest = 0.035f; // of the picture's height, at 100%
        private readonly FxMaterial _fx;
        public string Type => OverlayCatalog.Blur;
        public bool Ready => _fx.Get() != null;
        public BlurEffect(FxMaterial fx) { _fx = fx; }

        public void Apply(RenderTexture src, RenderTexture dst, ResolvedOverlay settings, in FxTime at)
        {
            var m = _fx.Set(settings, dst, at);
            float amount = settings.Number(OverlayCatalog.Amount) * 0.01f;
            float scale = Mathf.Min(1f, Edge / (float)Mathf.Min(src.width, src.height));
            int w = Mathf.Max(1, Mathf.RoundToInt(src.width * scale)), h = Mathf.Max(1, Mathf.RoundToInt(src.height * scale));
            var half = RenderTexture.GetTemporary(Mathf.Max(w, src.width / 2), Mathf.Max(h, src.height / 2), 0, src.format);
            half.filterMode = FilterMode.Bilinear;
            Graphics.Blit(src, half);
            var a = RenderTexture.GetTemporary(w, h, 0, src.format);
            var b = RenderTexture.GetTemporary(w, h, 0, src.format);
            a.filterMode = b.filterMode = FilterMode.Bilinear;
            a.wrapMode = b.wrapMode = TextureWrapMode.Clamp;
            Graphics.Blit(half, a);
            RenderTexture.ReleaseTemporary(half);
            // One round's blur is 2 taps wide; rounds add up as their squares do.
            float tap = amount * Widest * Mathf.Min(w, h) / (2f * Mathf.Sqrt(Rounds));
            for (int i = 0; i < Rounds; i++)
            {
                m.SetVector("_Step", new Vector4(tap / w, 0));
                Graphics.Blit(a, b, m, FxMaterial.PassBlur);
                m.SetVector("_Step", new Vector4(0, tap / h));
                Graphics.Blit(b, a, m, FxMaterial.PassBlur);
            }
            m.SetTexture("_BlurTex", a);
            m.SetFloat("_Mix", Mathf.Clamp01(amount * 8f)); // the small copy alone is already soft: it comes in gently
            Graphics.Blit(src, dst, m, FxMaterial.PassBlurOver);
            RenderTexture.ReleaseTemporary(a);
            RenderTexture.ReleaseTemporary(b);
        }

        public void Dispose() { }
    }
}
