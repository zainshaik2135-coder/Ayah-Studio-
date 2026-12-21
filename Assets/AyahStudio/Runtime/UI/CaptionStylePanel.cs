using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.UI
{
    /// <summary>
    /// The captions screen's Style tab. Controls are generated from <see cref="CaptionStyleSchema"/>:
    /// target (Arabic / Translation), a visible scope switch (All captions / This caption), then one
    /// collapsible group per schema group. Edits are undoable (one step per burst on the same setting)
    /// and saved at once; the preview restyles through <see cref="CaptionStyles.Version"/>.
    /// </summary>
    public sealed class CaptionStylePanel
    {
        public VisualElement Root { get; }

        private readonly Func<ProjectDocument> _doc;
        private readonly Func<ManualCaption> _current;
        private readonly Action _markUndo;
        private readonly Action _edited;
        private readonly Func<VisualElement> _modalRoot;

        private CaptionTarget _target = CaptionTarget.Arabic;
        private StyleScope _scope = StyleScope.AllCaptions;
        private string _captionId;
        private int _builtVersion = -1;
        private readonly VisualElement _body;
        private readonly Button _arTab, _trTab, _allScope, _oneScope;
        private readonly ScrollView _scroll;
        private static readonly HashSet<string> OpenGroups = new HashSet<string> { "Arabic/Text", "Translation/Text" };
        private string _burstKey;
        private float _burstTime;
        private bool _writing;
        private readonly Func<CaptionOverlay> _overlay;
        private readonly Action<CaptionPlacement, bool, bool> _place; // placement, all captions, take an undo point
        private readonly Action _pickScript;
        private readonly Func<string> _scriptName;
        private Slider _vertical, _horizontal, _width;
        private Label _verticalValue, _horizontalValue, _widthValue;

        public static readonly string[] Swatches =
        {
            "#FFFFFF", "#000000", "#F4E4BC", "#FFD27A", "#FACC15", "#65A887", "#39FF88", "#60A5FA", "#F87171", "#A78BFA", "#9CA3AF"
        };

        public CaptionStylePanel(Func<ProjectDocument> doc, Func<ManualCaption> current, Action markUndo, Action edited,
            Func<VisualElement> modalRoot, Func<CaptionOverlay> overlay, Action<CaptionPlacement, bool, bool> place,
            Action pickScript, Func<string> scriptName)
        {
            _overlay = overlay; _place = place; _pickScript = pickScript; _scriptName = scriptName;
            _doc = doc; _current = current; _markUndo = markUndo; _edited = edited; _modalRoot = modalRoot;
            Root = UIKit.Element("CaptionStyle", "st-root");

            var tabs = UIKit.Element("StTargets", "st-targets", Root);
            _arTab = TabButton(tabs, "StArabic", "Arabic", () => { _target = CaptionTarget.Arabic; Rebuild(); });
            _trTab = TabButton(tabs, "StTranslation", "Translation", () => { _target = CaptionTarget.Translation; Rebuild(); });

            _scroll = UIKit.Scroll("StScroll", "st-scroll");
            Root.Add(_scroll);
            _body = UIKit.Element("StBody", "st-body", _scroll);

            // Bottom bar (never scrolls): reset on the left, who the edits apply to on the right.
            var bar = UIKit.Element("StBar", "st-bar", Root);
            bar.Add(UIKit.Button("Reset", ResetTarget, "st-reset-link"));
            UIKit.Element("Spacer", "mc-spacer", bar);
            var seg = UIKit.Element("StScopeSeg", "st-seg st-scope-seg", bar);
            _allScope = SegButton(seg, "StAll", "All captions", () => { _scope = StyleScope.AllCaptions; Rebuild(); });
            _oneScope = SegButton(seg, "StOne", "This one", () =>
            {
                if (_current() == null) return;
                _scope = StyleScope.ThisCaption;
                Rebuild();
            });
            Rebuild();
        }

        /// <summary>Per frame while shown: follows the caption under the playhead / selected, and undo.</summary>
        public void Tick()
        {
            var c = _current();
            string id = c?.id;
            if (id != _captionId || (CaptionStyles.Version != _builtVersion && !_writing)) Rebuild();
            SyncBox();
        }

        public void Refresh() => Rebuild();

        /// <summary>Who the edits reach (also set by a tap on the small caption timeline).</summary>
        public StyleScope Scope
        {
            get => _scope;
            set { if (_scope != value) { _scope = value; Rebuild(); } }
        }

        // ---------------------------------------------------------------- build
        private void Rebuild()
        {
            var doc = _doc();
            var caption = _current();
            _captionId = caption?.id;
            _builtVersion = CaptionStyles.Version;
            if (caption == null && _scope == StyleScope.ThisCaption) _scope = StyleScope.AllCaptions;
            _arTab.EnableInClassList("st-tab-on", _target == CaptionTarget.Arabic);
            _trTab.EnableInClassList("st-tab-on", _target == CaptionTarget.Translation);
            _allScope.EnableInClassList("st-seg-on", _scope == StyleScope.AllCaptions);
            _oneScope.EnableInClassList("st-seg-on", _scope == StyleScope.ThisCaption);
            _oneScope.EnableInClassList("unavailable", caption == null);

            float scroll = _scroll.scrollOffset.y;
            _body.Clear();
            _width = _vertical = _horizontal = null;
            var resolved = CaptionStyles.Resolve(doc, _scope == StyleScope.ThisCaption ? caption : null, _target);

            if (_target == CaptionTarget.Translation) BuildTranslationChoice(doc, caption);
            else BuildScriptChoice();
            if (_target == CaptionTarget.Translation && CaptionStyles.Look(doc).translationId <= 0) return;
            // The two settings people reach for first, always visible; everything else is under "More options".
            var essentials = UIKit.Element("StEssentials", "st-group st-essentials", _body);
            BuildField(doc, caption, CaptionStyleSchema.Find(CaptionStyleSchema.Size), resolved, essentials, compact: true);
            _vertical = BoxSlider(essentials, "StVertical", "Vertical position", 0f, 100f, out _verticalValue,
                v => ChangeBox("vertical", b => b.centerY = v / 100f));
            _horizontal = BoxSlider(essentials, "StHorizontal", "Horizontal position", 0f, 100f, out _horizontalValue,
                v => ChangeBox("horizontal", b => b.centerX = v / 100f));
            _width = BoxSlider(essentials, "StWidth", "Width", CaptionOverlay.MinBoxWidth * 100f, 100f, out _widthValue,
                v => ChangeBox("width", b => b.width = v / 100f));
            BuildField(doc, caption, CaptionStyleSchema.Find(CaptionStyleSchema.Color), resolved, essentials, compact: true);
            SyncBox();
            var more = UIKit.Element("StMore", "st-more", _body);
            UIKit.Text("More options", "st-more-text", more);
            var chevron = UIKit.Icon("next");
            chevron.AddToClassList("st-chevron");
            if (MoreOpen) chevron.AddToClassList("mc-down");
            more.Add(chevron);
            Tap(more, () => { MoreOpen = !MoreOpen; Rebuild(); });
            if (MoreOpen)
            {
                foreach (string group in CaptionStyleSchema.Groups)
                {
                    var fields = new List<StyleField>();
                    foreach (var f in CaptionStyleSchema.InGroup(group, _target))
                        if (!IsEssential(f)) fields.Add(f);
                    if (fields.Count == 0) continue;
                    BuildGroup(doc, caption, group, fields, resolved);
                }
            }
            if (_scope == StyleScope.ThisCaption && caption != null)
            {
                var row = UIKit.Element("StApplyAll", "st-actions", _body);
                row.Add(UIKit.Button("Use this look for all captions", () =>
                {
                    Edit("apply-all", () => CaptionStyles.ApplyCaptionToAll(doc, caption));
                    _scope = StyleScope.AllCaptions;
                    Rebuild();
                }, "st-pill"));
            }
            _scroll.schedule.Execute(() => _scroll.scrollOffset = new Vector2(0, scroll));
        }

        private static bool MoreOpen;
        private static bool IsEssential(StyleField f) => f.Key == CaptionStyleSchema.Size || f.Key == CaptionStyleSchema.Color;
        private static readonly string[] CompactSwatches = { "#FFFFFF", "#F4E4BC", "#FFD27A", "#65A887", "#60A5FA", "#F87171" };

        /// <summary>Puts every setting of the chosen box back to its default (for the chosen scope).</summary>
        private void ResetTarget()
        {
            var doc = _doc();
            var caption = _current();
            Edit("reset-all", () =>
            {
                foreach (string group in CaptionStyleSchema.Groups)
                    CaptionStyles.ResetGroup(doc, caption, _target, group, _scope);
            });
            Rebuild();
        }

        // ---------------------------------------------------------------- box: script, position, width
        private int Box => _target == CaptionTarget.Arabic ? CaptionOverlay.ArabicBox : CaptionOverlay.TranslationBox;

        private void BuildScriptChoice()
        {
            var row = UIKit.Element("StScriptPick", "st-group st-pick", _body);
            var names = UIKit.Element("Names", "mc-list-names", row);
            UIKit.Text("Quran script / font", "st-label", names);
            UIKit.Text(_scriptName(), "mc-list-sub", names);
            row.Add(UIKit.Button("Change", _pickScript, "st-pill"));
        }

        private static Slider BoxSlider(VisualElement parent, string name, string label, float min, float max,
            out Label value, Action<float> changed)
        {
            var row = UIKit.Element(name, "st-row", parent);
            var labels = UIKit.Element("Labels", "st-labels", row);
            UIKit.Text(label, "st-label", labels);
            value = UIKit.Text(string.Empty, "st-value", labels);
            var slider = new Slider(min, max) { name = "Slider" };
            slider.AddToClassList("st-slider");
            slider.RegisterValueChangedCallback(e => changed(e.newValue));
            row.Add(slider);
            return slider;
        }

        /// <summary>Position and size go to the same scope as the style settings (All captions / This one).</summary>
        private void ChangeBox(string burstKey, Action<CaptionPlacement> change)
        {
            bool all = _scope == StyleScope.AllCaptions;
            // A width change keeps the top line still: the corrected centre arrives after layout and joins
            // this same undo step.
            var next = _overlay().Change(Box, change, adjusted => { _place(adjusted, all, false); SyncBox(); });
            if (next == null) return;
            float now = Time.realtimeSinceStartup;
            string key = _target + "/" + _scope + "/box/" + burstKey;
            bool undo = key != _burstKey || now - _burstTime > 1.5f;
            _burstKey = key;
            _burstTime = now;
            _place(next, _scope == StyleScope.AllCaptions, undo);
            SyncBox();
        }

        /// <summary>Keeps the sliders equal to the preview (the text can be dragged there too).</summary>
        private void SyncBox()
        {
            if (_width == null) return;
            var overlay = _overlay();
            bool has = overlay.Has(Box);
            _vertical.SetEnabled(has);
            _horizontal.SetEnabled(has);
            _width.SetEnabled(has);
            if (!has) return;
            var box = overlay.BoxState(Box);
            Sync(_vertical, _verticalValue, box.centerY);
            Sync(_horizontal, _horizontalValue, box.centerX);
            Sync(_width, _widthValue, box.width);
        }

        private static void Sync(Slider slider, Label value, float fraction)
        {
            slider.SetValueWithoutNotify(fraction * 100f);
            string text = Mathf.RoundToInt(fraction * 100f) + "%";
            if (value.text != text) value.text = text;
        }

        private static string Describe(ManualCaption c)
        {
            if (c == null) return "one caption";
            if (c.kind == ManualCaptionKind.Phrase) return c.phraseKey == ManualCaption.PhraseBismillah ? "this Bismillah" : "this A'udhu";
            return c.startWord == c.endWord
                ? string.Format("caption {0}:{1}, word {2}", c.surah, c.ayah, c.startWord + 1)
                : string.Format("caption {0}:{1}, words {2}-{3}", c.surah, c.ayah, c.startWord + 1, c.endWord + 1);
        }

        private void BuildGroup(ProjectDocument doc, ManualCaption caption, string group, List<StyleField> fields, ResolvedStyle resolved)
        {
            string groupKey = _target + "/" + group;
            bool open = OpenGroups.Contains(groupKey);
            var box = UIKit.Element("StGroup_" + group, "st-group", _body);
            var head = UIKit.Element("Head", "st-group-head", box);
            var title = UIKit.Text(group, "st-group-title", head);
            // A group led by an on/off setting shows its state on the closed header.
            var lead = fields[0];
            if (lead.Kind == StyleFieldKind.Toggle && group != CaptionStyleSchema.GroupText && group != CaptionStyleSchema.GroupLayout)
                UIKit.Text(resolved.On(lead.Key) ? "On" : "Off", "st-group-state" + (resolved.On(lead.Key) ? " st-on" : ""), head);
            UIKit.Element("Spacer", "mc-spacer", head);
            var reset = UIKit.Button("Reset", () =>
            {
                Edit("reset/" + group, () => CaptionStyles.ResetGroup(doc, caption, _target, group, _scope));
                Rebuild();
            }, "st-pill st-reset");
            reset.RegisterCallback<PointerDownEvent>(e => e.StopPropagation());
            head.Add(reset);
            var chevron = UIKit.Icon("next");
            chevron.AddToClassList("st-chevron");
            if (open) chevron.AddToClassList("mc-down");
            head.Add(chevron);
            Tap(head, () =>
            {
                if (!OpenGroups.Remove(groupKey)) OpenGroups.Add(groupKey);
                Rebuild();
            });
            if (!open) return;
            var content = UIKit.Element("Fields", "st-fields", box);
            foreach (var f in fields)
            {
                if (f.ShownWhen != null && !resolved.On(f.ShownWhen)) continue;
                BuildField(doc, caption, f, resolved, content);
            }
        }

        private void BuildField(ProjectDocument doc, ManualCaption caption, StyleField f, ResolvedStyle resolved, VisualElement parent, bool compact = false)
        {
            var row = UIKit.Element("St_" + f.Key, "st-row st-row-" + f.Kind.ToString().ToLowerInvariant(), parent);
            var labels = UIKit.Element("Labels", "st-labels", row);
            UIKit.Text(f.Label, "st-label", labels);
            if (_scope == StyleScope.ThisCaption && CaptionStyles.HasOwn(caption, _target, f.Key))
                UIKit.Text("own", "st-own", labels);
            string value = resolved.Raw(f.Key);
            switch (f.Kind)
            {
                case StyleFieldKind.Number:
                {
                    var valueLabel = UIKit.Text(NumberText(f, value), "st-value", labels);
                    float.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out float n);
                    var slider = new Slider(f.Min, f.Max) { name = "Slider", value = n };
                    slider.AddToClassList("st-slider");
                    slider.RegisterValueChangedCallback(e =>
                    {
                        float v = Mathf.Round(e.newValue / f.Step) * f.Step;
                        string text = CaptionStyleSchema.Format(v);
                        valueLabel.text = NumberText(f, text);
                        Write(doc, caption, f.Key, text, rebuild: false);
                    });
                    row.Add(slider);
                    break;
                }
                case StyleFieldKind.Toggle:
                {
                    var toggle = new Toggle { name = "Toggle", value = value == "1" };
                    toggle.AddToClassList("st-toggle");
                    toggle.RegisterValueChangedCallback(e => Write(doc, caption, f.Key, e.newValue ? "1" : "0", rebuild: true));
                    labels.Add(toggle);
                    break;
                }
                case StyleFieldKind.Color:
                {
                    // Any colour: square + hue bar + hex. A drag is one undo step (the burst in Edit).
                    var picker = new ColourPicker(value);
                    picker.Changed += hex => Write(doc, caption, f.Key, hex, rebuild: false);
                    row.Add(picker);
                    break;
                }
                default:
                {
                    var seg = UIKit.Element("Options", "st-seg st-options", row);
                    foreach (string option in f.Options)
                    {
                        string pick = option;
                        var b = SegButton(seg, "Opt_" + option, option, () => Write(doc, caption, f.Key, pick, rebuild: true));
                        b.EnableInClassList("st-seg-on", option == value);
                    }
                    break;
                }
            }
        }

        private static string NumberText(StyleField f, string value) => value + f.Unit;

        // ---------------------------------------------------------------- translation
        private void BuildTranslationChoice(ProjectDocument doc, ManualCaption caption)
        {
            var look = CaptionStyles.Look(doc);
            var info = look.translationId > 0 ? QuranText.Translations.Find(look.translationId) : null;
            var row = UIKit.Element("StTranslationPick", "st-group st-pick", _body);
            var names = UIKit.Element("Names", "mc-list-names", row);
            UIKit.Text("Translation", "st-label", names);
            UIKit.Text(info == null ? "None" : Title(info), "mc-list-sub", names);
            var change = UIKit.Button(info == null ? "Choose" : "Change", ShowTranslationPicker, "st-pill");
            row.Add(change);
            if (info == null || caption == null || _scope != StyleScope.ThisCaption) return;
            // This caption's own wording (e.g. the user's split of a long ayah's translation).
            var own = UIKit.Element("StOwnText", "st-group", _body);
            UIKit.Text("This caption's translation", "st-label", own);
            var field = new TextField { name = "OwnTranslation", multiline = true, isDelayed = true };
            field.AddToClassList("st-own-text");
            field.value = QuranText.TranslationFor(caption, info.id);
            field.RegisterValueChangedCallback(e =>
            {
                Edit("own-text", () => CaptionStyles.SetOwnTranslation(caption, e.newValue));
            });
            own.Add(field);
            if (!string.IsNullOrEmpty(caption.translationText))
            {
                own.Add(UIKit.Button("Back to " + info.name, () =>
                {
                    Edit("own-text", () => CaptionStyles.SetOwnTranslation(caption, null));
                    Rebuild();
                }, "st-pill"));
            }
        }

        private static string Title(TranslationInfo t) =>
            Cap(t.language) + " - " + t.name + (string.IsNullOrEmpty(t.author) || t.author == t.name ? "" : " (" + t.author + ")");

        private static string Cap(string s) => string.IsNullOrEmpty(s) ? s : char.ToUpperInvariant(s[0]) + s.Substring(1);

        private void ShowTranslationPicker()
        {
            var doc = _doc();
            var all = QuranText.Translations.All;
            var modal = new UIKit.Modal(_modalRoot(), "Translation");
            if (all.Count == 0)
            {
                UIKit.Text(QuranText.Translations.Problem.Length > 0 ? QuranText.Translations.Problem : "No translations are bundled.",
                    "body muted modal-description", modal.Content);
                return;
            }
            var rows = new List<(VisualElement row, string key)>();
            int current = CaptionStyles.Look(doc).translationId;
            void Pick(int id)
            {
                modal.Close();
                Edit("translation", () => CaptionStyles.SetTranslation(doc, id));
                Rebuild();
            }
            var none = UIKit.Element("Tr_None", "mc-list-row", modal.Content);
            if (current <= 0) none.AddToClassList("mc-list-current");
            UIKit.Text("None", "mc-list-name", UIKit.Element("Names", "mc-list-names", none));
            Tap(none, () => Pick(0));
            string language = null;
            VisualElement currentRow = null;
            foreach (var t in all)
            {
                if (t.language != language)
                {
                    language = t.language;
                    var head = UIKit.Text(Cap(language), "st-lang-head", modal.Content);
                    rows.Add((head, language));
                }
                var row = UIKit.Element("Tr_" + t.id, "mc-list-row", modal.Content);
                if (t.id == current) { row.AddToClassList("mc-list-current"); currentRow = row; }
                var names = UIKit.Element("Names", "mc-list-names", row);
                UIKit.Text(t.name, "mc-list-name", names);
                if (!string.IsNullOrEmpty(t.author) && t.author != t.name) UIKit.Text(t.author, "mc-list-sub", names);
                int id = t.id;
                Tap(row, () => Pick(id));
                rows.Add((row, (t.language + " " + t.name + " " + t.author).ToLowerInvariant()));
            }
            var search = new TextField { name = "TranslationSearch" };
            search.AddToClassList("mc-search");
            search.textEdition.placeholder = "Search language or translator";
            search.textEdition.hidePlaceholderOnFocus = true;
            search.RegisterValueChangedCallback(e =>
            {
                string q = (e.newValue ?? string.Empty).Trim().ToLowerInvariant();
                foreach (var (row, key) in rows)
                    row.style.display = q.Length == 0 || key.Contains(q) ? DisplayStyle.Flex : DisplayStyle.None;
            });
            var scroll = modal.Content.GetFirstAncestorOfType<ScrollView>();
            if (scroll?.parent != null) scroll.parent.Insert(scroll.parent.IndexOf(scroll), search);
            if (currentRow != null) scroll?.schedule.Execute(() => scroll.ScrollTo(currentRow)).StartingIn(30);
        }

        // ---------------------------------------------------------------- edits
        private void Write(ProjectDocument doc, ManualCaption caption, string key, string value, bool rebuild)
        {
            Edit(key, () => CaptionStyles.Write(doc, _scope == StyleScope.ThisCaption ? caption : null, _target, key, value, _scope));
            if (rebuild) Rebuild();
        }

        /// <summary>One undo step per burst: repeated changes to the same setting within 1.5 s share it (slider drags).</summary>
        private void Edit(string burstKey, Action change)
        {
            float now = Time.realtimeSinceStartup;
            string key = _target + "/" + _scope + "/" + burstKey;
            if (key != _burstKey || now - _burstTime > 1.5f) _markUndo();
            _burstKey = key;
            _burstTime = now;
            _writing = true;
            try { change(); }
            finally { _writing = false; }
            _builtVersion = CaptionStyles.Version; // our own edit: no rebuild needed (keeps the slider under the finger)
            _edited();
        }

        private static Button TabButton(VisualElement parent, string name, string text, Action action)
        {
            var b = new Button(action) { name = name, text = text };
            b.AddToClassList("st-tab");
            parent.Add(b);
            return b;
        }

        private static Button SegButton(VisualElement parent, string name, string text, Action action)
        {
            var b = new Button(action) { name = name, text = text };
            b.AddToClassList("st-seg-btn");
            parent.Add(b);
            return b;
        }

        /// <summary>Reacts to a tap, not to a scroll that started on the element.</summary>
        private static void Tap(VisualElement el, Action action)
        {
            Vector2 down = Vector2.zero;
            el.RegisterCallback<PointerDownEvent>(e => down = e.position);
            el.RegisterCallback<PointerUpEvent>(e =>
            {
                if (((Vector2)e.position - down).magnitude > 10f) return;
                action();
            });
        }
    }
}
