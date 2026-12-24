using System;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Projects;
using AyahStudio.Quran;
using System.Collections.Generic;

namespace AyahStudio.UI
{
    /// <summary>
    /// The caption text on the preview, with a Canva-style frame: drag the text to move it, drag a
    /// corner to resize it, drag a side to change its wrap width. Position and size are fractions of
    /// the VIDEO canvas (aspect-fitted inside the preview), so export reproduces them exactly.
    ///
    /// Performance: the label's text and size are touched only when the caption, size or canvas
    /// changes - never per frame - and a gesture only moves styles, so the preview never re-lays out
    /// text while playing or scrubbing.
    /// </summary>
    public sealed class CaptionOverlay : VisualElement
    {
        private enum Grab { None, Move, Corner, Side }

        public event Action<CaptionPlacement> PlacementChanged;                    // live
        public event Action<CaptionPlacement, CaptionPlacement> PlacementCommitted; // before, after
        /// <summary>The swap button on the preview: caption a different video or audio.</summary>
        public event Action ReplacePressed;
        public event Action ApplyAllPressed;

        /// <summary>True while a finger moves or resizes the frame.</summary>
        public bool Gesturing => _pointer != -1;

        private readonly VisualElement _backdrop;
        private readonly VisualElement _glow;    // text + glow composite, replaces the plain text while on
        private readonly VisualElement _picker;  // armed by the glow's eyedropper
        private Action<Vector2> _picked;
        private bool _hideArabic, _hideTranslation;
        private List<GlyphRun> _mirrored;
        private CaptionMotion _motion; // a running transition's pose; null = the text at rest
        private readonly Button _replace;
        private readonly VisualElement _applyBar;
        private readonly VisualElement _sizeBar; // A- / A+ steps for the selected box (easy on small text)

        private readonly VisualElement _frame;
        /// <summary>The project's elements on the canvas (the editor feeds them; the export's text copies leave them empty).</summary>
        public ElementsView Elements { get; }
        private readonly VisualElement _trFrame; // the translation's own box once detached
        private readonly VisualElement _arBox, _trBox;
        private readonly VisualElement _words;
        private readonly Label _trLabel;
        private readonly VisualElement _trWords; // the translation as one label per word, while its words move one by one
        private bool _split;
        /// <summary>The translation is drawn as one label per word: word by word, or a line setting a single label cannot do.</summary>
        private bool _trAsWords;
        /// <summary>Shrink factor so the text stays within its Max lines (1 = full size). Measured, see <see cref="FitLines"/>.</summary>
        private float _arFit = 1f, _trFit = 1f;
        /// <summary>The ayah the words end (0 = none / a phrase): its number can be drawn instead of the script's sign.</summary>
        private int _ayahNo;
        /// <summary>The whole phrase this caption is (a Bismillah may be drawn as one calligraphy), else null.</summary>
        private string _phrase;
        private string _signKey = string.Empty;
        private string _trSplitText;
        private ResolvedStyle _ar, _tr;
        private string _translation = string.Empty;
        private TranslationInfo _trInfo;
        private string _styleKey = string.Empty, _inputKey = string.Empty;
        private List<GlyphRun> _runs = new List<GlyphRun>();
        private CaptionScript _script;
        private float _fontSize = -1f;
        private CaptionPlacement _placement = new CaptionPlacement();
        private CaptionPlacement _before; // as it was when the finger went down (undo point)
        private CaptionPlacement _base;   // what this gesture's deltas apply to (== _before until a detach)
        private const int BoxArabic = 0, BoxTranslation = 1;
        private int _sel = -1;       // selected box
        private int _target;         // box the current gesture moves
        private int _lastBox;        // box the apply bar belongs to
        private bool _trAbove;
        private float _trGap;
        private bool _detachPending; // finger went down on the translation inside the shared frame
        private VisualElement _captured;
        private float _aspect = 9f / 16f;
        private Rect _canvas;
        private string _key = string.Empty;
        private bool _editable;
        private Grab _grab;
        private int _pointer = -1;
        private int _handleIndex;
        private Vector2 _startPointer;
        private float _startDistance;
        private float _travel; // furthest the finger got from where it went down (px)
        // Width changes keep the box's TOP line still (user, 2026-12-11): narrower = words wrap onto new
        // lines that grow DOWN. The centre is re-derived from the kept top once the new height is laid out.
        private int _anchorBox = -1;
        private float _anchorTop;          // box top, local px
        private float _anchorUntil;        // slider path: realtime the anchor stays armed until
        private Action<CaptionPlacement> _anchorStore; // slider path: stores the corrected placement
        private const float GenuineMove = 6f;
        private const float SoftPx = 40f;

