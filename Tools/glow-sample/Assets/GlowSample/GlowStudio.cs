using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.UIElements;
using Button = UnityEngine.UIElements.Button;

/// <summary>
/// Glow test bench: Node Video-style glow per layer (tint first, mip levels ADDED: white-hot at the letters, then
/// the tint's hues = colour band, then a soft tail; Scattering = how many levels). Every text is its own LAYER: it is drawn into its own texture, the Glow effect runs on that texture alone, then the layer is laid over the
/// black Root and its glow ADDED as light. So the glow moves with the text, and two glowing texts brought
/// together add their light (halos merge, colours mix). Everything re-renders every frame on the GPU.
/// Runs on the phone and in the Unity Editor (open Tools/glow-sample, press Play; mouse = finger).
/// </summary>
public sealed class GlowStudio : MonoBehaviour
{
    // ------------------------------------------------------------------ model
    private sealed class GlowSettings
    {
        public bool Enabled = true;
        // Defaults = the user's Node project (2026-12-07): Scattering 999 typed (Node caps it at 10),
        // Threshold 0.1-1.0, Intensity 0.6, white. Node's own defaults: 7, 0.3-1.0, 1.0.
        public float Scattering = 10f, Low = 0.10f, High = 1.00f, Intensity = 0.6f;
        public Color Colour = Color.white;
        public bool PreserveAlpha;
        public GlowSettings Clone() => (GlowSettings)MemberwiseClone();
    }

    private sealed class Layer
    {
        public string Name;
        public int UnityLayer;
        public GameObject Canvas;
        public Text Text;
        public Vector2 Pos01;                 // centre, 0..1 of the frame, top-left origin
        public GlowSettings Glow = new GlowSettings();
        public RenderTexture Rt;
        public Rect Bounds;                  // frame pixels, top-left origin
    }

    // Quran words, QPC V2 page-1 glyphs (one glyph = one word): ٱلۡحَمۡدُ, لِلَّهِ, رَبِّ
    private static readonly string[] Words = { "ﱆ", "ﱇ", "ﱈ" };
    private const float CanvasHeight = 1080f;
    private const int FrameW = 1280, FrameH = 720;

    private readonly List<Layer> _layers = new List<Layer>();
    private Layer _sel;
    private Camera _cam;
    private Material _glowMat;
    private Font _quranFont;
    private RenderTexture _frame, _display;
    private RenderTextureFormat _hdr;
    private int _w, _h;
    private float _ms, _fps;

    // ------------------------------------------------------------------ boot
    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    private static void Boot()
    {
        if (FindFirstObjectByType<GlowStudio>() == null) new GameObject("GlowStudio").AddComponent<GlowStudio>();
    }

    private void Start()
    {
        Application.targetFrameRate = 60;
        _hdr = SystemInfo.SupportsRenderTextureFormat(RenderTextureFormat.ARGBHalf) ? RenderTextureFormat.ARGBHalf : RenderTextureFormat.ARGB32;
        _glowMat = new Material(Shader.Find("GlowSample/NodeGlow"));
        _quranFont = Resources.Load<Font>("p1");

        var camGo = new GameObject("LayerCamera");
        _cam = camGo.AddComponent<Camera>();
        _cam.clearFlags = CameraClearFlags.SolidColor;
        _cam.backgroundColor = new Color(0, 0, 0, 0);
        _cam.orthographic = true;
        _cam.enabled = false; // rendered by hand, once per layer per frame

        BuildUi();
        AddLayer();
    }

