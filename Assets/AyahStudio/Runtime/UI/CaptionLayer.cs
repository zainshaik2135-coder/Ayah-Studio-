using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Media;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.UI
{
    /// <summary>
    /// Captions drawn off screen and composited on the GPU: the ONE path for the glowing preview and for
    /// export, so both look the same. Each text layer is a <see cref="CaptionOverlay"/> in its own hidden
    /// panel (same layout code as the preview, laid out at the preview's canvas size, rendered at the
    /// output resolution). One panel holds the Arabic, one the translation, so every effect can reach either. Gold colours
    /// the letters before the glow; the glow goes through the glow sample's pipeline; the light sweep and the glitch work
    /// on the finished text and never build the glow again. Result: picture + plain text + glowing text + glow light.
    /// </summary>
    public sealed class CaptionLayer
    {
        private const int MaxLevels = 11;
        // The glow is always built for a frame with this short edge, whatever the output size: its reach, level count
        // and strength are then the same on the preview and in a 720p or 1080p export.
        private const float DefaultGlowEdge = 1080f;
        /// <summary>Smaller for the effect boxes, which have no use for a full-size glow.</summary>
        public float GlowEdge = DefaultGlowEdge;
        private const int PassLinear = 0, PassPrefilter = 1, PassDown = 2, PassUp = 3, PassComposite = 4, PassLayer = 5, PassKept = 6, PassSideways = 7,
            PassText = 8, PassTextKept = 9, PassPart = 10, PassJoin = 11;

        private sealed class TextPanel
        {
            public GameObject Host;
            public PanelSettings Panel;
            public RenderTexture Texture;
            public VisualElement Root;
            public CaptionOverlay Overlay;
            public CaptionOverlayFeeder Feeder;
        }

        private TextPanel _arabic, _translation;
        // A panel's texture shows the PREVIOUS caption until UI Toolkit repaints it (a frame or two after the
        // text changed): for those frames the text layers are skipped, never composited stale.
        private const int SettleFrames = 2;
        private string _captionKey;
        private int _settle;
        private bool _moving;
        private int _pose;
        private RenderTexture _composite;
        private Material _material;
        private readonly FxMaterial _shared = new FxMaterial(NodeEffects.Shader); // the video effects that lie on the captions too
        private Texture2D _pick;
        private bool _failed;
        private readonly RenderTexture[] _down = new RenderTexture[MaxLevels];
        private readonly RenderTexture[] _up = new RenderTexture[MaxLevels];

        public RenderTexture Composite => _composite;

        // Export: the finished text layers are kept while the caption stands still, instead of being built again for
        // every frame. 32-bit float, so the picture is the same; a phone without such textures keeps nothing.
        // Building the glow costs many times a whole video frame: once per change, never once per screen frame (a window
        // of 8 frames after EVERY word pose rebuilt it all the time: most of the export's time).
        private const int RepaintFrames = 5; // a new caption's panels may still repaint this many screen frames after it
        private bool _keep;
        private RenderTexture _keptLayer, _keptPlain;
        private bool _kept, _hasLayer, _hasPlain;
        private int _repaintUntil, _keptAt;
        /// <summary>How often the text layer was built (export report).</summary>
        public int Builds { get; private set; }

        public void KeepStillText() => _keep = SystemInfo.SupportsRenderTextureFormat(RenderTextureFormat.ARGBFloat);

        // The preview keeps its text too (16-bit float: seen, not encoded). It was built again for every screen frame:
        // most of the phone's GPU, so heavy projects could not play. While words move it follows at up to 30 a second,
        // at 10 on a phone that cannot keep up: the video comes first.
        private bool _preview;
        private float _builtAt = -1f;
        private object _runs;
        private string _words;
        private Vector4 _arabicBox, _translationBox;
        private Vector3 _size;

        public void KeepPreviewText() => _preview = _keep = SystemInfo.SupportsRenderTextureFormat(RenderTextureFormat.ARGBHalf);

        /// <summary>Preview on a phone that cannot keep up: part of the size at which the effects shared with the video are drawn.</summary>
        public float EffectScale { get; set; } = 1f;

        /// <summary>Preview: what the copies show besides style and caption (a word's pose, a box being dragged, the canvas).</summary>
        private void WatchCopies(CaptionOverlay source)
        {
            if (!_keep) return;
            int pose = source.PoseKey;
            if (pose != _pose) { _pose = pose; TextChanged(2); }
            Vector4 ar = Box(_arabic, CaptionOverlay.ArabicBox), tr = Box(_translation, CaptionOverlay.TranslationBox);
            var size = new Vector3(_composite.width, _composite.height, _arabic.Panel.scale);
            if (ar == _arabicBox && tr == _translationBox && size == _size && ReferenceEquals(source.Runs, _runs)
                && source.Translation == _words) return;
            _arabicBox = ar; _translationBox = tr; _size = size; _runs = source.Runs; _words = source.Translation;
            TextChanged(RepaintFrames);
        }

        private bool Due()
        {
            if (!_kept && _builtAt < 0f) return true;
            if (_kept && !Repainting) return false;
            if (!_preview) return true;
            float gap = EffectScale < 1f || Time.smoothDeltaTime > 0.045f ? 0.1f : 0.03f;
            if (Time.realtimeSinceStartup - _builtAt >= gap) return true;
            _kept = false; // later, not never
            return false;
        }

        /// <summary>The text layer must be built again; its panels are done painting <paramref name="frames"/> from now.</summary>
        private void TextChanged(int frames)
        {
            _kept = false;
            _repaintUntil = Mathf.Max(_repaintUntil, Time.frameCount + frames);
        }

        /// <summary>Export: the text is the same as in the last <see cref="Compose"/> (over the same picture: the same frame).</summary>
        public bool Still => _keep && _kept && _settle == 0 && !Repainting;

        // Within one screen frame no panel repaints; after a change the text is taken afresh for a few of them.
        private bool Repainting => Time.frameCount != _keptAt && _keptAt < _repaintUntil;

        public bool Supported => EnsureMaterial();

        // ---------------------------------------------------------------- panels
        /// <summary>Output <paramref name="w"/> x <paramref name="h"/> px; the text is laid out at the logical canvas size.</summary>
        public void Prepare(PanelSettings template, int w, int h, Vector2 logical)
        {
            Ensure(ref _arabic, template, w, h, logical, "CaptionArabicText");
            Ensure(ref _translation, template, w, h, logical, "CaptionTranslationText");
            if (_composite == null || _composite.width != w || _composite.height != h)
            {
                _captionKey = null; // new panels start unpainted
                if (_composite != null) Object.Destroy(_composite);
                _composite = new RenderTexture(w, h, 0, RenderTextureFormat.ARGB32) { name = "CaptionComposite" };
                _composite.Create();
            }
        }

        private static void Ensure(ref TextPanel tp, PanelSettings template, int w, int h, Vector2 logical, string name)
        {
            if (tp == null || tp.Texture.width != w || tp.Texture.height != h)
            {
                Release(tp);
                tp = new TextPanel();
                tp.Texture = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32) { name = name };
                tp.Texture.Create();
                tp.Panel = Object.Instantiate(template);
                tp.Panel.name = name;
                tp.Panel.scaleMode = PanelScaleMode.ConstantPixelSize;
                tp.Panel.targetTexture = tp.Texture;
                tp.Panel.clearColor = true;
                tp.Panel.colorClearValue = Color.clear;
                tp.Panel.sortingOrder = -1000;
                // Never takes a touch: a hidden panel on top used to swallow every tap in the app.
                tp.Panel.SetScreenToPanelSpaceFunction(_ => new Vector2(float.NaN, float.NaN));
                tp.Host = new GameObject(name);
                tp.Host.SetActive(false);
                var document = tp.Host.AddComponent<UIDocument>();
                document.panelSettings = tp.Panel;
                tp.Host.SetActive(true);
                document.rootVisualElement.pickingMode = PickingMode.Ignore;
                tp.Root = new VisualElement { name = name + "Root", pickingMode = PickingMode.Ignore };
                var style = Resources.Load<StyleSheet>("AyahStudio");
                if (style != null) tp.Root.styleSheets.Add(style);
                document.rootVisualElement.Add(tp.Root);
                tp.Overlay = new CaptionOverlay();
                tp.Root.Add(tp.Overlay);
                tp.Feeder = new CaptionOverlayFeeder(tp.Overlay);
            }
            tp.Panel.scale = logical.x > 0f ? w / logical.x : 1f;
            tp.Root.style.width = logical.x;
            tp.Root.style.height = logical.y;
        }

        // ---------------------------------------------------------------- content
        /// <summary>Preview: both layers copy the on-screen captions (incl. a live drag).</summary>
        public void Mirror(CaptionOverlay source, ManualCaption caption, float aspect, TextLook look)
        {
            Settle(caption == null ? "none" : caption.id + ":" + CaptionStyles.Version + ":" + PageFonts.Version + ":" + look.Signature);
            Show(_arabic, t => source.CopyTo(t.Overlay), source.Showing, aspect, false, true);
            Show(_translation, t => source.CopyTo(t.Overlay), source.Showing && source.Has(CaptionOverlay.TranslationBox), aspect, true, false);
            WatchCopies(source);
        }

        /// <summary>A new caption (or style) starts: its panels repaint before they are composited again.</summary>
        private void Settle(string key)
        {
            if (key == _captionKey) return;
            _captionKey = key;
            _builtAt = -1f; // another caption: the old one's picture is never shown for it
            TextChanged(RepaintFrames);
            _settle = SettleFrames;
        }

        /// <summary>Export: the caption at this moment (null = none). Returns a key that changes with what shows.</summary>
        public string SetCaption(ProjectDocument doc, ManualCaption caption, float aspect, TextLook look)
        {
            var script = QuranText.Choice(doc.captionScript);
            bool shows = caption != null && caption.kind != ManualCaptionKind.Silence;
            void Feed(TextPanel t)
            {
                t.Overlay.SetAspect(aspect);
                if (shows) t.Feeder.Update(doc, script, caption, null, null, editable: false);
                else t.Feeder.Hide();
            }
            Show(_arabic, Feed, shows, aspect, false, true);
            Show(_translation, Feed, shows, aspect, true, false);
            string key = shows ? caption.id + ":" + CaptionStyles.Version + ":" + look.Signature : "none";
            Settle(key);
            return key;
        }

        /// <summary>
        /// Export: the running transition's pose (null = at rest). True when the panels must repaint before the next
        /// <see cref="Compose"/> (wait one frame).
        /// </summary>
        public bool SetMotion(CaptionMotion motion)
        {
            if (motion == null && !_moving) return false;
            int pose = motion?.Signature() ?? 0;
            bool same = _moving && motion != null && pose == _pose; // a highlighted word standing still: nothing to repaint
            _moving = motion != null;
            _pose = pose;
            if (!same) TextChanged(1); // transforms and marks: painted by the next screen frame
            _arabic?.Overlay.SetMotion(motion);
            _translation?.Overlay.SetMotion(motion);
            return !same;
        }

        /// <summary>Export: it waited for the new caption itself, so no frame leaves its text out.</summary>
        public void Settled() => _settle = 0;

        private static void Show(TextPanel t, System.Action<TextPanel> feed, bool show, float aspect, bool hideArabic, bool hideTranslation)
        {
            if (t == null) return;
            if (!show) { t.Feeder.Hide(); t.Overlay.Hide(); return; }
            t.Overlay.SetAspect(aspect);
            feed(t);
            t.Overlay.HideText(hideArabic, hideTranslation);
        }

        // ---------------------------------------------------------------- GPU
        /// <summary>
        /// <paramref name="behind"/> fitted in <paramref name="rect"/> (canvas uv, top-left origin; null = only
        /// <paramref name="back"/>), then the plain text, the glowing text and its light, into <paramref name="dst"/>
        /// (default: <see cref="Composite"/>). <paramref name="time"/>: timeline seconds, for the effects that move.
        /// </summary>
        public void Compose(TextLook look, Texture behind, Vector4 rect, Color back, RenderTexture dst = null, double time = 0)
        {
            if (!EnsureMaterial()) return;
            dst ??= _composite;
            int w = dst.width, h = dst.height;
            SetEffects(look, time);
            _material.SetFloat("_Wide", w);
            if (_keep && _settle == 0) { ComposeKept(look, behind, rect, back, dst, time); return; }
            Split(look.Glow, out var glowing, out var plain);
            var glowLin = Letters(glowing, w, h);
            var plainLin = Letters(plain, w, h);
            bool lit = glowLin != null && look.Glow.Number(OverlayCatalog.GlowIntensity) > 0f;
            Texture light = lit ? RenderGlow(glowLin, look.Glow) : Texture2D.blackTexture;

            SetBase(behind, rect, back);
            _material.SetTexture("_TextTex", glowLin != null ? (Texture)glowLin : Texture2D.blackTexture);
            _material.SetTexture("_PlainTex", plainLin != null ? (Texture)plainLin : Texture2D.blackTexture);
            _material.SetVector("_Texel", new Vector4(1f / light.width, 1f / light.height));
            _material.SetFloat("_Intensity", lit ? look.Glow.Number(OverlayCatalog.GlowIntensity) : 0f);
            var wide = lit ? Sideways(light, w) : null;
            Finish(wide != null ? wide : light, look, dst, time, PassComposite, PassText);
            if (wide != null) RenderTexture.ReleaseTemporary(wide);
            if (_settle > 0) _settle--; // one composited frame = one repaint step (text skipped while it settles)

            if (glowLin != null) RenderTexture.ReleaseTemporary(glowLin);
            if (plainLin != null) RenderTexture.ReleaseTemporary(plainLin);
            ReleasePyramid();
        }

        private static float On(bool on) => on ? 1f : 0f;

        /// <summary>Which of the two texts glows (x = Arabic, y = translation) and which is laid over as it is.</summary>
        private void Split(ResolvedOverlay glow, out Vector2 glowing, out Vector2 plain)
        {
            bool ar = Shows(_arabic, CaptionOverlay.ArabicBox), tr = Shows(_translation, CaptionOverlay.TranslationBox);
            bool gAr = TextLook.OnArabic(glow), gTr = TextLook.OnTranslation(glow);
            glowing = new Vector2(On(ar && gAr), On(tr && gTr));
            plain = new Vector2(On(ar && !gAr), On(tr && !gTr));
        }

        /// <summary>The shader's settings for gold, light sweep and glitch.</summary>
        private void SetEffects(TextLook look, double time)
        {
            float Part(ResolvedOverlay o, string key) => o.Number(key) * 0.01f;
            Vector4 Who(ResolvedOverlay o) => new Vector4(On(TextLook.OnArabic(o)), On(TextLook.OnTranslation(o)));
            _material.SetVector("_ArBox", Box(_arabic, CaptionOverlay.ArabicBox));
            _material.SetVector("_TrBox", Box(_translation, CaptionOverlay.TranslationBox));
            var gold = look.Gold;
            _material.SetVector("_Gold", Who(gold) * Part(gold, OverlayCatalog.Strength));
            _material.SetVector("_GoldLight", (Vector4)gold.Colour(OverlayCatalog.Light).linear);
            _material.SetVector("_GoldDark", (Vector4)gold.Colour(OverlayCatalog.Dark).linear);

            if (look.Moves) _material.EnableKeyword("TEXT_FX"); else _material.DisableKeyword("TEXT_FX");
            _material.SetFloat("_T", (float)time);
            var sweep = look.Sweep;
            float every = Mathf.Max(0.5f, sweep.Number(OverlayCatalog.Every));
            const float Pass = 1.2f; // seconds the light needs to cross the text, right to left as it is read
            float at = (float)(time - System.Math.Floor(time / every) * every) / Mathf.Min(Pass, every);
            float wide = Mathf.Lerp(0.04f, 0.4f, Part(sweep, OverlayCatalog.Width));
            _material.SetVector("_Sweep", at <= 1f ? Who(sweep) * Part(sweep, OverlayCatalog.Strength) : Vector4.zero);
            _material.SetVector("_SweepAt", new Vector4(Mathf.Lerp(1f + 2.5f * wide, -2.5f * wide, at), wide));
            _material.SetVector("_SweepColor", (Vector4)sweep.Colour(OverlayCatalog.GlowColor).linear);
            var glitch = look.Glitch;
            _material.SetVector("_Tear", Who(glitch) * Part(glitch, OverlayCatalog.Strength));
            _material.SetFloat("_Often", Part(glitch, OverlayCatalog.Often));
            _material.SetFloat("_Split", Part(glitch, OverlayCatalog.Split));
        }

        /// <summary>Where a text's box lies on the canvas (uv, bottom-left origin): what a sweep crosses and gold shades.</summary>
        private static Vector4 Box(TextPanel t, int box)
        {
            var r = t != null ? t.Overlay.BoxUv(box) : default;
            return r.width > 0f && r.height > 0f ? new Vector4(r.x, 1f - r.yMax, r.width, r.height) : new Vector4(0f, 0f, 1f, 1f);
        }

        private void SetBase(Texture behind, Vector4 rect, Color back)
        {
            if (behind == null) rect = new Vector4(2f, 2f, 1f, 1f); // nothing behind: the back colour only
            // The shader takes the rect with a bottom-left origin (uv v up).
            _material.SetVector("_BaseRect", new Vector4(rect.x, 1f - rect.y - rect.w, rect.z, rect.w));
            _material.SetTexture("_BaseTex", behind != null ? behind : Texture2D.blackTexture);
            _material.SetVector("_BackColor", back);
        }

        /// <summary>
        /// The finished text over the picture. Effects that lie on the captions too run on the text's own layer first, with
        /// the same shader and the same time as on the video, so both move as one.
        /// </summary>
        private void Finish(Texture light, TextLook look, RenderTexture dst, double time, int composite, int textOnly)
        {
            // An effect meant for a text that does not show costs nothing.
            bool hasAr = Shows(_arabic, CaptionOverlay.ArabicBox), hasTr = Shows(_translation, CaptionOverlay.TranslationBox);
            bool any = false;
            foreach (var o in look.Shared) any |= (hasAr && TextLook.OnArabic(o)) || (hasTr && TextLook.OnTranslation(o));
            if (!any || _shared.Get() == null) { Graphics.Blit(light, dst, _material, composite); return; }
            int w = Mathf.Max(2, Mathf.RoundToInt(dst.width * EffectScale)), h = Mathf.Max(2, Mathf.RoundToInt(dst.height * EffectScale));
            var text = Temp(w, h);
            Graphics.Blit(light, text, _material, textOnly);
            var at = new FxTime(time, 1f, EffectScale);
            _material.SetFloat("_Aspect", w / (float)h);
            foreach (var o in look.Shared)
            {
                bool ar = hasAr && TextLook.OnArabic(o), tr = hasTr && TextLook.OnTranslation(o);
                if (!ar && !tr) continue;
                var moved = Temp(w, h);
                int pass = OverlayCatalog.Find(o.Type).Pass;
                if (ar == hasAr && tr == hasTr) Graphics.Blit(text, moved, _shared.Set(o, moved, at, true), pass);
                else
                {
                    // Only one of the two texts: it is cut out, moved and laid over the other.
                    RenderTexture one = Temp(w, h), other = Temp(w, h), alone = Temp(w, h);
                    _material.SetFloat("_Part", ar ? 1f : 0f);
                    Graphics.Blit(text, one, _material, PassPart);
                    _material.SetFloat("_Part", ar ? 0f : 1f);
                    Graphics.Blit(text, other, _material, PassPart);
                    Graphics.Blit(one, alone, _shared.Set(o, alone, at, true), pass);
                    _material.SetTexture("_PlainTex", other);
                    Graphics.Blit(alone, moved, _material, PassJoin);
                    RenderTexture.ReleaseTemporary(one);
                    RenderTexture.ReleaseTemporary(other);
                    RenderTexture.ReleaseTemporary(alone);
                }
                RenderTexture.ReleaseTemporary(text);
                text = moved;
            }
            _material.DisableKeyword("TEXT_FX"); // already in the text
            _material.SetTexture("_PlainTex", Texture2D.blackTexture);
            _material.SetTexture("_LayerTex", text);
            Graphics.Blit(Texture2D.blackTexture, dst, _material, PassKept);
            RenderTexture.ReleaseTemporary(text);
        }

        private void ComposeKept(TextLook look, Texture behind, Vector4 rect, Color back, RenderTexture dst, double time)
        {
            var glow = look.Glow;
            if (Due())
            {
                int w = dst.width, h = dst.height;
                Split(glow, out var glowing, out var plain);
                var glowLin = Letters(glowing, w, h);
                _hasLayer = glowLin != null;
                _hasPlain = plain != Vector2.zero;
                if (_hasPlain)
                {
                    Keep(ref _keptPlain, w, h, LinearFormat, FilterMode.Bilinear);
                    DrawLetters(plain, _keptPlain);
                }
                if (_hasLayer)
                {
                    float intensity = Mathf.Max(0f, glow.Number(OverlayCatalog.GlowIntensity));
                    Texture light = intensity > 0f ? RenderGlow(glowLin, glow) : Texture2D.blackTexture;
                    Keep(ref _keptLayer, w, h, _preview ? RenderTextureFormat.ARGBHalf : RenderTextureFormat.ARGBFloat, FilterMode.Point);
                    _material.SetTexture("_TextTex", glowLin);
                    _material.SetVector("_Texel", new Vector4(1f / light.width, 1f / light.height));
                    _material.SetFloat("_Intensity", intensity);
                    var wide = intensity > 0f ? Sideways(light, w) : null;
                    Graphics.Blit(wide != null ? wide : light, _keptLayer, _material, PassLayer);
                    if (wide != null) RenderTexture.ReleaseTemporary(wide);
                    RenderTexture.ReleaseTemporary(glowLin);
                    ReleasePyramid();
                }
                _kept = true;
                _builtAt = Time.realtimeSinceStartup;
                Builds++;
                _keptAt = Time.frameCount;
            }
            SetBase(behind, rect, back);
            _material.SetTexture("_PlainTex", _hasPlain ? (Texture)_keptPlain : Texture2D.blackTexture);
            _material.SetTexture("_LayerTex", _hasLayer ? (Texture)_keptLayer : Texture2D.blackTexture);
            Finish(Texture2D.blackTexture, look, dst, time, PassKept, PassTextKept);
        }

        private static void Keep(ref RenderTexture rt, int w, int h, RenderTextureFormat format, FilterMode filter)
        {
            if (rt != null && rt.width == w && rt.height == h && rt.format == format) return;
            if (rt != null) Object.Destroy(rt);
            rt = new RenderTexture(w, h, 0, format, RenderTextureReadWrite.Linear)
                { filterMode = filter, wrapMode = TextureWrapMode.Clamp, name = "CaptionKept" };
            rt.Create();
        }

        private void ReleasePyramid()
        {
            for (int i = 0; i < MaxLevels; i++)
            {
                if (_down[i] != null) { RenderTexture.ReleaseTemporary(_down[i]); _down[i] = null; }
                if (_up[i] != null) { RenderTexture.ReleaseTemporary(_up[i]); _up[i] = null; }
            }
        }

        private bool Shows(TextPanel t, int box) =>
            _settle == 0 && t != null && t.Overlay.style.display != DisplayStyle.None && t.Overlay.Showing && t.Overlay.Has(box);

        /// <summary>The chosen texts (x = Arabic, y = translation) in linear light, gold on; null = neither.</summary>
        private RenderTexture Letters(Vector2 which, int w, int h)
        {
            if (which == Vector2.zero) return null;
            var lin = Temp(w, h);
            DrawLetters(which, lin);
            return lin;
        }

        private void DrawLetters(Vector2 which, RenderTexture dst)
        {
            _material.SetVector("_Which", which);
            _material.SetTexture("_TrTex", which.y > 0f ? (Texture)_translation.Texture : Texture2D.blackTexture);
            Graphics.Blit(which.x > 0f ? (Texture)_arabic.Texture : Texture2D.blackTexture, dst, _material, PassLinear);
        }

        /// <summary>Same pyramid as the glow sample: Scattering picks the level count, every level is added.</summary>
        private RenderTexture RenderGlow(RenderTexture src, ResolvedOverlay glow)
        {
            float size = GlowEdge / Mathf.Max(1, Mathf.Min(src.width, src.height));
            int w = Mathf.Max(1, Mathf.RoundToInt(src.width * size * 0.5f)), h = Mathf.Max(1, Mathf.RoundToInt(src.height * size * 0.5f)), used = 0;
            float scale = Mathf.Log(Mathf.Max(2, Mathf.Max(w, h)), 2f);
            float v = Mathf.Clamp(glow.Number(OverlayCatalog.TextGlowScattering), 1f, 10f) + scale - 10f;
            int iterations = Mathf.Max(1, Mathf.FloorToInt(v));
            int levels = Mathf.Min(iterations + 1, MaxLevels);
            float low = glow.Number(OverlayCatalog.TextGlowLow);
            _material.SetFloat("_Spread", v > 1f ? 0.5f + v - iterations : 0.5f);
            _material.SetFloat("_Low", low);
            _material.SetFloat("_High", Mathf.Max(glow.Number(OverlayCatalog.TextGlowHigh), low + 0.01f));
            _material.SetVector("_Tint", (Vector4)glow.Colour(OverlayCatalog.GlowColor).linear);

            var last = src;
            for (int i = 0; i < levels; i++, used++)
            {
                _down[i] = Temp(w, h);
                _material.SetVector("_Texel", new Vector4(1f / last.width, 1f / last.height));
                Graphics.Blit(last, _down[i], _material, i == 0 ? PassPrefilter : PassDown);
                last = _down[i];
                w = Mathf.Max(1, w / 2);
                h = Mathf.Max(1, h / 2);
            }
            var current = _down[used - 1];
            for (int i = used - 2; i >= 0; i--)
            {
                _up[i] = Temp(_down[i].width, _down[i].height);
                _material.SetTexture("_BaseTex", _down[i]);
                _material.SetVector("_Texel", new Vector4(1f / current.width, 1f / current.height));
                var wide = Sideways(current, _up[i].width);
                Graphics.Blit(wide, _up[i], _material, PassUp);
                RenderTexture.ReleaseTemporary(wide);
                current = _up[i];
            }
            return current;
        }

        /// <summary>The first half of the glow's blur (_Texel and _Spread are set): as wide as its target, as high as its source.</summary>
        private RenderTexture Sideways(Texture light, int width)
        {
            var rt = Temp(width, light.height);
            Graphics.Blit(light, rt, _material, PassSideways);
            return rt;
        }

        private static RenderTextureFormat LinearFormat => SystemInfo.SupportsRenderTextureFormat(RenderTextureFormat.ARGBHalf)
            ? RenderTextureFormat.ARGBHalf : RenderTextureFormat.ARGB32;

        private static RenderTexture Temp(int w, int h)
        {
            var rt = RenderTexture.GetTemporary(w, h, 0, LinearFormat, RenderTextureReadWrite.Linear);
            rt.filterMode = FilterMode.Bilinear;
            rt.wrapMode = TextureWrapMode.Clamp;
            return rt;
        }

        private bool EnsureMaterial()
        {
            if (_material != null) return true;
            if (_failed) return false;
            var shader = Resources.Load<Shader>("AyahTextGlow");
            if (shader == null || !shader.isSupported)
            {
                _failed = true;
                Debug.LogWarning("[AyahDbg] caption layer shader unavailable");
                return false;
            }
            _material = new Material(shader);
            return true;
        }

        /// <summary>The composite's colour at a point of the video (0..1, top-left origin).</summary>
        public bool TryPick(Vector2 uv, out Color32 colour)
        {
            colour = Color.white;
            if (_composite == null) return false;
            if (_pick == null) _pick = new Texture2D(1, 1, TextureFormat.RGBA32, false);
            var previous = RenderTexture.active;
            RenderTexture.active = _composite;
            int x = Mathf.Clamp((int)(uv.x * _composite.width), 0, _composite.width - 1);
            int y = Mathf.Clamp((int)((1f - uv.y) * _composite.height), 0, _composite.height - 1);
            _pick.ReadPixels(new Rect(x, y, 1, 1), 0, 0);
            _pick.Apply();
            RenderTexture.active = previous;
            var c = _pick.GetPixel(0, 0);
            if (c.maxColorComponent >= 0.05f) colour = c; // black = nothing there: white
            return true;
        }

        private static void Release(TextPanel t)
        {
            if (t == null) return;
            if (t.Host != null) Object.Destroy(t.Host);
            if (t.Panel != null) Object.Destroy(t.Panel);
            if (t.Texture != null) Object.Destroy(t.Texture);
        }

        public void Dispose()
        {
            Release(_arabic);
            Release(_translation);
            _arabic = _translation = null;
            _captionKey = null; // new panels start unpainted
            foreach (var rt in new[] { _composite, _keptLayer, _keptPlain }) if (rt != null) Object.Destroy(rt);
            _keptLayer = _keptPlain = null;
            _kept = false;
            _builtAt = -1f;
            if (_material != null) Object.Destroy(_material);
            _shared.Dispose();
            if (_pick != null) Object.Destroy(_pick);
            _composite = null; _material = null; _pick = null;
        }
    }
}