        public CaptionOverlay()
        {
            name = "CaptionOverlay";
            AddToClassList("mc-overlay");
            pickingMode = PickingMode.Ignore;

            // Behind the captions when the captioned media is audio: black by default, or the
            // colour / image / video the user chose. Covers the video canvas only.
            _backdrop = UIKit.Element("CaptionBackdrop", "mc-backdrop", this);
            _backdrop.pickingMode = PickingMode.Ignore;
            _backdrop.style.display = DisplayStyle.None;

            _glow = UIKit.Element("CaptionGlow", "mc-backdrop", this);
            _glow.pickingMode = PickingMode.Ignore;
            _glow.style.display = DisplayStyle.None;

            // Surah name, reciter, own text, logos: over the video, under the captions (fed by the editor only).
            Elements = new ElementsView();
            Add(Elements);

            _frame = UIKit.Element("CaptionFrame", "mc-frame", this);
            _frame.style.display = DisplayStyle.None;
            // Arabic block: one label per word (each in its own font: QPC words use their page's font).
            _arBox = UIKit.Element("CaptionArabic", "mc-block", _frame);
            _arBox.pickingMode = PickingMode.Ignore;
            _words = UIKit.Element("CaptionWords", "mc-overlay-words", _arBox);
            _words.pickingMode = PickingMode.Ignore;
            // Translation block under (or above) the Arabic.
            _trBox = UIKit.Element("CaptionTranslation", "mc-block mc-tr-box");
            _trBox.pickingMode = PickingMode.Ignore;
            _trBox.style.display = DisplayStyle.None;
            _trLabel = new Label { name = "CaptionTranslationText", pickingMode = PickingMode.Ignore, enableRichText = false };
            _trLabel.AddToClassList("mc-tr-text");
            _trLabel.style.unityTextGenerator = TextGeneratorType.Advanced;
            _trBox.Add(_trLabel);
            _trWords = UIKit.Element("CaptionTranslationWords", "mc-tr-words", _trBox);
            _trWords.pickingMode = PickingMode.Ignore;
            _trWords.style.display = DisplayStyle.None;
            AddChrome(_frame);
            _trFrame = UIKit.Element("CaptionTranslationFrame", "mc-frame", this);
            _trFrame.style.display = DisplayStyle.None;
            _trFrame.Add(_trBox);
            AddChrome(_trFrame);
            // Until the user moves either box they stack as before; heights are known only after layout.
            _frame.RegisterCallback<GeometryChangedEvent>(_ => { AutoStack(); KeepAnchoredTop(); });
            _words.RegisterCallback<GeometryChangedEvent>(_ => FitLines());
            _trWords.RegisterCallback<GeometryChangedEvent>(_ => FitLines());
            _trFrame.RegisterCallback<GeometryChangedEvent>(_ => { AutoStack(); KeepAnchoredTop(); });
            foreach (var f in new[] { _frame, _trFrame })
            {
                f.RegisterCallback<PointerDownEvent>(OnDown);
                f.RegisterCallback<PointerMoveEvent>(OnMove);
                f.RegisterCallback<PointerUpEvent>(OnUp);
                f.RegisterCallback<PointerCancelEvent>(e => Finish(false));
                f.RegisterCallback<PointerCaptureOutEvent>(e => { if (e.target == _captured) Finish(true); });
            }
            _replace = UIKit.IconButton("Replace media", "swap", () => ReplacePressed?.Invoke());
            _replace.name = "CaptionReplaceMedia";
            _replace.AddToClassList("mc-replace");
            _replace.style.display = DisplayStyle.None;
            _replace.RegisterCallback<PointerDownEvent>(e => e.StopPropagation()); // never toggles playback
            Add(_replace);

            // Inline choice after a real move/resize: sits right under (or above) the caption and STAYS
            // (playing, caption changes, gaps, new drags) until Yes or No (user, 2026-12-04).
            _applyBar = UIKit.Element("CaptionApplyAll", "mc-apply-bar", this);
            _applyBar.style.display = DisplayStyle.None;
            _applyBar.RegisterCallback<PointerDownEvent>(e => e.StopPropagation()); // never toggles playback
            UIKit.Text("Same position for all captions?", "mc-apply-text", _applyBar);
            var yes = new Button(() => { HideApplyAll(); ApplyAllPressed?.Invoke(); }) { name = "ApplyAllYes", text = "Yes" };
            yes.AddToClassList("mc-apply-yes");
            _applyBar.Add(yes);
            var no = new Button(HideApplyAll) { name = "ApplyAllNo", text = "No" };
            no.AddToClassList("mc-apply-no");
            _applyBar.Add(no);

            // Size steps: a sure way to resize tiny text, where the corner handles sit on top of each other.
            _sizeBar = UIKit.Element("CaptionSizeBar", "mc-size-bar", this);
            _sizeBar.style.display = DisplayStyle.None;
            _sizeBar.RegisterCallback<PointerDownEvent>(e => e.StopPropagation()); // never toggles playback
            _sizeBar.Add(SizeButton("CaptionSmaller", "A-", 1f / StepFactor));
            _sizeBar.Add(SizeButton("CaptionBigger", "A+", StepFactor));
            _picker = UIKit.Element("CaptionColourPicker", "mc-picker", this);
            UIKit.Text("Tap a colour", "mc-picker-text", _picker).pickingMode = PickingMode.Ignore;
            _picker.style.display = DisplayStyle.None;
            _picker.RegisterCallback<PointerDownEvent>(e =>
            {
                e.StopPropagation();
                var p = this.WorldToLocal(e.position);
                var done = _picked;
                _picked = null;
                _picker.style.display = DisplayStyle.None;
                if (_canvas.width > 0f)
                    done?.Invoke(new Vector2(Mathf.Clamp01((p.x - _canvas.x) / _canvas.width),
                        Mathf.Clamp01((p.y - _canvas.y) / _canvas.height)));
            });
            RegisterCallback<GeometryChangedEvent>(_ => { _key = string.Empty; Relayout(); PlaceApplyBar(); PlaceSizeBar(); });
        }

        private const float StepFactor = 1.12f;

        private Button SizeButton(string name, string text, float factor)
        {
            var b = new Button(() => StepScale(factor)) { name = name, text = text };
            b.AddToClassList("mc-size-btn");
            return b;
        }

        /// <summary>The selection border and the six resize handles of one box.</summary>
        private static void AddChrome(VisualElement frame)
        {
            // Invisible margin around the text: small text is still easy to grab and drag.
            var pad = UIKit.Element("CaptionGrabPad", "mc-grab-pad", frame);
            pad.userData = null;
            var border = UIKit.Element("CaptionBorder", "mc-border", frame);
            border.pickingMode = PickingMode.Ignore;
            for (int i = 0; i < 6; i++)
            {
                var h = UIKit.Element("CaptionHandle" + i, i < 4 ? "mc-handle mc-corner" : "mc-handle mc-side", frame);
                h.userData = i;
                var dot = UIKit.Element("Dot", "mc-dot", h);
                dot.pickingMode = PickingMode.Ignore;
                PlaceHandle(h, i);
            }
        }

        /// <summary>Shows the backdrop over the canvas: a colour, optionally with a picture fitted on it.</summary>
        public void SetBackdrop(bool show, Color colour, Texture picture)
        {
            _backdrop.style.display = show ? DisplayStyle.Flex : DisplayStyle.None;
            if (!show) return;
            _backdrop.style.backgroundColor = colour;
            if (picture is Texture2D still) _backdrop.style.backgroundImage = new StyleBackground(still);
            else if (picture is RenderTexture moving)
                _backdrop.style.backgroundImage = new StyleBackground(Background.FromRenderTexture(moving));
            else _backdrop.style.backgroundImage = new StyleBackground(StyleKeyword.None);
        }

        /// <summary>A playing video backdrop redraws every frame.</summary>
        public void RepaintBackdrop() => _backdrop.MarkDirtyRepaint();

        public void ShowReplace(bool show)
        {
            var d = show ? DisplayStyle.Flex : DisplayStyle.None;
            if (_replace.style.display != d) _replace.style.display = d;
        }

        private static void PlaceHandle(VisualElement h, int i)
        {
            // 48 px hit zones on the frame's corners / side midpoints, pushed OUT of the frame so they never
            // cover small text or each other (tiny text used to be all handle).
            const float Size = 48f, Out = 18f;
            float sx = i == 0 || i == 2 || i == 4 ? -1f : 1f;
            float sy = i < 2 ? -1f : i < 4 ? 1f : 0f;
            h.style.position = Position.Absolute;
            h.style.width = Size; h.style.height = Size;
            h.style.marginLeft = -Size * 0.5f + sx * Out; h.style.marginTop = -Size * 0.5f + sy * Out;
            switch (i)
            {
                case 0: h.style.left = Length.Percent(0); h.style.top = Length.Percent(0); break;
                case 1: h.style.left = Length.Percent(100); h.style.top = Length.Percent(0); break;
                case 2: h.style.left = Length.Percent(0); h.style.top = Length.Percent(100); break;
                case 3: h.style.left = Length.Percent(100); h.style.top = Length.Percent(100); break;
                case 4: h.style.left = Length.Percent(0); h.style.top = Length.Percent(50); break;
                default: h.style.left = Length.Percent(100); h.style.top = Length.Percent(50); break;
            }
        }

        public void SetAspect(float widthOverHeight)
        {
            if (widthOverHeight <= 0f || Mathf.Approximately(widthOverHeight, _aspect)) return;
            _aspect = widthOverHeight;
            _key = string.Empty;
            Relayout();
        }

