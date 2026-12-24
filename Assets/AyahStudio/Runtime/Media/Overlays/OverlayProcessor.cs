using System.Collections.Generic;
using UnityEngine;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.Media
{
    /// <summary>One video effect's GPU work: reads <c>src</c>, writes <c>dst</c> (same size).</summary>
    public interface IOverlayRenderer
    {
        string Type { get; }
        bool Ready { get; }
        void Apply(RenderTexture src, RenderTexture dst, ResolvedOverlay settings, in FxTime at);
        void Dispose();
    }

    /// <summary>
    /// Runs the project's video effects over the picture under the captions, for the preview, the export and the small
    /// boxes. With none on it returns the source untouched (no copy, no cost). To add one, implement
    /// <see cref="IOverlayRenderer"/>, register it in the constructor, and add its definition to the catalog.
    /// </summary>
    public sealed class OverlayProcessor
    {
        private readonly Dictionary<string, IOverlayRenderer> _renderers = new Dictionary<string, IOverlayRenderer>();
        private readonly FxMaterial _fx = new FxMaterial();
        private readonly FxMaterial _nodeFx = new FxMaterial(NodeEffects.Shader);
        private RenderTexture _a, _b;

        // What is on, worked out again only when something changed.
        private readonly List<(OverlayDef def, ResolvedOverlay settings)> _on = new List<(OverlayDef, ResolvedOverlay)>();
        private ProjectDocument _doc;
        private object _list;
        private int _version = -1;

        public OverlayProcessor()
        {
            Register(new BlurEffect(_fx));
            Register(new PassEffect(OverlayCatalog.BlackWhite, _fx, FxMaterial.PassBw));
            Register(new PassEffect(OverlayCatalog.Vignette, _fx, FxMaterial.PassVignette));
            Register(new ParticleEffect(OverlayCatalog.Snow, _fx, FxMaterial.PassSnow));
            Register(new ParticleEffect(OverlayCatalog.Rain, _fx, FxMaterial.PassRain));
            Register(new ParticleEffect(OverlayCatalog.Dots, _fx, FxMaterial.PassDots));
            Register(new PassEffect(OverlayCatalog.LightLeak, _fx, FxMaterial.PassLeak));
            Register(new PassEffect(OverlayCatalog.Film, _fx, FxMaterial.PassFilm));
            Register(new PassEffect(OverlayCatalog.Glitch, _fx, FxMaterial.PassGlitch));
            Register(new PassEffect(OverlayCatalog.Zoom, _fx, FxMaterial.PassZoom));
            Register(new PassEffect(OverlayCatalog.Cuts, _fx, FxMaterial.PassCuts));
            Register(new PassEffect(OverlayCatalog.Streak, _fx, FxMaterial.PassStreak));
            Register(new PassEffect(OverlayCatalog.Dim, _fx, FxMaterial.PassDim));
            foreach (var def in NodeEffects.All) Register(new PassEffect(def.Type, _nodeFx, def.Pass));
        }

        private void Register(IOverlayRenderer r) => _renderers[r.Type] = r;

        public bool Knows(string type) => _renderers.ContainsKey(type);

        private void Refresh(ProjectDocument doc)
        {
            if (ReferenceEquals(doc, _doc) && ReferenceEquals(doc?.overlays, _list) && _version == OverlayRules.Version) return;
            _doc = doc; _list = doc?.overlays; _version = OverlayRules.Version;
            _on.Clear();
            foreach (var def in OverlayCatalog.In(EffectSection.Video))
                if (OverlayRules.IsOnVideo(doc, def) && _renderers.TryGetValue(def.Type, out var r) && r.Ready)
                    _on.Add((def, OverlayRules.Resolve(doc, def.Type)));
            _on.Sort((x, y) => x.def.Slot.CompareTo(y.def.Slot));
        }

        /// <summary>True when something would be drawn over the picture.</summary>
        public bool Active(ProjectDocument doc) { Refresh(doc); return _on.Count > 0 || ClipTransitions.Any(doc); }

        /// <summary>True when a still picture changes from frame to frame.</summary>
        public bool Moves(ProjectDocument doc)
        {
            Refresh(doc);
            foreach (var (def, _) in _on) if (def.Moves) return true;
            return ClipTransitions.Any(doc);
        }

        /// <summary>The picture with every effect that is on, at a timeline time; <paramref name="source"/> itself when none is.</summary>
        /// <param name="scale">Preview only: the effects are worked out (and returned) at this part of the picture's size.</param>
        public RenderTexture Process(RenderTexture source, ProjectDocument doc, double time, float scale = 1f)
        {
            if (source == null || !Active(doc)) return source;
            bool cut = ClipTransitions.At(doc, time, out int kind, out float length, out double since, out double until);
            if (_on.Count == 0 && !cut) return source; // transitions only, none running now
            int w = Mathf.Max(2, Mathf.RoundToInt(source.width * scale)), h = Mathf.Max(2, Mathf.RoundToInt(source.height * scale));
            Ensure(ref _a, w, h);
            Ensure(ref _b, w, h);
            RenderTexture from = source, to = _a;
            if (w != source.width || h != source.height)
            {
                Graphics.Blit(source, _b); // every effect then reads a picture of its own size
                from = _b;
            }
            var at = new FxTime(time, ShotTimes.At(doc, time), 1f, h / (float)source.height);
            foreach (var (def, settings) in _on)
            {
                _renderers[def.Type].Apply(from, to, settings, at);
                from = to;
                to = to == _a ? _b : _a;
            }
            if (cut && DrawClipTransition(from, to, kind, length, since, until, at))
            {
                from = to;
            }
            return from;
        }

        /// <summary>The cut between two clips (their own transition), drawn by the cut shader on its own.</summary>
        private bool DrawClipTransition(RenderTexture src, RenderTexture dst, int kind, float length, double since, double until, in FxTime at)
        {
            var m = _fx.Get();
            if (m == null) return false;
            m.SetFloat("_cut", kind);
            m.SetFloat("_length", length);
            m.SetVector("_color", Color.white);
            m.SetFloat("_atCaptions", 0f);
            m.SetFloat("_fadeIn", 0f);
            m.SetFloat("_fadeOut", 0f);
            m.SetFloat("_T", at.Seconds);
            m.SetFloat("_SinceCut", (float)System.Math.Min(since, 1e6));
            m.SetFloat("_UntilCut", (float)System.Math.Min(until, 1e6));
            m.SetFloat("_UntilEnd", 1e6f);
            Graphics.Blit(src, dst, m, FxMaterial.PassCuts);
            return true;
        }

        /// <summary>One effect alone for its preview box, with larger details. False = it cannot be drawn.</summary>
        public bool DrawSample(OverlayDef def, RenderTexture src, RenderTexture dst, double time)
        {
            if (!_renderers.TryGetValue(def.Type, out var r) || !r.Ready) return false;
            // The boxes play a made-up video cut every 3 s, so cut effects show too.
            double cycle = time % 3.0;
            r.Apply(src, dst, OverlayRules.Sample(def), new FxTime(time, new ShotPlace(cycle, cycle, 3.0 - cycle, 1e6, (int)(time / 3.0) % 2), 2.6f));
            return true;
        }

        /// <summary>The boxes' picture when the project has none.</summary>
        public void DrawSamplePicture(RenderTexture dst)
        {
            var m = _fx.Get();
            if (m == null) return;
            m.SetFloat("_Aspect", dst.width / (float)dst.height);
            Graphics.Blit(Texture2D.blackTexture, dst, m, FxMaterial.PassSample);
        }

        /// <summary>A picture whole and centred on a colour (the audio backdrop as one frame).</summary>
        public void Fit(Texture picture, Color back, RenderTexture dst)
        {
            var m = _fx.Get();
            if (m == null) return;
            var rect = new Vector4(2f, 2f, 1f, 1f); // no picture: the colour only
            if (picture != null && picture.height > 0)
            {
                float fit = picture.width / (float)picture.height / (dst.width / (float)dst.height);
                float w = Mathf.Min(1f, fit), h = Mathf.Min(1f, 1f / fit);
                rect = new Vector4((1f - w) * 0.5f, (1f - h) * 0.5f, w, h);
            }
            m.SetVector("_Rect", rect);
            m.SetVector("_BackColor", back);
            Graphics.Blit(picture != null ? picture : Texture2D.blackTexture, dst, m, FxMaterial.PassFit);
        }

        private static void Ensure(ref RenderTexture rt, int w, int h)
        {
            if (rt != null && rt.width == w && rt.height == h) return;
            if (rt != null) Object.Destroy(rt);
            rt = new RenderTexture(w, h, 0, RenderTextureFormat.ARGB32)
                { name = "OverlayFrame", useMipMap = false, filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
            rt.Create();
        }

        public void Dispose()
        {
            if (_a != null) Object.Destroy(_a);
            if (_b != null) Object.Destroy(_b);
            _a = _b = null;
            foreach (var r in _renderers.Values) r.Dispose();
            _fx.Dispose();
            _nodeFx.Dispose();
            _version = -1;
        }
    }
}
