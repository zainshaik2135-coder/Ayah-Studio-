using System;
using System.Globalization;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.UI
{
    /// <summary>
    /// A settings tab of the captions screen: scrolling settings over the Style tab's bottom bar (Reset, All captions |
    /// This one). Edits are undoable (one step per burst on the same setting), saved at once and drawn live by the preview.
    /// </summary>
    public abstract class CaptionSettingsPanel
    {
        public VisualElement Root { get; }

        /// <summary>Over <see cref="Body"/> in the same scroll; kept when the settings are rebuilt.</summary>
        protected readonly VisualElement Head;
        protected readonly VisualElement Body;
        private readonly Func<ProjectDocument> _doc;
        private readonly Func<ManualCaption> _current;
        private readonly Action _markUndo;
        private readonly Action _edited;
        private readonly ScrollView _scroll;
        private readonly Button _allScope, _oneScope;
        private readonly VisualElement _scopeSeg;
        private StyleScope _scope = StyleScope.AllCaptions;
        private string _captionId;
        private int _builtVersion = -1;
        private string _burstKey;
        private float _burstTime;
        private bool _writing;

        /// <param name="prefix">Names the panel's elements (tests and USS find them by it).</param>
        protected CaptionSettingsPanel(string name, string prefix, Func<ProjectDocument> doc, Func<ManualCaption> current,
            Action markUndo, Action edited)
        {
            _doc = doc; _current = current; _markUndo = markUndo; _edited = edited;
            Root = UIKit.Element(name, "st-root");
            _scroll = UIKit.Scroll(prefix + "Scroll", "st-scroll");
            Root.Add(_scroll);
            Head = UIKit.Element(prefix + "Head", "st-head", _scroll);
            Body = UIKit.Element(prefix + "Body", "st-body", _scroll);

            // Same bottom bar as the Style tab: reset on the left, who the edits apply to on the right.
            var bar = UIKit.Element(prefix + "Bar", "st-bar", Root);
            bar.Add(UIKit.Button("Reset", ResetAll, "st-reset-link"));
            UIKit.Element("Spacer", "mc-spacer", bar);
            var seg = UIKit.Element(prefix + "ScopeSeg", "st-seg st-scope-seg", bar);
            _scopeSeg = seg;
            _allScope = SegButton(seg, prefix + "All", "All captions", () => { _scope = StyleScope.AllCaptions; Rebuild(); });
            _oneScope = SegButton(seg, prefix + "One", "This one", () =>
            {
                if (_current() == null) return;
                _scope = StyleScope.ThisCaption;
                Rebuild();
            });
            Rebuild();
        }

        /// <summary>Fills <see cref="Body"/> from the document.</summary>
        protected abstract void Build(ProjectDocument doc);
        /// <summary>Puts this tab's settings back to their defaults for <see cref="Target"/>.</summary>
        protected abstract void Reset(ProjectDocument doc);

        /// <summary>Per frame while shown: follows undo/redo and the caption under the playhead / selected.</summary>
        public virtual void Tick()
        {
            string id = _current()?.id;
            if (id != _captionId || (OverlayRules.Version != _builtVersion && !_writing)) Rebuild();
        }

        /// <summary>Who the edits reach (also set by a tap on the small caption timeline).</summary>
        public StyleScope Scope
        {
            get => _scope;
            set { if (_scope != value) { _scope = value; Rebuild(); } }
        }

        /// <summary>The caption edits go to: null = every caption (the project level).</summary>
        protected ManualCaption Target => _scope == StyleScope.ThisCaption && !WholeProject ? _current() : null;

        /// <summary>These settings belong to the video, not to captions: no All captions | This one.</summary>
        protected virtual bool WholeProject => false;

        protected void Rebuild()
        {
            var caption = _current();
            _captionId = caption?.id;
            _builtVersion = OverlayRules.Version;
            if (caption == null && _scope == StyleScope.ThisCaption) _scope = StyleScope.AllCaptions;
            _allScope.EnableInClassList("st-seg-on", _scope == StyleScope.AllCaptions);
            _oneScope.EnableInClassList("st-seg-on", _scope == StyleScope.ThisCaption);
            _oneScope.EnableInClassList("unavailable", caption == null);

            _scopeSeg.style.display = WholeProject ? DisplayStyle.None : DisplayStyle.Flex;

            float scroll = _scroll.scrollOffset.y;
            Body.Clear();
            Build(_doc());
            _scroll.schedule.Execute(() => _scroll.scrollOffset = new Vector2(0, scroll));
        }

        /// <summary>Scrolls so that <paramref name="part"/> of the head is at the top (after a rebuild).</summary>
        protected void ScrollToTop(VisualElement part) => _scroll.schedule.Execute(() =>
        {
            float y = part.worldBound.y - _scroll.contentContainer.worldBound.y;
            if (y >= 0f) _scroll.scrollOffset = new Vector2(0, y);
        }).StartingIn(60);

        private void ResetAll()
        {
            var doc = _doc();
            Edit("reset", () => Reset(doc));
            Rebuild();
        }

        /// <summary>"Apply to": Arabic and Translation as two pills, either or both on (never neither).</summary>
        protected void BuildApplyTo(ProjectDocument doc, string type, string arabicKey, string translationKey, VisualElement parent,
            string videoKey = null)
        {
            var settings = OverlayRules.Resolve(doc, type, Target);
            var row = UIKit.Element("Ov_applyTo", "st-row st-row-choice", parent);
            var labels = UIKit.Element("Labels", "st-labels", row);
            UIKit.Text("Apply to", "st-label", labels);
            var seg = UIKit.Element("Options", "st-seg st-options", row);
            bool ar = settings.Raw(arabicKey) != "Off", tr = settings.Raw(translationKey) != "Off";
            bool video = videoKey != null && settings.Raw(videoKey) != "Off";
            if (videoKey != null) Pill("OvVideo", "Video", videoKey, video, ar || tr);
            void Pill(string name, string text, string key, bool on, bool other)
            {
                var b = SegButton(seg, name, text, () =>
                {
                    if (on && !other) return; // the last one on stays on
                    Edit(type + "/" + key, () => OverlayRules.Write(doc, type, key, on ? "Off" : "On", Target));
                    Rebuild();
                });
                b.EnableInClassList("st-seg-on", on);
            }
            Pill("OvArabic", "Arabic", arabicKey, ar, tr || video);
            Pill("OvTranslation", "Translation", translationKey, tr, ar || video);
        }

        protected static VisualElement Row(string name, string label, VisualElement parent, out VisualElement labels)
        {
            var row = UIKit.Element(name, "st-row", parent);
            labels = UIKit.Element("Labels", "st-labels", row);
            UIKit.Text(label, "st-label", labels);
            return row;
        }

        /// <summary>One setting on a slider.</summary>
        protected void BuildNumber(ProjectDocument doc, string type, StyleField f, string value, VisualElement row, VisualElement labels,
            Action changed = null)
        {
            var valueLabel = UIKit.Text(value + f.Unit, "st-value", labels);
            float.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out float n);
            var slider = new Slider(f.Min, f.Max) { name = "Slider", value = n };
            slider.AddToClassList("st-slider");
            slider.RegisterValueChangedCallback(e =>
            {
                string text = CaptionStyleSchema.Format(Mathf.Round(e.newValue / f.Step) * f.Step);
                valueLabel.text = text + f.Unit;
                Edit(type + "/" + f.Key, () => OverlayRules.Write(doc, type, f.Key, text, Target));
                changed?.Invoke();
            });
            row.Add(slider);
        }

        /// <summary>One setting as a wrapping row of pills.</summary>
        protected void BuildChoice(ProjectDocument doc, string type, StyleField f, string value, VisualElement row, Action picked = null)
        {
            var seg = UIKit.Element("Options", "st-seg st-options", row);
            foreach (string option in f.Options)
            {
                string pick = option;
                var b = SegButton(seg, "Opt_" + option, option, () =>
                {
                    Edit(type + "/" + f.Key, () => OverlayRules.Write(doc, type, f.Key, pick, Target));
                    Rebuild();
                    picked?.Invoke();
                });
                b.EnableInClassList("st-seg-on", option == value);
            }
        }

        /// <summary>One undo step per burst: repeated changes to the same setting within 1.5 s share it (slider drags).</summary>
        protected void Edit(string burstKey, Action change)
        {
            float now = Time.realtimeSinceStartup;
            string key = _scope + "/" + burstKey;
            if (key != _burstKey || now - _burstTime > 1.5f) _markUndo();
            _burstKey = key;
            _burstTime = now;
            _writing = true;
            try { change(); }
            finally { _writing = false; }
            _builtVersion = OverlayRules.Version; // our own edit: no rebuild (keeps the slider under the finger)
            _edited();
        }

        protected static Button SegButton(VisualElement parent, string name, string text, Action action)
        {
            var b = new Button(action) { name = name, text = text };
            b.AddToClassList("st-seg-btn");
            parent.Add(b);
            return b;
        }

        /// <summary>Reacts to a tap, not to a scroll that started on the element.</summary>
        protected static void Tap(VisualElement el, Action action)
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