        /// <summary>Drops the edit frame (handles) without hiding the caption: a tap elsewhere on the preview.</summary>
        public void Deselect()
        {
            if (_sel < 0) return;
            _sel = -1;
            ApplySelection();
        }

        public bool ApplyAllShown => _applyBar.style.display == DisplayStyle.Flex;

        public void ShowApplyAll()
        {
            _applyBar.style.display = DisplayStyle.Flex;
            _applyBar.BringToFront();
            PlaceApplyBar();
            // Its own size is known only after layout: place it again then.
            _applyBar.schedule.Execute(PlaceApplyBar).StartingIn(16);
        }

        public void HideApplyAll() => _applyBar.style.display = DisplayStyle.None;

        private void PlaceApplyBar()
        {
            if (!ApplyAllShown || _placement == null) return;
            var box = Boxed(_placement, _lastBox == BoxTranslation && _placement.trDetached ? BoxTranslation : BoxArabic);
            var bar = _lastBox == BoxTranslation && _placement.trDetached ? _trFrame : _frame;
            float cx = _canvas.x + box.centerX * _canvas.width;
            float cy = _canvas.y + box.centerY * _canvas.height;
            float fh = float.IsNaN(bar.layout.height) ? 40f : bar.layout.height;
            float bh = float.IsNaN(_applyBar.layout.height) || _applyBar.layout.height <= 0f ? 36f : _applyBar.layout.height;
            float bw = float.IsNaN(_applyBar.layout.width) || _applyBar.layout.width <= 0f ? 240f : _applyBar.layout.width;
            float top = cy + fh * 0.5f + 8f;
            if (top + bh > contentRect.height - 4f) top = cy - fh * 0.5f - 8f - bh; // no room below: above
            float left = Mathf.Clamp(cx - bw * 0.5f, 4f, Mathf.Max(4f, contentRect.width - bw - 4f));
            _applyBar.style.left = left;
            _applyBar.style.top = Mathf.Max(4f, top);
        }

        public void Hide()
        {
            _frame.style.display = DisplayStyle.None;
            _trFrame.style.display = DisplayStyle.None;
            _sel = -1;
            _key = string.Empty;
            _styleKey = string.Empty;
            ApplySelection();
        }

        /// <summary>New words to show (only when the caption, selection or script changed).</summary>
        public void SetRuns(List<GlyphRun> runs, CaptionScript script, int ayah = 0, string phrase = null)
        {
            _runs = runs ?? new List<GlyphRun>();
            _script = script;
            _ayahNo = ayah;
            _phrase = phrase;
            _fontSize = -1f;
            FillWords();
            _styleKey = string.Empty; // new labels need the style again
            _key = string.Empty;
            _motion = null; // and stand at rest until the next pose
            Pose(_words, MotionPose.Rest, 0f);
            Pose(_trLabel, MotionPose.Rest, 0f);
            Pose(_trWords, MotionPose.Rest, 0f);
        }

        // ---- transitions ----
        /// <summary>
        /// The text's pose in a running transition (null = at rest). Only transforms and opacity of the letters change:
        /// no text is laid out again, and the frames and handles never move.
        /// </summary>
        public void SetMotion(CaptionMotion motion)
        {
            if (motion == null && _motion == null) return;
            _motion = motion;
            float block = Mathf.Min(_canvas.width, _canvas.height) * 0.12f;
            Pose(_words, motion?.Block ?? MotionPose.Rest, block);
            Pose(_trLabel, motion?.Translation ?? MotionPose.Rest, block);
            Pose(_trWords, motion?.Translation ?? MotionPose.Rest, block);
            ShowWords(_words, motion, motion?.Words, motion?.Marks, motion?.WordColours, null, true, _fontSize);
            if (_split) ShowWords(_trWords, motion, motion?.TranslationWords, motion?.TranslationMarks, motion?.TranslationColours,
                motion?.TranslationJoined, _trInfo != null && _trInfo.rtl, TranslationFontSize());
        }

        /// <param name="joined">Pieces belonging together with the next one (null: the Arabic, whose last child past the words
        /// is the ayah number).</param>
        private static void ShowWords(VisualElement words, CaptionMotion motion, List<MotionPose> poses, List<float> marks,
            List<Color> colours, List<bool> joined, bool rightToLeft, float unit)
        {
            int n = poses?.Count ?? 0;
            bool before = false;
            for (int i = 0; i < words.childCount; i++)
            {
                var word = words[i];
                bool sign = joined == null && i >= n;
                var pose = n == 0 ? MotionPose.Rest : sign ? motion.Sign : poses[Mathf.Min(i, n - 1)];
                float mark = n == 0 ? 0f : sign ? motion.SignMark : i < n ? marks[i] : 0f;
                bool after = mark > 0f && i + 1 < words.childCount
                    && (joined != null ? i < joined.Count && joined[i] : i == n - 1 && motion.SignMark > 0f)
                    && SameLine(word, words[i + 1]);
                Color colour = motion == null ? Color.clear
                    : colours == null || colours.Count == 0 ? motion.Colour
                    : colours[Mathf.Min(i, colours.Count - 1)];
                WordLooks.Show(word, pose, unit, mark, motion?.Highlight, colour,
                    rightToLeft ? after : before, rightToLeft ? before : after);
                before = after;
            }
        }

        private static bool SameLine(VisualElement a, VisualElement b) =>
            Mathf.Abs(a.layout.center.y - b.layout.center.y) < a.layout.height * 0.5f;

        internal static void Pose(VisualElement e, MotionPose p, float unit)
        {
            if (p.AtRest)
            {
                e.style.opacity = StyleKeyword.Null;
                e.style.translate = StyleKeyword.Null;
                e.style.scale = StyleKeyword.Null;
                e.style.rotate = StyleKeyword.Null;
                return;
            }
            e.style.opacity = p.Alpha;
            e.style.translate = new Translate(p.X * unit, p.Y * unit);
            e.style.scale = new Scale(new Vector2(p.ScaleX, p.ScaleY));
            e.style.rotate = new Rotate(Angle.Degrees(p.Angle));
        }

        /// <summary>
        /// The resolved look of both blocks and the translation line. Cheap to call every frame: it only
        /// touches styles when the look, text or canvas changed.
        /// </summary>
        /// <param name="splitTranslation">The translation's words move one by one: it is drawn word by word.</param>
        public void SetStyle(ResolvedStyle arabic, ResolvedStyle translation, string translationText, TranslationInfo info,
            bool splitTranslation = false)
        {
            string key = splitTranslation + "#" + (arabic?.Signature() ?? "") + "#" + (translation?.Signature() ?? "") + "#" + translationText + "#" + (info?.id ?? 0);
            if (key == _inputKey) return;
            _inputKey = key;
            _split = splitTranslation;
            _ar = arabic; _tr = translation; _translation = translationText ?? string.Empty; _trInfo = info;
            _fontSize = -1f;
            _key = string.Empty;
            Relayout();
        }

