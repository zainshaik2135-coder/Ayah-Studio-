using System;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.UI
{
    /// <summary>
    /// The captions screen's Word by word tab: how each word appears, how the word being recited is highlighted, how
    /// words disappear; for the Arabic, the translation, or both. Each pick plays once on the paused preview.
    /// </summary>
    public sealed class WordPanel : CaptionSettingsPanel
    {
        private static int _side; // 0 appear, 1 highlight, 2 disappear
        private static readonly CaptionPart[] Parts = { CaptionPart.WordsIn, CaptionPart.WordsHighlight, CaptionPart.WordsOut };
        private static readonly string[] Keys = { CaptionWordEffects.Appear, CaptionWordEffects.Highlight, CaptionWordEffects.Leave };

        private readonly Action<CaptionPart> _show;
        private readonly Func<bool> _busy;
        private readonly Action _needTranslation;
        private readonly Button _arabic, _translation;
        private readonly Button[] _sides = new Button[3];
        private readonly TransitionTiles _effects, _highlights;

        private TransitionTiles Tiles => _side == 1 ? _highlights : _effects;

        /// <param name="busy">True while the video plays: the effect boxes stand still.</param>
        /// <param name="needTranslation">Translation was asked for while the project shows none.</param>
        public WordPanel(Func<ProjectDocument> doc, Func<ManualCaption> current, Action markUndo, Action edited,
            Action<CaptionPart> show, Func<bool> busy, Action needTranslation)
            : base("Words", "Wb", doc, current, markUndo, edited)
        {
            _show = show;
            _busy = busy;
            _needTranslation = needTranslation;

            var row = UIKit.Element("WbApplyTo", "wb-apply", Head);
            UIKit.Text("Apply to", "st-label", row);
            var seg = UIKit.Element("Options", "st-seg st-options wb-options", row);
            _arabic = SegButton(seg, "WbArabic", "Arabic", () => Switch(doc(), CaptionWordEffects.Arabic, CaptionWordEffects.Translation));
            _translation = SegButton(seg, "WbTranslation", "Translation", () => Switch(doc(), CaptionWordEffects.Translation, CaptionWordEffects.Arabic));

            var sides = UIKit.Element("WbSides", "st-targets", Head);
            string[] names = { "Appear", "Highlight", "Disappear" };
            for (int i = 0; i < 3; i++)
            {
                int side = i;
                var b = new Button(() => { _side = side; Rebuild(); Tiles.Reveal(); }) { name = "Wb" + names[i], text = names[i] };
                b.AddToClassList("st-tab");
                sides.Add(b);
                _sides[i] = b;
            }
            void Pick(string option)
            {
                string key = Keys[_side];
                Edit(CaptionWordEffects.Type + "/" + key, () => OverlayRules.Write(doc(), CaptionWordEffects.Type, key, option, Target));
                Rebuild();
                _show(Parts[_side]);
            }
            _effects = new TransitionTiles("WbEffects", CaptionTransitions.Effects, Pick);
            _highlights = new TransitionTiles("WbHighlights", CaptionWordEffects.Highlights, Pick);
            Head.Add(_effects);
            Head.Add(_highlights);
            Rebuild();
        }

        /// <summary>The tab opened: the chosen effect is in view.</summary>
        public void Opened() => Tiles.Reveal();

        public override void Tick()
        {
            base.Tick();
            Tiles.Tick(_busy());
        }

        // Either or both, never neither.
        private void Switch(ProjectDocument doc, string key, string otherKey)
        {
            var settings = OverlayRules.Resolve(doc, CaptionWordEffects.Type, Target);
            bool on = settings.Raw(key) != "Off";
            if (on && settings.Raw(otherKey) == "Off") return;
            if (!on && key == CaptionWordEffects.Translation && CaptionStyles.Look(doc).translationId <= 0)
            {
                _needTranslation();
                return;
            }
            Edit(CaptionWordEffects.Type + "/" + key, () => OverlayRules.Write(doc, CaptionWordEffects.Type, key, on ? "Off" : "On", Target));
            Rebuild();
            if (CaptionWordEffects.Resolve(doc, Target).Any) _show(Parts[_side]);
        }

        protected override void Build(ProjectDocument doc)
        {
            if (_highlights == null) return; // the base builds once before the boxes exist
            var settings = OverlayRules.Resolve(doc, CaptionWordEffects.Type, Target);
            _arabic.EnableInClassList("st-seg-on", settings.Raw(CaptionWordEffects.Arabic) != "Off");
            _translation.EnableInClassList("st-seg-on", settings.Raw(CaptionWordEffects.Translation) != "Off");
            for (int i = 0; i < 3; i++) _sides[i].EnableInClassList("st-tab-on", i == _side);
            _effects.style.display = _side == 1 ? DisplayStyle.None : DisplayStyle.Flex;
            _highlights.style.display = _side == 1 ? DisplayStyle.Flex : DisplayStyle.None;

            string effect = settings.Raw(Keys[_side]);
            Tiles.ShowWords(QuranText.Choice(doc.captionScript), effect, Sample(doc));
            if (effect == CaptionTransitions.None) return;

            var fields = UIKit.Element("Fields", "st-fields", Body);
            void Show() => _show(Parts[_side]);
            void Live()
            {
                Tiles.Sample = Sample(doc);
                Show();
            }
            if (_side == 1)
            {
                if (CaptionWordEffects.UsesColour(effect))
                {
                    var field = Field(CaptionWordEffects.Colour);
                    var picker = new ColourPicker(settings.Raw(field.Key));
                    picker.Changed += hex =>
                    {
                        Edit(CaptionWordEffects.Type + "/" + field.Key,
                            () => OverlayRules.Write(doc, CaptionWordEffects.Type, field.Key, hex, Target));
                        Tiles.Sample = Sample(doc);
                    };
                    Row("Wb_colour", field.Label, fields, out _).Add(picker);
                }
                Choice(doc, settings, "Wb_reach", CaptionWordEffects.Reach, fields, Show);
                if (settings.Raw(CaptionWordEffects.Arabic) != "Off") NumberSwitch(doc, settings, fields);
                return;
            }
            bool leaving = _side == 2;
            var time = Field(leaving ? CaptionWordEffects.LeaveTime : CaptionWordEffects.AppearTime);
            var timeRow = Row("Wb_time", time.Label, fields, out var labels);
            BuildNumber(doc, CaptionWordEffects.Type, time, settings.Raw(time.Key), timeRow, labels, Live);
            Choice(doc, settings, "Wb_when", leaving ? CaptionWordEffects.LeaveWhen : CaptionWordEffects.AppearWhen, fields, Show);
        }

        /// <summary>The shown part's settings alone, for the sample boxes (each box puts its own effect in).</summary>
        private Func<string, WordSpec> Sample(ProjectDocument doc)
        {
            var spec = CaptionWordEffects.Resolve(doc, Target);
            spec.Arabic = true;
            spec.Translation = false;
            spec.Appear = spec.Highlight = spec.Leave = CaptionTransitions.None;
            int side = _side;
            return option =>
            {
                var s = spec;
                if (side == 0) s.Appear = option;
                else if (side == 1) s.Highlight = option;
                else s.Leave = option;
                return s;
            };
        }

        private void Choice(ProjectDocument doc, ResolvedOverlay settings, string name, string key, VisualElement fields, Action show)
        {
            var f = Field(key);
            BuildChoice(doc, CaptionWordEffects.Type, f, settings.Raw(key), Row(name, f.Label, fields, out _), show);
        }

        /// <summary>Whether the ayah number is highlighted with the last word.</summary>
        private void NumberSwitch(ProjectDocument doc, ResolvedOverlay settings, VisualElement fields)
        {
            var field = Field(CaptionWordEffects.Number);
            Row("Wb_number", field.Label, fields, out var labels);
            var toggle = new Toggle { name = "Toggle", value = settings.Raw(field.Key) != "Off" };
            toggle.AddToClassList("st-toggle");
            toggle.RegisterValueChangedCallback(e =>
            {
                Edit(CaptionWordEffects.Type + "/" + field.Key,
                    () => OverlayRules.Write(doc, CaptionWordEffects.Type, field.Key, e.newValue ? "On" : "Off", Target));
                _show(Parts[_side]);
            });
            labels.Add(toggle);
        }

        protected override void Reset(ProjectDocument doc) => OverlayRules.Reset(doc, CaptionWordEffects.Type, Target);

        private static StyleField Field(string key) => OverlayCatalog.FindField(CaptionWordEffects.Def, key);
    }
}
