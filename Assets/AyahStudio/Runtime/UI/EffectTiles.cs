using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Media;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.UI
{
    /// <summary>
    /// Effects as small boxes, two rows that scroll sideways, each playing its effect with the real shaders: video effects
    /// on a frame of the user's own video, text effects on the Bismillah. Only boxes on screen are drawn, 15 times a second,
    /// and never while the video plays or a finger scrolls; an effect that stands still is drawn once.
    /// </summary>
    public sealed class EffectTiles : VisualElement
    {
        private const int Width = 240, Height = 140;
        private const float Step = 1f / 15f;
        private static readonly Color TextBack = new Color32(0x10, 0x10, 0x12, 255);

        private sealed class Tile
        {
            public OverlayDef Def;
            public Button El;
            public VisualElement Column;
            public Image Picture;
            public RenderTexture Texture;
            public TextLook Look;
            public bool Drawn;
        }

        private readonly Func<Texture> _picture;
        private readonly Func<PanelSettings> _panelSettings;
        private readonly Action<OverlayDef> _picked;
        private readonly ScrollView _scroll;
        private readonly List<Tile> _tiles = new List<Tile>();
        private readonly OverlayProcessor _gpu = new OverlayProcessor();
        private ScrollView _outer;
        private string _shown;
        private RenderTexture _source;
        private bool _sourceTaken;
        private CaptionLayer _text;
        private CaptionScript _script, _textScript;
        private int _textReady;
        private float _start, _last, _stillAt;
        private Vector2 _lastOffset;
        private int _draws;
        private float _drawsFrom, _slowest;

        /// <param name="picture">The video's frame now, without effects (null = none).</param>
        public EffectTiles(Func<Texture> picture, Func<PanelSettings> panelSettings, Action<OverlayDef> picked)
        {
            name = "FxTiles";
            _picture = picture; _panelSettings = panelSettings; _picked = picked;
            AddToClassList("tn-tiles");
            _scroll = UIKit.Scroll("FxTilesScroll", "tn-scroll", ScrollViewMode.Horizontal);
            Add(_scroll);
        }

        /// <summary>Which boxes show (built again only when they change) and which are marked as on.</summary>
        public void Show(string group, CaptionScript script, Func<OverlayDef, bool> on)
        {
            _script = script;
            string key = group ?? "";
            if (key != _shown)
            {
                _shown = key;
                Clear();
                int i = 0;
                VisualElement column = null;
                foreach (var def in OverlayCatalog.All)
                {
                    if (group != null && def.Group != group) continue;
                    if (i % 2 == 0) column = UIKit.Element("Column_" + i / 2, "tn-column", _scroll);
                    i++;
                    Add(def, column);
                }
                _scroll.scrollOffset = Vector2.zero;
            }
            foreach (var t in _tiles) t.El.EnableInClassList("tn-on", on(t.Def));
        }

        private void Add(OverlayDef def, VisualElement column)
        {
            var button = new Button(() => _picked(def)) { name = "Fx_" + def.Type, tooltip = def.Label };
            button.AddToClassList("tn-tile");
            column.Add(button);
            var picture = new Image { name = "Picture", pickingMode = PickingMode.Ignore, scaleMode = ScaleMode.ScaleAndCrop };
            picture.AddToClassList("fx-picture");
            button.Add(picture);
            UIKit.Text(def.Label, "tn-name", button).pickingMode = PickingMode.Ignore;
            _tiles.Add(new Tile
            {
                Def = def, El = button, Column = column, Picture = picture,
                Look = def.Section == EffectSection.Text ? TextLook.Sample(def) : null
            });
        }

        private new void Clear()
        {
            foreach (var t in _tiles) Free(t);
            _tiles.Clear();
            _scroll.Clear();
        }

        private static void Free(Tile t)
        {
            t.Picture.image = null;
            if (t.Texture != null) UnityEngine.Object.Destroy(t.Texture);
            t.Texture = null;
            t.Drawn = false;
        }

        /// <summary>The tab closed: nothing is kept on the GPU.</summary>
        public void Release()
        {
            foreach (var t in _tiles) Free(t);
            _gpu.Dispose();
            _text?.Dispose();
            _text = null;
            if (_source != null) UnityEngine.Object.Destroy(_source);
            _source = null;
            _sourceTaken = false;
            _draws = 0;
        }

        /// <summary>Once per frame while the tab shows.</summary>
        public void Tick(bool playing)
        {
            float now = Time.realtimeSinceStartup;
            _outer ??= GetFirstAncestorOfType<ScrollView>();
            var offset = new Vector2(_scroll.scrollOffset.x, _outer?.scrollOffset.y ?? 0f);
            if (playing) _sourceTaken = false; // another frame stands on the preview afterwards
            if (playing || (offset - _lastOffset).sqrMagnitude > 0.01f) _stillAt = now + 0.2f;
            _lastOffset = offset;
            var view = _scroll.contentViewport.worldBound;
            if (panel == null || !(view.width > 0f)) return;
            if (_outer != null && !_outer.contentViewport.worldBound.Overlaps(view)) return;

            bool due = now >= _stillAt && now - _last >= Step;
            bool missing = false; // a box scrolled into view is drawn even while things move
            foreach (var t in _tiles) missing |= !t.Drawn && Seen(t, view);
            if (!due && !missing) return;
            if (_start <= 0f) _start = now;
            // Video and text boxes share one row: each kind gets ready only when one of its boxes is on screen.
            bool wantText = false, wantVideo = false;
            foreach (var t in _tiles)
                if (Seen(t, view)) { if (t.Look != null) wantText = true; else wantVideo = true; }
            bool textReady = wantText && PrepareText(), videoReady = wantVideo && PrepareSource();
            if (due) { _last = now; Measure(now); }
            foreach (var t in _tiles)
            {
                if (!Seen(t, view) || (t.Drawn && !(due && t.Def.Moves))) continue;
                if (t.Look != null ? !textReady : !videoReady) continue;
                Draw(t, now - _start);
            }
        }

        private static bool Seen(Tile t, Rect view)
        {
            var box = t.Column.worldBound;
            return box.width > 0f && box.xMax > view.xMin && box.xMin < view.xMax;
        }

        private void Draw(Tile t, double time)
        {
            if (t.Texture == null)
            {
                t.Texture = Target("Fx " + t.Def.Type);
                t.Picture.image = t.Texture;
            }
            if (t.Look != null) _text.Compose(t.Look, null, new Vector4(0f, 0f, 1f, 1f), TextBack, t.Texture, time);
            else if (!_gpu.DrawSample(t.Def, _source, t.Texture, time)) Graphics.Blit(_source, t.Texture);
            t.Drawn = true;
            t.Picture.MarkDirtyRepaint();
        }

        private static RenderTexture Target(string name)
        {
            var rt = new RenderTexture(Width, Height, 0, RenderTextureFormat.ARGB32) { name = name, filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
            rt.Create();
            return rt;
        }

        // The video's frame, cropped to a box. None, or an almost black one (nothing to see an effect on): a drawn scene.
        private bool PrepareSource()
        {
            if (_sourceTaken && _source != null && _source.IsCreated()) return true;
            if (_source == null) _source = Target("Fx source");
            var picture = _picture();
            if (picture != null && picture.height > 0)
            {
                float fit = picture.width / (float)picture.height / (Width / (float)Height);
                var scale = fit > 1f ? new Vector2(1f / fit, 1f) : new Vector2(1f, fit);
                Graphics.Blit(picture, _source, scale, (Vector2.one - scale) * 0.5f);
            }
            if (picture == null || Brightness(_source) < 0.07f) _gpu.DrawSamplePicture(_source);
            _sourceTaken = true;
            foreach (var t in _tiles) t.Drawn = false;
            return true;
        }

        private static float Brightness(RenderTexture rt)
        {
            const int n = 8;
            var small = RenderTexture.GetTemporary(n, n, 0, RenderTextureFormat.ARGB32);
            Graphics.Blit(rt, small);
            var previous = RenderTexture.active;
            RenderTexture.active = small;
            var read = new Texture2D(n, n, TextureFormat.RGBA32, false);
            read.ReadPixels(new Rect(0, 0, n, n), 0, 0);
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(small);
            float sum = 0f;
            foreach (var c in read.GetPixels32()) sum += Mathf.Max(c.r, Mathf.Max(c.g, c.b));
            UnityEngine.Object.Destroy(read);
            return sum / (255f * n * n);
        }

        // The Bismillah in the project's script, through the same layer as the preview and the export.
        private bool PrepareText()
        {
            if (_text == null || _textScript != _script)
            {
                _text?.Dispose();
                _text = new CaptionLayer { GlowEdge = Height };
                _textScript = _script;
                _textReady = -1;
            }
            if (!_text.Supported || _panelSettings() == null) return false;
            if (_textReady < 0)
            {
                _text.Prepare(_panelSettings(), Width, Height, new Vector2(Width, Height));
                var doc = new ProjectDocument { captionScript = (int)_script };
                doc.captionPlacement = new CaptionPlacement { centerX = 0.5f, centerY = 0.5f, width = 0.98f, scale = 2.2f };
                var caption = new ManualCaption
                    { id = "sample", kind = ManualCaptionKind.Phrase, phraseKey = ManualCaption.PhraseBismillah, start = 0, end = 1 };
                _text.SetCaption(doc, caption, Width / (float)Height, TextLook.For(doc, caption));
                _textReady = Time.frameCount + 4; // laid out and painted by then
                return false;
            }
            if (Time.frameCount < _textReady) return false;
            _text.Settled();
            return true;
        }

        // Device check: do the moving boxes cost frames?
        private void Measure(float now)
        {
            if (_draws++ == 0) { _drawsFrom = now; _slowest = 0f; return; }
            _slowest = Mathf.Max(_slowest, Time.unscaledDeltaTime);
            if (now - _drawsFrom < 5f) return;
            Debug.Log($"[AyahDbg] effect boxes: {(_draws - 1) / (now - _drawsFrom):0} draws/s, slowest frame {_slowest * 1000f:0} ms");
            _draws = 0;
        }
    }
}