        /// <summary>Show the current words with the document's placement. <paramref name="dim"/> = pending selection.</summary>
        public void Show(CaptionPlacement placement, bool dim, bool editable)
        {
            if (_runs.Count == 0 || placement == null)
            {
                _frame.style.display = DisplayStyle.None;
                _trFrame.style.display = DisplayStyle.None;
                _key = string.Empty;
                _styleKey = string.Empty;
                return;
            }
            _placement = placement;
            _editable = editable;
            _frame.style.display = DisplayStyle.Flex;
            _frame.EnableInClassList("mc-dim", dim);
            _trFrame.EnableInClassList("mc-dim", dim);
            ApplySelection();
            string key = placement.scale.ToString("0.###") + "|" + placement.width.ToString("0.###")
                + "|" + placement.trDetached + placement.trScale.ToString("0.###") + "|" + placement.trWidth.ToString("0.###")
                + "|" + _canvas.width.ToString("0") + "x" + _canvas.height.ToString("0");
            if (key == _key) { ApplyPosition(); return; }
            _key = key;
            Relayout();
        }

        private float FontSize()
        {
            float shrink = Mathf.Clamp(1f - 0.035f * (_runs.Count - 5), 0.62f, 1f);
            float side = Mathf.Min(_canvas.width, _canvas.height);
            if (side <= 0f) side = 200f;
            float size = _ar != null ? _ar.Number(CaptionStyleSchema.Size) / 100f : 1f;
            return Mathf.Max(6f, side * 0.1f * _placement.scale * shrink * size * _arFit);
        }

        private float TranslationFontSize()
        {
            float side = Mathf.Min(_canvas.width, _canvas.height);
            if (side <= 0f) side = 200f;
            float size = _tr != null ? _tr.Number(CaptionStyleSchema.Size) / 100f : 1f;
            float scale = _placement.trDetached ? _placement.trScale : _placement.scale;
            return Mathf.Max(6f, side * 0.042f * scale * size * _trFit);
        }

        // ---- style ----
        private string SignKey() => _ar == null ? string.Empty
            : _ar.Choice(CaptionStyleSchema.AyahSign) + "/" + _ar.Choice(CaptionStyleSchema.Digits) + "/" + _ar.Choice(CaptionStyleSchema.BasmalaStyle);

        private bool Calligraphy => _phrase == ManualCaption.PhraseBismillah && _ar != null
            && _ar.Choice(CaptionStyleSchema.BasmalaStyle) == CaptionStyleSchema.BasmalaOptions[1];

        /// <summary>The words as labels, the ayah sign drawn the way the Ayah number setting asks.</summary>
        private void FillWords()
        {
            _signKey = SignKey();
            var shown = _runs;
            string number = _ar == null || _ayahNo <= 0 ? null
                : CaptionStyleSchema.AyahNumberText(_ar.Choice(CaptionStyleSchema.AyahSign), _ar.Choice(CaptionStyleSchema.Digits), _ayahNo);
            if (Calligraphy) shown = new List<GlyphRun> { new GlyphRun("\uFDFD", QuranText.CommonPage) };
            else if (number != null)
            {
                shown = new List<GlyphRun>(_runs.Count);
                foreach (var r in _runs)
                    shown.Add(!r.IsMarker ? r : new GlyphRun(number, QuranText.NumberPage, true));
            }
            QuranText.Fill(_words, shown, _script, FontSize(), "mc-overlay-word");
            int i = 0;
            foreach (var r in shown)
            {
                if (string.IsNullOrEmpty(r.Text)) continue;
                if (i < _words.childCount && r.IsMarker) _words[i].AddToClassList("mc-ayah-num");
                if (i < _words.childCount && r.Page == QuranText.CommonPage) _words[i].AddToClassList("mc-basmala");
                i++;
            }
        }

        private void ApplyStyle()
        {
            if (SignKey() != _signKey)
            {
                FillWords();
                Pose(_words, MotionPose.Rest, 0f);
            }
            string key = (_ar?.Signature() ?? "") + "#" + (_tr?.Signature() ?? "") + "#" + _translation + "#" + (_trInfo?.id ?? 0)
                + "#" + _canvas.height.ToString("0") + "#" + _fontSize.ToString("0.#") + "#" + _words.childCount
                + "#" + _placement.trDetached + _placement.trScale.ToString("0.###") + _split + _trFit.ToString("0.###");
            if (key == _styleKey) return;
            _styleKey = key;
            float u = CaptionStyles.UnitPx(_canvas.height);
            if (_ar != null) StyleArabic(_ar, u);
            StyleTranslation(_tr, u);
            if (_motion != null) SetMotion(_motion); // the new look replaced the words' highlights
        }

        private void StyleArabic(ResolvedStyle st, float u)
        {
            BlockLook(_arBox, st);
            QuranText.Size(_words, _script, _fontSize, st.Number(CaptionStyleSchema.WordGap) / 100f);
            // The words run right to left (row-reverse): flex-start is the right side.
            string align = st.Choice(CaptionStyleSchema.Align);
            _words.style.justifyContent = align == CaptionStyleSchema.AlignOptions[1] ? Justify.FlexStart
                : align == CaptionStyleSchema.AlignOptions[2] ? Justify.FlexEnd : Justify.Center;
            float lines = LineMargin(st, _fontSize);
            foreach (var child in _words.Children()) { child.style.marginTop = lines; child.style.marginBottom = lines; }
            Box(_arBox, st, u);
            var main = st.On(CaptionStyleSchema.ShadowOn) ? Shadow(st, u) : NoShadow();
            Color colour = st.Colour(CaptionStyleSchema.Color);
            float basmala = _fontSize * st.Number(CaptionStyleSchema.BasmalaSize) / 100f;
            foreach (var child in _words.Children())
                if (child.ClassListContains("mc-basmala")) child.style.fontSize = basmala;
            Color number = st.On(CaptionStyleSchema.NumberColorOn) ? st.Colour(CaptionStyleSchema.NumberColor) : colour;
            foreach (var child in _words.Children())
            {
                Color c = child.ClassListContains("mc-ayah-num") ? number : colour;
                LetterLook(child, c, main, st, u);
                WordLooks.SetBase(child, c, main);
            }
        }