    // ------------------------------------------------------------------ layers
    private void AddLayer()
    {
        if (_layers.Count >= 3) return;
        int i = _layers.Count;
        var l = new Layer { Name = "Text " + (i + 1), UnityLayer = 8 + i };
        l.Pos01 = new Vector2(0.5f + (i == 0 ? 0f : i == 1 ? 0.22f : -0.22f), 0.45f + (i == 0 ? 0f : 0.12f));
        if (_sel != null) l.Glow = _sel.Glow.Clone();
        if (i == 1) l.Glow.Colour = new Color(0.35f, 0.75f, 1f);
        if (i == 2) l.Glow.Colour = new Color(1f, 0.35f, 0.6f);

        l.Canvas = new GameObject("LayerCanvas" + i, typeof(Canvas), typeof(CanvasScaler)) { layer = l.UnityLayer };
        var canvas = l.Canvas.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceCamera;
        canvas.worldCamera = _cam;
        canvas.planeDistance = 1f;
        var scaler = l.Canvas.GetComponent<CanvasScaler>();
        scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
        scaler.referenceResolution = new Vector2(CanvasHeight, CanvasHeight);
        scaler.matchWidthOrHeight = 1f;
        var tGo = new GameObject("Text", typeof(Text)) { layer = l.UnityLayer };
        tGo.transform.SetParent(l.Canvas.transform, false);
        l.Text = tGo.GetComponent<Text>();
        // Layer 1 = the user's Node test: "Text", cap height ~8% of the 720 frame (text size sets how much light
        // reaches the wide levels). Layers 2-3 = Quran words.
        bool quran = i > 0 && _quranFont != null;
        l.Text.font = quran ? _quranFont : Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        l.Text.text = quran ? Words[i] : "Text";
        l.Text.fontSize = quran ? 110 : 125;
        l.Text.color = Color.white;
        l.Text.alignment = TextAnchor.MiddleCenter;
        l.Text.horizontalOverflow = HorizontalWrapMode.Overflow;
        l.Text.verticalOverflow = VerticalWrapMode.Overflow;
        ((RectTransform)tGo.transform).sizeDelta = new Vector2(600, 300);
        _layers.Add(l);
        Select(l);
        RebuildChips();
    }

    private void Select(Layer l)
    {
        _sel = l;
        RefreshPanel();
        RebuildChips();
    }

    // ------------------------------------------------------------------ frame
    private void LateUpdate()
    {
        if (_cam == null || _view == null) return;
        if (!EnsureTargets()) return;
        float t0 = Time.realtimeSinceStartup;

        RenderTexture.active = _frame;
        GL.Clear(true, true, Color.black); // Root: black
        float px = _h / CanvasHeight;      // frame pixels per canvas unit
        foreach (var l in _layers)
        {
            // 1. the layer alone: the text, transparent around it
            var rt = (RectTransform)l.Text.transform;
            rt.anchoredPosition = new Vector2((l.Pos01.x - 0.5f) * _w, (0.5f - l.Pos01.y) * _h) / px;
            float tw = l.Text.preferredWidth * px, th = l.Text.preferredHeight * px * 0.75f;
            var c = new Vector2(l.Pos01.x * _w, l.Pos01.y * _h);
            l.Bounds = new Rect(c.x - tw * 0.5f, c.y - th * 0.5f, tw, th);
            _cam.targetTexture = l.Rt;
            _cam.cullingMask = 1 << l.UnityLayer;
            _cam.Render();
            var g = l.Glow;
            // 2. glow on the layer, 3. layer over the frame, glow added as light (glows of several layers sum)
            Graphics.Blit(l.Rt, _frame, _glowMat, 3);
            if (g.Enabled && g.Intensity > 0f)
            {
                var glow = RenderGlow(l.Rt, g);
                _glowMat.SetTexture("_BaseTex", l.Rt);
                _glowMat.SetVector("_Texel", new Vector4(1f / glow.width, 1f / glow.height));
                _glowMat.SetFloat("_Intensity", g.Intensity);
                _glowMat.SetFloat("_Preserve", g.PreserveAlpha ? 1f : 0f);
                Graphics.Blit(glow, _frame, _glowMat, 4);
                ReleasePyramid();
            }
        }
        Graphics.Blit(_frame, _display, _glowMat, 5); // dither down to 8-bit: no banding in dark halos
        RenderTexture.active = null;
        _view.MarkDirtyRepaint();
        PlaceSelection();

        _ms = Mathf.Lerp(_ms, (Time.realtimeSinceStartup - t0) * 1000f, 0.1f);
        _fps = Mathf.Lerp(_fps, 1f / Mathf.Max(1e-4f, Time.unscaledDeltaTime), 0.05f);
        if (Time.frameCount % 15 == 0) _stats.text = string.Format("{0:0} fps  {1:0.0} ms", _fps, _ms);
    }