        private void StyleTranslation(ResolvedStyle st, float u)
        {
            bool show = st != null && _trInfo != null && st.On(CaptionStyleSchema.Show) && !string.IsNullOrEmpty(_translation);
            _trBox.style.display = show ? DisplayStyle.Flex : DisplayStyle.None;
            _trFrame.style.display = show && _frame.style.display == DisplayStyle.Flex
                ? DisplayStyle.Flex : DisplayStyle.None;
            if (!show) return;
            BlockLook(_trBox, st);
            Box(_trBox, st, u);
            // Order and space only matter while the two boxes still stack (before the user moves one).
            _trAbove = st.Choice(CaptionStyleSchema.Position) == CaptionStyleSchema.PositionOptions[1];
            _trGap = st.Number(CaptionStyleSchema.Gap) * u;
            bool bold = st.On(CaptionStyleSchema.Bold);
            var font = QuranText.TranslationFont(CaptionStyleSchema.FontKey(st.Choice(CaptionStyleSchema.Font), _trInfo.font), bold);
            FontStyle fs = st.On(CaptionStyleSchema.Italic) ? (bold ? FontStyle.BoldAndItalic : FontStyle.Italic)
                : bold ? FontStyle.Bold : FontStyle.Normal;
            float size = TranslationFontSize(), spacing = st.Number(CaptionStyleSchema.LetterSpacing) * u;
            Color colour = st.Colour(CaptionStyleSchema.Color);
            var shadow = st.On(CaptionStyleSchema.ShadowOn) ? Shadow(st, u) : NoShadow();
            void Look(Label label)
            {
                if (font != null) label.style.unityFontDefinition = FontDefinition.FromFont(font);
                label.style.unityFontStyleAndWeight = fs;
                label.style.fontSize = size;
                label.style.letterSpacing = spacing;
                LetterLook(label, colour, shadow, st, u);
            }
            string text = _translation;
            string caps = st.Choice(CaptionStyleSchema.Caps);
            if (caps == CaptionStyleSchema.CapsOptions[1]) text = text.ToUpperInvariant();
            else if (caps == CaptionStyleSchema.CapsOptions[2]) text = text.ToLowerInvariant();
            string align = st.Choice(CaptionStyleSchema.Align);
            bool right = align == CaptionStyleSchema.AlignOptions[1], left = align == CaptionStyleSchema.AlignOptions[2];
            // One label cannot space its lines or words or count them: those settings draw it word by word.
            _trAsWords = _split || !Mathf.Approximately(st.Number(CaptionStyleSchema.LineSpacing), 100f)
                || !Mathf.Approximately(st.Number(CaptionStyleSchema.WordSpacing), 0f)
                || CaptionStyleSchema.LineLimit(st.Choice(CaptionStyleSchema.MaxLines)) > 0;
            _trLabel.style.display = _trAsWords ? DisplayStyle.None : DisplayStyle.Flex;
            _trWords.style.display = _trAsWords ? DisplayStyle.Flex : DisplayStyle.None;
            if (!_trAsWords)
            {
                if (_trLabel.text != text) _trLabel.text = text;
                _trLabel.style.unityTextAlign = right ? TextAnchor.UpperRight : left ? TextAnchor.UpperLeft : TextAnchor.UpperCenter;
                Look(_trLabel);
                return;
            }
            if (_trSplitText != text)
            {
                _trSplitText = text;
                _trWords.Clear();
                foreach (string piece in CaptionWordEffects.Tokens(text))
                {
                    var word = new Label(piece) { pickingMode = PickingMode.Ignore, enableRichText = false };
                    word.AddToClassList("mc-tr-word");
                    word.style.unityTextGenerator = TextGeneratorType.Advanced;
                    _trWords.Add(word);
                }
            }
            _trWords.style.flexDirection = _trInfo.rtl ? FlexDirection.RowReverse : FlexDirection.Row;
            // Left/right on screen whichever way the words run.
            _trWords.style.justifyContent = !right && !left ? Justify.Center : right != _trInfo.rtl ? Justify.FlexEnd : Justify.FlexStart;
            float gap = size * 0.13f + spacing * 0.5f + st.Number(CaptionStyleSchema.WordSpacing) * u * 0.5f; // half a space on either side
            float lineGap = LineMargin(st, size);
            foreach (var child in _trWords.Children())
            {
                Look((Label)child);
                child.style.marginLeft = gap;
                child.style.marginRight = gap;
                child.style.marginTop = lineGap;
                child.style.marginBottom = lineGap;
                WordLooks.SetBase(child, colour, shadow);
            }
        }

        /// <summary>Space above and below every word for the Line spacing setting (100 % = the font's own lines).</summary>
        private static float LineMargin(ResolvedStyle st, float fontSize) =>
            (st.Number(CaptionStyleSchema.LineSpacing) / 100f - 1f) * fontSize * 0.5f;

        /// <summary>The box behind the text: colour, opacity, corners, padding (lengths in reference px).</summary>
        private static void Box(VisualElement box, ResolvedStyle st, float u)
        {
            bool on = st.On(CaptionStyleSchema.BoxOn);
            Color c = st.Colour(CaptionStyleSchema.BoxColor);
            c.a = on ? st.Number(CaptionStyleSchema.BoxOpacity) / 100f : 0f;
            box.style.backgroundColor = c;
            float r = on ? st.Number(CaptionStyleSchema.BoxRadius) * u : 0f;
            box.style.borderTopLeftRadius = r; box.style.borderTopRightRadius = r;
            box.style.borderBottomLeftRadius = r; box.style.borderBottomRightRadius = r;
            if (on)
            {
                float p = st.Number(CaptionStyleSchema.BoxPadding) * u;
                box.style.paddingLeft = p; box.style.paddingRight = p; box.style.paddingTop = p; box.style.paddingBottom = p;
            }
            else
            {
                box.style.paddingLeft = StyleKeyword.Null; box.style.paddingRight = StyleKeyword.Null;
                box.style.paddingTop = StyleKeyword.Null; box.style.paddingBottom = StyleKeyword.Null;
            }
        }

        // ---- Max lines: the text shrinks until it fits ----
        /// <summary>
        /// Measures the laid-out words and shrinks the font so the text takes no more than its Max lines. Word widths
        /// grow with the font size, so one measurement gives the answer; the next layout confirms it.
        /// </summary>
        private void FitLines()
        {
            bool changed = false;
            if (_ar != null) changed |= Refit(ref _arFit, _words, CaptionStyleSchema.LineLimit(_ar.Choice(CaptionStyleSchema.MaxLines)));
            if (_tr != null && _trAsWords && _trBox.style.display == DisplayStyle.Flex)
                changed |= Refit(ref _trFit, _trWords, CaptionStyleSchema.LineLimit(_tr.Choice(CaptionStyleSchema.MaxLines)));
            else if (_trFit != 1f) { _trFit = 1f; changed = true; }
            if (changed) Relayout();
        }

        private static bool Refit(ref float fit, VisualElement words, int limit)
        {
            float want = 1f;
            if (limit > 0 && words.childCount > 0)
            {
                float room = words.contentRect.width;
                if (float.IsNaN(room) || room <= 1f) return false;
                var widths = new List<float>(words.childCount);
                foreach (var c in words.Children())
                {
                    if (c.resolvedStyle.display == DisplayStyle.None) continue;
                    float w = c.layout.width + c.resolvedStyle.marginLeft + c.resolvedStyle.marginRight;
                    if (float.IsNaN(w)) return false;
                    widths.Add(w / fit);
                }
                want = CaptionLines.LargestFit(widths, room, limit);
            }
            if (Mathf.Abs(want - fit) < 0.01f) return false;
            fit = want;
            return true;
        }

        private static void BlockLook(VisualElement box, ResolvedStyle st)
        {
            box.style.opacity = st.Number(CaptionStyleSchema.Opacity) / 100f;
        }

        private static TextShadow Shadow(ResolvedStyle st, float u)
        {
            float d = st.Number(CaptionStyleSchema.ShadowDistance) * u;
            return new TextShadow
            {
                offset = new Vector2(d, d), blurRadius = st.Number(CaptionStyleSchema.ShadowBlur) * u,
                color = st.Colour(CaptionStyleSchema.ShadowColor)
            };
        }

        private static TextShadow NoShadow() => new TextShadow { offset = Vector2.zero, blurRadius = 0f, color = Color.clear };

        private static void LetterLook(VisualElement label, Color colour, TextShadow shadow, ResolvedStyle st, float u)
        {
            label.style.color = colour;
            label.style.textShadow = shadow;
            bool ol = st.On(CaptionStyleSchema.OutlineOn);
            label.style.unityTextOutlineWidth = ol ? st.Number(CaptionStyleSchema.OutlineWidth) * u : 0f;
            label.style.unityTextOutlineColor = ol ? st.Colour(CaptionStyleSchema.OutlineColor) : Color.clear;
        }

        private void Relayout()
        {
            var size = EditorSplitLayout.FitPreview(contentRect.width, contentRect.height, _aspect);
            if (size.x <= 0f) return;
            _canvas = new Rect((contentRect.width - size.x) * 0.5f, (contentRect.height - size.y) * 0.5f, size.x, size.y);
            _backdrop.style.left = _canvas.x; _backdrop.style.top = _canvas.y;
            _backdrop.style.width = _canvas.width; _backdrop.style.height = _canvas.height;
            _glow.style.left = _canvas.x; _glow.style.top = _canvas.y;
            _glow.style.width = _canvas.width; _glow.style.height = _canvas.height;
            _replace.style.left = _canvas.x + _canvas.width - 38f; _replace.style.top = _canvas.y + 8f;
            float fontPx = FontSize();
            if (!Mathf.Approximately(fontPx, _fontSize))
            {
                _fontSize = fontPx;
                QuranText.Size(_words, _script, fontPx, _ar != null ? _ar.Number(CaptionStyleSchema.WordGap) / 100f : 1f);
            }
            _frame.style.width = Mathf.Max(40f, _placement.width * _canvas.width);
            _trFrame.style.width = Mathf.Max(40f, (_placement.trDetached ? _placement.trWidth : _placement.width) * _canvas.width);
            ApplyStyle();
            ApplyPosition();
        }

        // ---- the Style panel's controls (position and width) ----
        public const int ArabicBox = BoxArabic, TranslationBox = BoxTranslation;
        public const float MinBoxWidth = 0.1f;

        public Rect Canvas => _canvas;

        // ---- text glow ----
        public bool Showing => _frame.style.display == DisplayStyle.Flex && _runs.Count > 0;

        /// <summary>Next tap on the preview reports where it landed (0..1 of the video, top-left origin).</summary>
        public void ArmPick(Action<Vector2> picked)
        {
            _picked = picked;
            _picker.style.display = DisplayStyle.Flex;
            _picker.BringToFront();
        }

        /// <summary>A box on the canvas: 0..1, top-left origin (empty while it is not laid out).</summary>
        public Rect BoxUv(int box)
        {
            if (!Has(box) || !(_canvas.height > 0f)) return default;
            var frame = FrameOf(box);
            var r = frame.worldBound;
            var o = worldBound;
            if (!(r.width > 0f) || !(o.width > 0f) || !(layout.width > 0f)) return default;
            float k = layout.width / o.width; // panel pixels to this element's own
            return new Rect(((r.x - o.x) * k - _canvas.x) / _canvas.width, ((r.y - o.y) * k - _canvas.y) / _canvas.height,
                r.width * k / _canvas.width, r.height * k / _canvas.height);
        }

        /// <summary>The glow composite under the frames (null hides it).</summary>
        public void SetGlow(RenderTexture composite)
        {
            if (composite == null)
            {
                if (_glow.style.display != DisplayStyle.None) _glow.style.display = DisplayStyle.None;
                return;
            }
            _glow.style.display = DisplayStyle.Flex;
            _glow.style.backgroundImage = new StyleBackground(Background.FromRenderTexture(composite));
            _glow.MarkDirtyRepaint();
        }

        /// <summary>Hides letters only (frames and handles stay): the composite draws them instead.</summary>
        public void HideText(bool arabic, bool translation)
        {
            if (arabic == _hideArabic && translation == _hideTranslation) return;
            _hideArabic = arabic; _hideTranslation = translation;
            _arBox.style.visibility = arabic ? Visibility.Hidden : Visibility.Visible;
            _trBox.style.visibility = translation ? Visibility.Hidden : Visibility.Visible;
        }

        /// <summary>Shows the same text, look and placement on <paramref name="mirror"/> (cheap when unchanged).</summary>
        /// <summary>The running motion's pose (0 = at rest): a copy must be painted again when it changes.</summary>
        public int PoseKey => _motion?.Signature() ?? 0;
        /// <summary>The text itself: another object when it was laid out anew.</summary>
        public object Runs => _runs;
        public string Translation => _translation;

        public void CopyTo(CaptionOverlay mirror)
        {
            if (!ReferenceEquals(mirror._mirrored, _runs) || mirror._script != _script || mirror._ayahNo != _ayahNo || mirror._phrase != _phrase)
            {
                mirror._mirrored = _runs;
                mirror.SetRuns(_runs, _script, _ayahNo, _phrase);
            }
            mirror.SetStyle(_ar, _tr, _translation, _trInfo, _split);
            mirror.Show(_placement, false, false);
            mirror.SetMotion(_motion);
        }

        /// <summary>True when that box is on the preview, so there is something to move or size.</summary>
        public bool Has(int box) => _canvas.width > 0f && _frame.style.display == DisplayStyle.Flex
            && (box == BoxArabic || _trFrame.style.display == DisplayStyle.Flex);

        /// <summary>The box as it stands on screen.</summary>
        public CaptionPlacement BoxState(int box)
        {
            if (_placement.trDetached) return Boxed(_placement, box);
            var c = LocalCentre(box == BoxArabic ? _frame : _trFrame);
            return new CaptionPlacement
            {
                centerX = Mathf.Clamp01((c.x - _canvas.x) / _canvas.width),
                centerY = Mathf.Clamp01((c.y - _canvas.y) / _canvas.height),
                width = _placement.width, scale = _placement.scale
            };
        }

        /// <summary>
        /// Changes one box and returns the new placement for the host to store (null: nothing to change).
        /// A width change keeps the box's top line still: the centre is corrected after layout and handed
        /// to <paramref name="adjusted"/> so the host can store the corrected placement too.
        /// </summary>
        public CaptionPlacement Change(int box, Action<CaptionPlacement> change, Action<CaptionPlacement> adjusted = null)
        {
            if (_pointer != -1 || !Has(box)) return null;
            MakeIndependent();
            var b = Boxed(_placement, box);
            float widthBefore = b.width;
            change(b);
            if (!Mathf.Approximately(widthBefore, b.width))
            {
                ArmAnchor(box);
                _anchorUntil = Time.realtimeSinceStartup + 0.5f;
                _anchorStore = adjusted;
            }
            Unbox(_placement, b, box);
            _lastBox = box;
            _key = string.Empty;
            Relayout();
            PlacementChanged?.Invoke(_placement);
            return Copy(_placement);
        }