    // ---- glow pyramid (half size, high precision) ----
    private const int MaxLevels = 11;
    private readonly RenderTexture[] _down = new RenderTexture[MaxLevels];
    private readonly RenderTexture[] _up = new RenderTexture[MaxLevels];

    /// <summary>
    /// Node-style glow: tinted bright parts -> mip chain -> back up, ADDING every level (no averaging), so the
    /// light stacks next to the letters (white-hot, then the tint's hues = the colour band) and thins out far away.
    /// Scattering -> levels as Node does it (read from its binary, see NODE-GLOW-NOTES.md):
    /// v = clamp(S,1,10) + log2(max(w,h)/2) - 10; iterations = max(1, floor v); spread = 0.5 + (v - iterations);
    /// iterations + 1 levels, the first at half size, each next halved down to 1 px (like Node: at 1280x720 and
    /// Scattering 10 the last levels are a few pixels, so the haze spans the whole frame).
    /// </summary>
    private RenderTexture RenderGlow(RenderTexture src, GlowSettings g)
    {
        float scale = Mathf.Log(Mathf.Max(2, Mathf.Max(src.width, src.height) / 2), 2f);
        float v = Mathf.Clamp(g.Scattering, 1f, 10f) + scale - 10f;
        int iterations = Mathf.Max(1, Mathf.FloorToInt(v));
        int levels = Mathf.Min(iterations + 1, MaxLevels);
        _glowMat.SetFloat("_Spread", v > 1f ? 0.5f + v - iterations : 0.5f);
        _glowMat.SetFloat("_Low", g.Low);
        _glowMat.SetFloat("_High", Mathf.Max(g.High, g.Low + 0.01f));
        _glowMat.SetColor("_Tint", g.Colour);

        int w = Mathf.Max(1, src.width / 2), h = Mathf.Max(1, src.height / 2), used = 0;
        RenderTexture last = src;
        for (int i = 0; i < levels; i++, used++)
        {
            _down[i] = RenderTexture.GetTemporary(w, h, 0, _hdr);
            _down[i].filterMode = FilterMode.Bilinear;
            _down[i].wrapMode = TextureWrapMode.Clamp;
            _glowMat.SetVector("_Texel", new Vector4(1f / last.width, 1f / last.height));
            Graphics.Blit(last, _down[i], _glowMat, i == 0 ? 0 : 1);
            last = _down[i];
            w = Mathf.Max(1, w / 2); h = Mathf.Max(1, h / 2);
        }
        RenderTexture cur = _down[used - 1];
        for (int i = used - 2; i >= 0; i--)
        {
            _up[i] = RenderTexture.GetTemporary(_down[i].width, _down[i].height, 0, _hdr);
            _up[i].filterMode = FilterMode.Bilinear;
            _up[i].wrapMode = TextureWrapMode.Clamp;
            _glowMat.SetTexture("_BaseTex", _down[i]);
            _glowMat.SetVector("_Texel", new Vector4(1f / cur.width, 1f / cur.height));
            Graphics.Blit(cur, _up[i], _glowMat, 2);
            cur = _up[i];
        }
        return cur;
    }

    private void ReleasePyramid()
    {
        for (int i = 0; i < MaxLevels; i++)
        {
            if (_down[i] != null) { RenderTexture.ReleaseTemporary(_down[i]); _down[i] = null; }
            if (_up[i] != null) { RenderTexture.ReleaseTemporary(_up[i]); _up[i] = null; }
        }
    }

    /// <summary>Fixed 1280x720 frame, the user's Node project resolution (the glow's reach depends on it).</summary>
    private bool EnsureTargets()
    {
        var b = _view.worldBound;
        if (float.IsNaN(b.width) || b.width < 4f || b.height < 4f) return false;
        int w = FrameW, h = FrameH;
        if (_frame != null && w == _w && h == _h && _layers.TrueForAll(l => l.Rt != null)) return true;
        _w = w; _h = h;
        if (_frame != null) { _frame.Release(); _display.Release(); }
        _frame = new RenderTexture(w, h, 0, _hdr) { name = "Frame" };
        _display = new RenderTexture(w, h, 0, RenderTextureFormat.ARGB32) { name = "Display" };
        _frame.Create(); _display.Create();
        foreach (var l in _layers)
        {
            if (l.Rt != null) l.Rt.Release();
            l.Rt = new RenderTexture(w, h, 16, RenderTextureFormat.ARGB32) { name = l.Name, filterMode = FilterMode.Bilinear };
            l.Rt.Create();
        }
        _view.style.backgroundImage = new StyleBackground(Background.FromRenderTexture(_display));
        return true;
    }