        private void ApplyPosition()
        {
            if (_placement.trDetached)
            {
                _frame.style.left = _canvas.x + _placement.centerX * _canvas.width;
                _frame.style.top = _canvas.y + _placement.centerY * _canvas.height;
                _trFrame.style.left = _canvas.x + _placement.trX * _canvas.width;
                _trFrame.style.top = _canvas.y + _placement.trY * _canvas.height;
            }
            else AutoStack();
            // The bar follows only the user's own drag: captions changing while playing never move it.
            if (_pointer != -1) PlaceApplyBar();
            PlaceSizeBar();
        }

        private static float HeightOf(VisualElement e) => float.IsNaN(e.layout.height) ? 0f : e.layout.height;

        private VisualElement FrameOf(int box) => box == BoxTranslation ? _trFrame : _frame;

        /// <summary>Remembers where the box's top edge is now (call before its width changes).</summary>
        private void ArmAnchor(int box)
        {
            var frame = FrameOf(box);
            float h = HeightOf(frame);
            if (h <= 0f || _canvas.height <= 0f) { _anchorBox = -1; return; }
            var b = Boxed(_placement, box);
            _anchorBox = box;
            _anchorTop = _canvas.y + b.centerY * _canvas.height - h * 0.5f;
        }

        private bool AnchorArmed => _anchorBox >= 0
            && ((_grab == Grab.Side && _pointer != -1) || Time.realtimeSinceStartup < _anchorUntil);

        /// <summary>After a width change is laid out: moves the centre so the top edge is where it was.</summary>
        private void KeepAnchoredTop()
        {
            // Stacked pair (translation shown, not yet detached) never gets here: a width change detaches it first.
            if (!AnchorArmed || _placement == null || _canvas.height <= 0f) return;
            if (!_placement.trDetached && _trFrame.style.display == DisplayStyle.Flex) return;
            float h = HeightOf(FrameOf(_anchorBox));
            if (h <= 0f) return;
            var b = Boxed(_placement, _anchorBox);
            float centerY = Mathf.Clamp01((_anchorTop + h * 0.5f - _canvas.y) / _canvas.height);
            if (Mathf.Abs(centerY - b.centerY) * _canvas.height < 0.5f) return;
            b.centerY = centerY;
            Unbox(_placement, b, _anchorBox);
            ApplyPosition();
            PlacementChanged?.Invoke(_placement);
            if (_pointer == -1) _anchorStore?.Invoke(Copy(_placement));
        }

        /// <summary>
        /// Both boxes stacked as the single frame used to be: the pair is centred on the placement,
        /// the translation under (or above) the Arabic. Only until the user moves or resizes one.
        /// </summary>
        private void AutoStack()
        {
            if (_placement == null || _placement.trDetached || _canvas.width <= 0f) return;
            bool tr = _trFrame.style.display == DisplayStyle.Flex;
            float cx = _canvas.x + _placement.centerX * _canvas.width;
            float cy = _canvas.y + _placement.centerY * _canvas.height;
            float arH = HeightOf(_frame), trH = tr ? HeightOf(_trFrame) : 0f, gap = tr ? _trGap : 0f;
            float top = cy - (arH + gap + trH) * 0.5f;
            float arTop = _trAbove && tr ? top + trH + gap : top;
            float trTop = _trAbove ? top : top + arH + gap;
            _frame.style.left = cx; _frame.style.top = arTop + arH * 0.5f;
            _trFrame.style.left = cx; _trFrame.style.top = trTop + trH * 0.5f;
        }

        private void ApplySelection()
        {
            _frame.EnableInClassList("mc-selected", _sel == BoxArabic && _editable);
            _trFrame.EnableInClassList("mc-selected", _sel == BoxTranslation && _editable);
            bool bar = _sel >= 0 && _editable && _frame.style.display == DisplayStyle.Flex;
            _sizeBar.style.display = bar ? DisplayStyle.Flex : DisplayStyle.None;
            if (bar)
            {
                _sizeBar.BringToFront();
                PlaceSizeBar();
                _sizeBar.schedule.Execute(PlaceSizeBar).StartingIn(16); // sizes are known after layout
            }
        }

        /// <summary>Under the selected box (above it when there is no room), centred, inside the preview.</summary>
        private void PlaceSizeBar()
        {
            if (_sizeBar.style.display != DisplayStyle.Flex || _sel < 0) return;
            var frame = _sel == BoxTranslation ? _trFrame : _frame;
            float bw = _sizeBar.layout.width > 0f ? _sizeBar.layout.width : 96f;
            float bh = _sizeBar.layout.height > 0f ? _sizeBar.layout.height : 36f;
            var c = LocalCentre(frame);
            float h = HeightOf(frame);
            float top = c.y + h * 0.5f + 30f;                       // clear of the corner handles
            if (top + bh > contentRect.height - 4f) top = c.y - h * 0.5f - 30f - bh;
            _sizeBar.style.left = Mathf.Clamp(c.x - bw * 0.5f, 4f, Mathf.Max(4f, contentRect.width - bw - 4f));
            _sizeBar.style.top = Mathf.Max(4f, top);
        }

        /// <summary>One A-/A+ tap: scales the selected box and commits like a finished resize.</summary>
        private void StepScale(float factor)
        {
            if (!_editable || _sel < 0 || _pointer != -1) return;
            var before = Copy(_placement);
            MakeIndependent();
            var box = Boxed(_placement, _sel);
            box.scale = Mathf.Clamp(box.scale * factor, 0.4f, 3f);
            Unbox(_placement, box, _sel);
            _lastBox = _sel;
            _key = string.Empty;
            Relayout();
            PlacementChanged?.Invoke(_placement);
            if (!Same(before, _placement)) PlacementCommitted?.Invoke(before, _placement);
            PlaceSizeBar();
        }

        // ---- gestures ----
        /// <summary>
        /// Which pointer ids are really down (the editor's root tracking). A gesture whose finger is gone
        /// (an Up that never arrived) is ended instead of blocking the frame and freezing the preview
        /// captions (the feeder skips updates while <see cref="Gesturing"/>).
        /// </summary>
        public Func<int, bool> FingerAlive;

        /// <summary>Per frame: ends a gesture whose finger is no longer down.</summary>
        public void EndIfFingerGone()
        {
            if (_pointer != -1 && FingerAlive != null && !FingerAlive(_pointer)) Finish(true);
        }

        /// <summary>One box's centre/width/scale as a plain placement (the Arabic box or the translation box).</summary>
        private static CaptionPlacement Boxed(CaptionPlacement p, int box) => box == BoxArabic
            ? new CaptionPlacement { centerX = p.centerX, centerY = p.centerY, width = p.width, scale = p.scale }
            : new CaptionPlacement { centerX = p.trX, centerY = p.trY, width = p.trWidth, scale = p.trScale };