    // ================================================================== UI (UI Toolkit, built in code)
    private float _uiScale = 1f;
    private VisualElement _root, _view, _selBox, _chips, _rows;
    private Label _stats, _hint;
    private bool _eyedropper;
    private int _dragPointer = -1;
    private Vector2 _dragLast;
    private static readonly Color Blue = new Color(0.16f, 0.50f, 0.86f);
    private static readonly Color Panel = new Color(0.12f, 0.13f, 0.14f);
    private static readonly Color Accent = new Color(0.35f, 0.65f, 1f);
    private static readonly Color[] Swatches =
    {
        Color.white, new Color(1f, 0.85f, 0.45f), new Color(1f, 0.55f, 0.2f), new Color(1f, 0.3f, 0.3f),
        new Color(1f, 0.35f, 0.6f), new Color(0.7f, 0.45f, 1f), new Color(0.35f, 0.75f, 1f), new Color(0.4f, 1f, 0.6f)
    };

    private void BuildUi()
    {
        _uiScale = Mathf.Max(1f, Screen.dpi > 0f ? Screen.dpi / 160f : 1f);
        var settings = ScriptableObject.CreateInstance<PanelSettings>();
        settings.scaleMode = PanelScaleMode.ConstantPixelSize;
        settings.scale = _uiScale;
        settings.clearColor = true;
        settings.colorClearValue = Color.black;
        var doc = new GameObject("UI").AddComponent<UIDocument>();
        doc.panelSettings = settings;
        _root = doc.rootVisualElement;
        _root.style.flexGrow = 1;
        _root.style.backgroundColor = Color.black;
        _root.style.unityFontDefinition = FontDefinition.FromFont(Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf"));
        _root.style.color = new Color(0.93f, 0.94f, 0.95f);
        _root.style.fontSize = 15;

        // Preview: a 16:9 frame (1280x720, like the user's Node project) centred in the area above the panel.
        var stage = new VisualElement { name = "Stage" };
        stage.style.flexGrow = 1;
        stage.style.backgroundColor = new Color(0.09f, 0.09f, 0.1f);
        stage.style.justifyContent = Justify.Center;
        stage.style.alignItems = Align.Center;
        _root.Add(stage);
        _view = new VisualElement { name = "Preview" };
        _view.style.backgroundColor = Color.black;
        stage.RegisterCallback<GeometryChangedEvent>(e =>
        {
            float sw = e.newRect.width - 16f, sh = e.newRect.height - 16f;
            if (sw <= 0f || sh <= 0f) return;
            float fw = Mathf.Min(sw, sh * FrameW / FrameH);
            _view.style.width = fw;
            _view.style.height = fw * FrameH / FrameW;
        });
        _view.RegisterCallback<PointerDownEvent>(OnViewDown);
        _view.RegisterCallback<PointerMoveEvent>(OnViewMove);
        _view.RegisterCallback<PointerUpEvent>(e => EndDrag(e.pointerId));
        _view.RegisterCallback<PointerCancelEvent>(e => EndDrag(e.pointerId));
        stage.Add(_view);
        _selBox = new VisualElement { pickingMode = PickingMode.Ignore };
        _selBox.style.position = Position.Absolute;
        Border(_selBox, new Color(1f, 1f, 1f, 0.35f), 1f);
        _view.Add(_selBox);
        _stats = Txt("", 12, new Color(1, 1, 1, 0.5f));
        _stats.style.position = Position.Absolute; _stats.style.right = 8; _stats.style.top = 6;
        _stats.pickingMode = PickingMode.Ignore;
        _view.Add(_stats);
        _hint = Txt("Tap the preview to pick the glow colour", 13, Accent);
        _hint.style.position = Position.Absolute; _hint.style.left = 8; _hint.style.bottom = 6;
        _hint.pickingMode = PickingMode.Ignore;
        _hint.style.display = DisplayStyle.None;
        _view.Add(_hint);

        // Toolbar (Node's blue strip): add text + layer chips.
        var bar = Row(Blue, 46);
        bar.Add(Btn("+ Text", AddLayer, new Color(0.9f, 0.25f, 0.25f)));
        _chips = new VisualElement();
        _chips.style.flexDirection = FlexDirection.Row;
        _chips.style.flexGrow = 1;
        bar.Add(_chips);
        _root.Add(bar);

        // Effect panel.
        var panel = new VisualElement();
        panel.style.backgroundColor = Panel;
        Border(panel, Blue, 2f);
        _root.Add(panel);
        _rows = new VisualElement();
        panel.Add(_rows);
    }

    private void RebuildChips()
    {
        if (_chips == null) return;
        _chips.Clear();
        foreach (var l in _layers)
        {
            var layer = l;
            var chip = Btn(l.Name, () => Select(layer), l == _sel ? new Color(0.1f, 0.1f, 0.12f) : new Color(0.25f, 0.27f, 0.3f));
            if (l == _sel) Border(chip, Color.white, 2f);
            _chips.Add(chip);
        }
    }

    private void RefreshPanel()
    {
        if (_rows == null || _sel == null) return;
        _rows.Clear();
        var g = _sel.Glow;

        // Header: eye (effect on/off), title, reset.
        var head = Row(new Color(0.27f, 0.29f, 0.31f), 48);
        var eye = Btn(g.Enabled ? "On" : "Off", null, g.Enabled ? Accent : new Color(0.4f, 0.4f, 0.42f));
        eye.clicked += () => { g.Enabled = !g.Enabled; RefreshPanel(); };
        head.Add(eye);
        var title = Txt("Glow", 20, Color.white);
        title.style.flexGrow = 1;
        title.style.unityTextAlign = TextAnchor.MiddleCenter;
        head.Add(title);
        head.Add(Btn("Reset", () => { _sel.Glow = new GlowSettings(); RefreshPanel(); }, new Color(0.35f, 0.37f, 0.4f)));
        _rows.Add(head);

        _rows.Add(SliderRow("Scattering", 1f, 10f, g.Scattering, "0.00", v => g.Scattering = v));
        _rows.Add(RangeRow("Threshold", g.Low, g.High, (lo, hi) => { g.Low = lo; g.High = hi; }));
        _rows.Add(SliderRow("Intensity", 0f, 10f,g.Intensity, "0.0", v => g.Intensity = v));

        // Glow Color: swatch strip + eyedropper.
        var colour = RowLabel("Glow Color");
        var strip = new VisualElement();
        strip.style.flexDirection = FlexDirection.Row;
        strip.style.flexGrow = 1;
        foreach (var sw in Swatches)
        {
            var s = new VisualElement();
            s.style.width = 24; s.style.height = 24; s.style.marginRight = 5;
            s.style.backgroundColor = sw;
            Border(s, Same(sw, g.Colour) ? Accent : new Color(0, 0, 0, 0.6f), Same(sw, g.Colour) ? 3f : 1f);
            var pick = sw;
            s.RegisterCallback<PointerDownEvent>(e => { g.Colour = pick; RefreshPanel(); });
            strip.Add(s);
        }
        colour.Add(strip);
        var dropper = Btn(_eyedropper ? "Picking" : "Pick", null, _eyedropper ? Accent : new Color(0.35f, 0.37f, 0.4f));
        dropper.clicked += () => { _eyedropper = !_eyedropper; _hint.style.display = _eyedropper ? DisplayStyle.Flex : DisplayStyle.None; RefreshPanel(); };
        colour.Add(dropper);
        _rows.Add(colour);

        var alpha = RowLabel("Preserve Alpha");
        var pa = Btn(g.PreserveAlpha ? "On" : "Off", null, g.PreserveAlpha ? Accent : new Color(0.35f, 0.37f, 0.4f));
        pa.clicked += () => { g.PreserveAlpha = !g.PreserveAlpha; RefreshPanel(); };
        alpha.Add(pa);
        _rows.Add(alpha);

        var note = Txt("Drag a text to move it. Drag a bar to change a value. Keyframes (stopwatch) and per-setting options (gear): not in this sample.",
            11, new Color(1, 1, 1, 0.45f));
        note.style.whiteSpace = WhiteSpace.Normal;
        note.style.marginLeft = 10; note.style.marginRight = 10; note.style.marginBottom = 8; note.style.marginTop = 4;
        _rows.Add(note);
    }

    private static bool Same(Color a, Color b) => Mathf.Abs(a.r - b.r) + Mathf.Abs(a.g - b.g) + Mathf.Abs(a.b - b.b) < 0.02f;

    // ---- preview gestures ----
    private Vector2 ToFrame(Vector2 local) =>
        new Vector2(local.x / _view.contentRect.width * _w, local.y / _view.contentRect.height * _h);

    private void OnViewDown(PointerDownEvent e)
    {
        if (_w <= 0) return;
        var p = ToFrame(e.localPosition);
        if (_eyedropper)
        {
            if (_sel != null) _sel.Glow.Colour = Sample(p);
            _eyedropper = false;
            _hint.style.display = DisplayStyle.None;
            RefreshPanel();
            return;
        }
        Layer hit = null;
        for (int i = _layers.Count - 1; i >= 0 && hit == null; i--)
        {
            var b = _layers[i].Bounds;
            float pad = 24f * _h / 640f; // generous touch area around small text
            if (new Rect(b.x - pad, b.y - pad, b.width + pad * 2, b.height + pad * 2).Contains(p)) hit = _layers[i];
        }
        if (hit == null) return;
        if (hit != _sel) Select(hit);
        _dragPointer = e.pointerId;
        _dragLast = p;
        _view.CapturePointer(e.pointerId);
    }

    private void OnViewMove(PointerMoveEvent e)
    {
        if (e.pointerId != _dragPointer || _sel == null) return;
        var p = ToFrame(e.localPosition);
        var d = p - _dragLast;
        _dragLast = p;
        _sel.Pos01 = new Vector2(Mathf.Clamp01(_sel.Pos01.x + d.x / _w), Mathf.Clamp01(_sel.Pos01.y + d.y / _h));
    }

    private void EndDrag(int pointerId)
    {
        if (pointerId != _dragPointer) return;
        if (_view.HasPointerCapture(pointerId)) _view.ReleasePointer(pointerId);
        _dragPointer = -1;
    }

    private Texture2D _pick;

    /// <summary>Eyedropper: the colour of the finished frame under the finger.</summary>
    private Color Sample(Vector2 p)
    {
        _pick ??= new Texture2D(1, 1, TextureFormat.RGBA32, false);
        var prev = RenderTexture.active;
        RenderTexture.active = _display;
        int x = Mathf.Clamp((int)p.x, 0, _w - 1), y = Mathf.Clamp(_h - 1 - (int)p.y, 0, _h - 1);
        _pick.ReadPixels(new Rect(x, y, 1, 1), 0, 0);
        _pick.Apply();
        RenderTexture.active = prev;
        var c = _pick.GetPixel(0, 0);
        c.a = 1f;
        return c.maxColorComponent < 0.05f ? Color.white : c; // black = nothing there: keep white
    }

    private void PlaceSelection()
    {
        if (_sel == null || _w <= 0) { _selBox.style.display = DisplayStyle.None; return; }
        float sx = _view.contentRect.width / _w, sy = _view.contentRect.height / _h;
        var b = _sel.Bounds;
        _selBox.style.display = DisplayStyle.Flex;
        _selBox.style.left = b.x * sx - 6; _selBox.style.top = b.y * sy - 6;
        _selBox.style.width = b.width * sx + 12; _selBox.style.height = b.height * sy + 12;
    }

    // ---- widgets ----
    private VisualElement SliderRow(string name, float min, float max, float value, string format, Action<float> set)
    {
        var row = RowLabel(name);
        row.Add(new ValueBar(min, max, value, format, set));
        return row;
    }

    private VisualElement RangeRow(string name, float lo, float hi, Action<float, float> set)
    {
        var row = RowLabel(name);
        row.Add(new RangeBar(lo, hi, set));
        return row;
    }

    private static VisualElement RowLabel(string name)
    {
        var row = Row(Color.clear, 50);
        var label = Txt(name, 16, new Color(0.9f, 0.91f, 0.92f));
        label.style.width = 122;
        row.Add(label);
        return row;
    }

    private static VisualElement Row(Color bg, float height)
    {
        var row = new VisualElement();
        row.style.flexDirection = FlexDirection.Row;
        row.style.alignItems = Align.Center;
        row.style.height = height;
        row.style.paddingLeft = 10; row.style.paddingRight = 10;
        row.style.backgroundColor = bg;
        return row;
    }

    private static Label Txt(string text, int size, Color colour)
    {
        var l = new Label(text);
        l.style.fontSize = size;
        l.style.color = colour;
        l.style.unityTextAlign = TextAnchor.MiddleLeft;
        return l;
    }

    private static Button Btn(string text, Action action, Color bg)
    {
        var b = action != null ? new Button(action) : new Button();
        b.text = text;
        b.style.backgroundColor = bg;
        b.style.color = Color.white;
        b.style.fontSize = 14;
        b.style.height = 32;
        b.style.paddingLeft = 12; b.style.paddingRight = 12;
        b.style.marginLeft = 3; b.style.marginRight = 3;
        Border(b, new Color(0, 0, 0, 0.3f), 1f);
        b.style.borderTopLeftRadius = 6; b.style.borderTopRightRadius = 6;
        b.style.borderBottomLeftRadius = 6; b.style.borderBottomRightRadius = 6;
        return b;
    }

    private static void Border(VisualElement e, Color c, float w)
    {
        e.style.borderLeftColor = c; e.style.borderRightColor = c; e.style.borderTopColor = c; e.style.borderBottomColor = c;
        e.style.borderLeftWidth = w; e.style.borderRightWidth = w; e.style.borderTopWidth = w; e.style.borderBottomWidth = w;
    }

    /// <summary>A value you set by dragging along the bar (or tapping it): no typing. The number sits on the bar.</summary>
    private sealed class ValueBar : VisualElement
    {
        private readonly float _min, _max;
        private readonly string _format;
        private readonly bool _percent;
        private readonly Action<float> _set;
        private readonly VisualElement _fill;
        private readonly Label _value;
        private float _v;
        private int _pointer = -1;

        public ValueBar(float min, float max, float value, string format, Action<float> set, bool percent = false)
        {
            _min = min; _max = max; _format = format; _set = set; _percent = percent;
            style.flexGrow = 1; style.height = 30;
            style.backgroundColor = new Color(0.2f, 0.22f, 0.24f);
            style.borderTopLeftRadius = 6; style.borderTopRightRadius = 6; style.borderBottomLeftRadius = 6; style.borderBottomRightRadius = 6;
            style.overflow = Overflow.Hidden;
            _fill = new VisualElement { pickingMode = PickingMode.Ignore };
            _fill.style.position = Position.Absolute; _fill.style.left = 0; _fill.style.top = 0; _fill.style.bottom = 0;
            _fill.style.backgroundColor = new Color(0.16f, 0.45f, 0.8f);
            Add(_fill);
            _value = Txt("", 15, Color.white);
            _value.pickingMode = PickingMode.Ignore;
            _value.style.position = Position.Absolute; _value.style.left = 0; _value.style.right = 0; _value.style.top = 0; _value.style.bottom = 0;
            _value.style.unityTextAlign = TextAnchor.MiddleCenter;
            Add(_value);
            Show(value);
            RegisterCallback<PointerDownEvent>(e => { _pointer = e.pointerId; this.CapturePointer(e.pointerId); SetFrom(e.localPosition.x); e.StopPropagation(); });
            RegisterCallback<PointerMoveEvent>(e => { if (e.pointerId == _pointer) SetFrom(e.localPosition.x); });
            RegisterCallback<PointerUpEvent>(e => End(e.pointerId));
            RegisterCallback<PointerCancelEvent>(e => End(e.pointerId));
        }

        private void End(int id)
        {
            if (id != _pointer) return;
            if (this.HasPointerCapture(id)) this.ReleasePointer(id);
            _pointer = -1;
        }

        private void SetFrom(float x)
        {
            float w = contentRect.width;
            if (w <= 0f) return;
            float v = Mathf.Lerp(_min, _max, Mathf.Clamp01(x / w));
            Show(v);
            _set(v);
        }

        private void Show(float v)
        {
            _v = v;
            _fill.style.width = Length.Percent(Mathf.InverseLerp(_min, _max, v) * 100f);
            _value.text = _percent ? Mathf.RoundToInt(v * 100f) + "%" : v.ToString(_format);
        }
    }

    /// <summary>Two handles on one bar (Threshold low - high): drag the nearer one.</summary>
    private sealed class RangeBar : VisualElement
    {
        private readonly Action<float, float> _set;
        private readonly VisualElement _fill, _a, _b;
        private readonly Label _text;
        private float _lo, _hi;
        private int _pointer = -1;
        private bool _dragHi;

        public RangeBar(float lo, float hi, Action<float, float> set)
        {
            _set = set;
            style.flexGrow = 1; style.height = 30;
            style.backgroundColor = new Color(0.2f, 0.22f, 0.24f);
            style.borderTopLeftRadius = 6; style.borderTopRightRadius = 6; style.borderBottomLeftRadius = 6; style.borderBottomRightRadius = 6;
            _fill = new VisualElement { pickingMode = PickingMode.Ignore };
            _fill.style.position = Position.Absolute; _fill.style.top = 0; _fill.style.bottom = 0;
            _fill.style.backgroundColor = new Color(0.16f, 0.45f, 0.8f);
            Add(_fill);
            _a = Handle(); _b = Handle();
            Add(_a); Add(_b);
            _text = Txt("", 15, Color.white);
            _text.pickingMode = PickingMode.Ignore;
            _text.style.position = Position.Absolute; _text.style.left = 0; _text.style.right = 0; _text.style.top = 0; _text.style.bottom = 0;
            _text.style.unityTextAlign = TextAnchor.MiddleCenter;
            Add(_text);
            Show(lo, hi);
            RegisterCallback<PointerDownEvent>(e =>
            {
                float w = contentRect.width;
                if (w <= 0f) return;
                float v = Mathf.Clamp01(e.localPosition.x / w);
                _dragHi = Mathf.Abs(v - _hi) < Mathf.Abs(v - _lo) || (Mathf.Approximately(_lo, _hi) && v > _hi);
                _pointer = e.pointerId;
                this.CapturePointer(e.pointerId);
                SetFrom(e.localPosition.x);
                e.StopPropagation();
            });
            RegisterCallback<PointerMoveEvent>(e => { if (e.pointerId == _pointer) SetFrom(e.localPosition.x); });
            RegisterCallback<PointerUpEvent>(e => End(e.pointerId));
            RegisterCallback<PointerCancelEvent>(e => End(e.pointerId));
        }

        private static VisualElement Handle()
        {
            var h = new VisualElement { pickingMode = PickingMode.Ignore };
            h.style.position = Position.Absolute; h.style.top = 0; h.style.bottom = 0; h.style.width = 4; h.style.marginLeft = -2;
            h.style.backgroundColor = Color.white;
            return h;
        }

        private void End(int id)
        {
            if (id != _pointer) return;
            if (this.HasPointerCapture(id)) this.ReleasePointer(id);
            _pointer = -1;
        }

        private void SetFrom(float x)
        {
            float w = contentRect.width;
            if (w <= 0f) return;
            float v = Mathf.Round(Mathf.Clamp01(x / w) * 100f) / 100f;
            if (_dragHi) Show(_lo, Mathf.Max(v, _lo + 0.01f)); else Show(Mathf.Min(v, _hi - 0.01f), _hi);
            _set(_lo, _hi);
        }

        private void Show(float lo, float hi)
        {
            _lo = Mathf.Clamp01(lo); _hi = Mathf.Clamp01(hi);
            _fill.style.left = Length.Percent(_lo * 100f);
            _fill.style.width = Length.Percent((_hi - _lo) * 100f);
            _a.style.left = Length.Percent(_lo * 100f);
            _b.style.left = Length.Percent(_hi * 100f);
            _text.text = _lo.ToString("0.00") + "  —  " + _hi.ToString("0.00");
        }
    }

    private void OnDestroy()
    {
        ReleasePyramid();
        foreach (var l in _layers) { if (l.Rt != null) l.Rt.Release(); }
        if (_frame != null) _frame.Release();
        if (_display != null) _display.Release();
    }
}