        private static void Unbox(CaptionPlacement p, CaptionPlacement b, int box)
        {
            if (box == BoxArabic) { p.centerX = b.centerX; p.centerY = b.centerY; p.width = b.width; p.scale = b.scale; }
            else { p.trX = b.centerX; p.trY = b.centerY; p.trWidth = b.width; p.trScale = b.scale; }
        }

        private Vector2 LocalCentre(VisualElement e) => this.WorldToLocal(e.worldBound.center);

        /// <summary>
        /// The first move or resize of either box: the stacked pair becomes two independent boxes where
        /// they stand now, so nothing jumps and later gestures move only the box they hold.
        /// </summary>
        private void MakeIndependent()
        {
            if (_placement.trDetached || _trFrame.style.display != DisplayStyle.Flex) return;
            Vector2 tr = LocalCentre(_trFrame), ar = LocalCentre(_frame);
            _placement.trX = Mathf.Clamp01((tr.x - _canvas.x) / _canvas.width);
            _placement.trY = Mathf.Clamp01((tr.y - _canvas.y) / _canvas.height);
            _placement.trWidth = _placement.width;
            _placement.trScale = _placement.scale;
            _placement.centerX = Mathf.Clamp01((ar.x - _canvas.x) / _canvas.width);
            _placement.centerY = Mathf.Clamp01((ar.y - _canvas.y) / _canvas.height);
            _placement.trDetached = true;
            _styleKey = string.Empty;
            _key = string.Empty;
            Relayout();
        }

        private void OnDown(PointerDownEvent e)
        {
            EndIfFingerGone();
            if (_pointer != -1 || !_editable) return;
            var frame = (VisualElement)e.currentTarget;
            _pointer = e.pointerId;
            _captured = frame;
            frame.CapturePointer(e.pointerId);
            _before = Copy(_placement);
            _base = Copy(_placement);
            _startPointer = this.WorldToLocal(e.position);
            _travel = 0f;
            _grab = Grab.Move;
            _detachPending = false;
            _target = frame == _trFrame ? BoxTranslation : BoxArabic;
            _lastBox = _target;
            if (e.target is VisualElement t && t.userData is int idx && _sel == _target)
            {
                _handleIndex = idx;
                _grab = idx < 4 ? Grab.Corner : Grab.Side;
                MakeIndependent();
                if (_grab == Grab.Side) ArmAnchor(_target);
                _base = Copy(_placement);
                var b = Boxed(_placement, _target);
                var centre = new Vector2(_canvas.x + b.centerX * _canvas.width, _canvas.y + b.centerY * _canvas.height);
                _startDistance = Mathf.Max(1f, Vector2.Distance(_startPointer, centre));
            }
            else
            {
                _detachPending = !_placement.trDetached; // a real move splits the pair
                if (_sel != _target)
                {
                    _sel = _target;
                    ApplySelection();
                }
            }
            e.StopPropagation();
        }

        private void OnMove(PointerMoveEvent e)
        {
            if (e.pointerId != _pointer) return;
            Vector2 p = this.WorldToLocal(e.position);
            _travel = Mathf.Max(_travel, Vector2.Distance(p, _startPointer));
            if (_detachPending && _grab == Grab.Move && _travel >= GenuineMove)
            {
                _detachPending = false;
                MakeIndependent();
                _base = Copy(_placement);
                _startPointer = p;
            }
            var cur = Boxed(_placement, _target);
            var bas = Boxed(_base, _target);
            if (_grab == Grab.Move)
            {
                var d = p - _startPointer;
                cur.centerX = Mathf.Clamp01(bas.centerX + d.x / _canvas.width);
                cur.centerY = Mathf.Clamp01(bas.centerY + d.y / _canvas.height);
                Unbox(_placement, cur, _target);
                ApplyPosition();
            }
            else if (_grab == Grab.Corner)
            {
                var centre = new Vector2(_canvas.x + cur.centerX * _canvas.width, _canvas.y + cur.centerY * _canvas.height);
                // Softened ratio: a few px of finger on a tiny box no longer jump the size.
                float ratio = (Vector2.Distance(p, centre) + SoftPx) / (_startDistance + SoftPx);
                cur.scale = Mathf.Clamp(bas.scale * ratio, 0.4f, 3f);
                Unbox(_placement, cur, _target);
                _key = string.Empty;
                Relayout();
            }
            else if (_grab == Grab.Side)
            {
                float sign = _handleIndex == 4 ? -1f : 1f;
                float dx = (p.x - _startPointer.x) * sign;
                cur.width = Mathf.Clamp(bas.width + 2f * dx / _canvas.width, MinBoxWidth, 1f);
                Unbox(_placement, cur, _target);
                _key = string.Empty;
                Relayout();
            }
            PlacementChanged?.Invoke(_placement);
            e.StopPropagation();
        }

        private void OnUp(PointerUpEvent e)
        {
            if (e.pointerId != _pointer) return;
            bool tapped = _grab == Grab.Move && Vector2.Distance(this.WorldToLocal(e.position), _startPointer) < 4f;
            Finish(true, tapped);
            e.StopPropagation();
        }

        private void Finish(bool commit, bool tapped = false)
        {
            if (_pointer == -1) return;
            int id = _pointer;
            _pointer = -1;
            if (_captured != null && _captured.HasPointerCapture(id)) _captured.ReleasePointer(id);
            _captured = null;
            var before = _before;
            _grab = Grab.None;
            _anchorBox = -1;
            _detachPending = false;
            if (commit && before != null && _travel < GenuineMove && !Same(before, _placement))
            {
                // A shaky tap is not a move: put it back, no commit, no "apply to all" offer.
                Revert(before);
            }
            else if (commit && before != null && !Same(before, _placement))
                PlacementCommitted?.Invoke(before, _placement);
            else if (!commit && before != null)
                Revert(before);
            _before = null;
            _base = null;
        }

        private void Revert(CaptionPlacement before)
        {
            CopyInto(before, _placement);
            _styleKey = string.Empty;
            _key = string.Empty;
            Relayout();
        }

        public static bool SamePlacement(CaptionPlacement a, CaptionPlacement b) => Same(a, b);

        private static bool Same(CaptionPlacement a, CaptionPlacement b) =>
            Mathf.Approximately(a.centerX, b.centerX) && Mathf.Approximately(a.centerY, b.centerY)
            && Mathf.Approximately(a.scale, b.scale) && Mathf.Approximately(a.width, b.width)
            && a.trDetached == b.trDetached
            && Mathf.Approximately(a.trX, b.trX) && Mathf.Approximately(a.trY, b.trY)
            && Mathf.Approximately(a.trScale, b.trScale) && Mathf.Approximately(a.trWidth, b.trWidth);

        private static CaptionPlacement Copy(CaptionPlacement p) => p.Clone();

        private static void CopyInto(CaptionPlacement from, CaptionPlacement to)
        {
            to.centerX = from.centerX; to.centerY = from.centerY; to.scale = from.scale; to.width = from.width;
            to.trDetached = from.trDetached; to.trX = from.trX; to.trY = from.trY;
            to.trScale = from.trScale; to.trWidth = from.trWidth;
        }
    }
}
