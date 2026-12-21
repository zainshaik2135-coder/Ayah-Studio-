using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.UI
{
    /// <summary>
    /// The captions screen's effects tab: one list of every effect (video and text), its groups, a box per effect that
    /// plays it, and the picked effect's settings. All generated from <see cref="OverlayCatalog"/>: a new effect needs no UI code.
    /// </summary>
    public sealed class OverlayPanel : CaptionSettingsPanel
    {
        private const int ChipsFrom = 7; // fewer effects than this need no groups to find one
        private static string _group, _picked; // the group and effect last looked at
        private readonly Action<Action<string>> _pickColour; // next preview tap gives a "#RRGGBB"
        private readonly Func<bool> _playing;
        private readonly VisualElement _chips;
        private readonly EffectTiles _tiles;

        public OverlayPanel(Func<ProjectDocument> doc, Func<ManualCaption> current, Action markUndo, Action edited,
            Action<Action<string>> pickColour, Func<Texture> picture, Func<PanelSettings> panelSettings, Func<bool> playing)
            : base("Overlays", "Ov", doc, current, markUndo, edited)
        {
            _pickColour = pickColour;
            _playing = playing;
            _chips = UIKit.Element("OvGroups", "fx-chips", Head);
            _tiles = new EffectTiles(picture, panelSettings, def =>
            {
                _picked = def.Type;
                if (!OverlayRules.Resolve(doc(), def.Type, Target).Enabled)
                    Edit(def.Type + "/on", () => OverlayRules.SetEnabled(doc(), def.Type, true, Target));
                Rebuild();
                ScrollToTop(_tiles); // its settings come into view under the boxes
            });
            Head.Add(_tiles);
            Rebuild();
        }

        /// <summary>Video effects lie on the whole video.</summary>
        protected override bool WholeProject => (OverlayCatalog.Find(_picked)?.Section ?? EffectSection.Video) == EffectSection.Video;

        public override void Tick()
        {
            base.Tick();
            _tiles.Tick(_playing());
        }

        /// <summary>The tab closed.</summary>
        public void Closed() => _tiles.Release();

        protected override void Build(ProjectDocument doc)
        {
            if (_tiles == null) return; // the base builds once before the boxes exist
            BuildChips();
            bool On(OverlayDef d) => OverlayRules.Resolve(doc, d.Type, Target).Enabled;
            _tiles.Show(_group, QuranText.Choice(doc.captionScript), On);

            var picked = OverlayCatalog.Find(_picked);
            if (picked == null)
                foreach (var d in OverlayCatalog.All) if (On(d)) { picked = d; break; } // what is on can be set at once
            if (picked != null) BuildSettings(doc, picked);
        }

        private void BuildChips()
        {
            _chips.Clear();
            var groups = new List<string>();
            int count = 0;
            foreach (var d in OverlayCatalog.All)
            {
                count++;
                if (!groups.Contains(d.Group)) groups.Add(d.Group);
            }
            bool show = count >= ChipsFrom;
            _chips.style.display = show ? DisplayStyle.Flex : DisplayStyle.None;
            if (!show) { _group = null; return; }
            var row = UIKit.Scroll("OvGroupScroll", "fx-chip-scroll", ScrollViewMode.Horizontal);
            _chips.Add(row);
            void Chip(string text, string group)
            {
                var b = SegButton(row.contentContainer, "OvGroup_" + text, text, () => { _group = group; Rebuild(); });
                b.AddToClassList("fx-chip");
                b.EnableInClassList("st-seg-on", _group == group);
            }
            Chip("All", null);
            foreach (string g in groups) Chip(g, g);
        }

        /// <summary>The effect whose settings show, and nothing the user cannot see.</summary>
        protected override void Reset(ProjectDocument doc)
        {
            foreach (var d in OverlayCatalog.All)
                if (Body.Q("Ov_" + d.Type) != null) OverlayRules.Reset(doc, d.Type, Target);
        }

        private void BuildSettings(ProjectDocument doc, OverlayDef def)
        {
            var settings = OverlayRules.Resolve(doc, def.Type, Target);
            var card = UIKit.Element("Ov_" + def.Type, "st-group ov-card", Body);
            var head = UIKit.Element("Head", "ov-head", card);
            UIKit.Text(def.Label, "st-group-title", head);
            UIKit.Element("Spacer", "mc-spacer", head);
            var toggle = new Toggle { name = "OvToggle_" + def.Type, value = settings.Enabled };
            toggle.AddToClassList("st-toggle");
            toggle.RegisterValueChangedCallback(e =>
            {
                Edit(def.Type + "/on", () => OverlayRules.SetEnabled(doc, def.Type, e.newValue, Target));
                Rebuild();
            });
            head.Add(toggle);
            if (!settings.Enabled) return;
            var fields = UIKit.Element("Fields", "st-fields", card);
            foreach (var f in def.Fields)
            {
                if (def.PicksTarget && f.Key == OverlayCatalog.OnVideo)
                    BuildApplyTo(doc, def.Type, OverlayCatalog.TextGlowArabic, OverlayCatalog.TextGlowTranslation, fields, OverlayCatalog.OnVideo);
                else if (def.PicksTarget && f.Key == OverlayCatalog.TextGlowArabic) continue; // in the row above
                else if (f.Key == OverlayCatalog.TextGlowArabic) BuildApplyTo(doc, def.Type, OverlayCatalog.TextGlowArabic, OverlayCatalog.TextGlowTranslation, fields);
                else if (f.Key == OverlayCatalog.TextGlowLow) BuildThreshold(doc, def, settings, fields);
                else if (f.Key != OverlayCatalog.TextGlowHigh && f.Key != OverlayCatalog.TextGlowTranslation)
                    BuildField(doc, def, f, settings, fields);
            }
        }

        /// <summary>Threshold low and high on one bar, as in the glow sample.</summary>
        private void BuildThreshold(ProjectDocument doc, OverlayDef def, ResolvedOverlay settings, VisualElement parent)
        {
            var row = UIKit.Element("Ov_threshold", "st-row", parent);
            var labels = UIKit.Element("Labels", "st-labels", row);
            UIKit.Text("Threshold", "st-label", labels);
            float low = settings.Number(OverlayCatalog.TextGlowLow), high = settings.Number(OverlayCatalog.TextGlowHigh);
            var value = UIKit.Text(Range(low, high), "st-value", labels);
            var slider = new MinMaxSlider(low, high, 0f, 1f) { name = "Slider" };
            slider.AddToClassList("st-slider");
            slider.RegisterValueChangedCallback(e =>
            {
                float lo = Mathf.Round(e.newValue.x * 100f) / 100f, hi = Mathf.Round(e.newValue.y * 100f) / 100f;
                value.text = Range(lo, hi);
                Edit(def.Type + "/threshold", () =>
                {
                    OverlayRules.Write(doc, def.Type, OverlayCatalog.TextGlowLow, CaptionStyleSchema.Format(lo), Target);
                    OverlayRules.Write(doc, def.Type, OverlayCatalog.TextGlowHigh, CaptionStyleSchema.Format(hi), Target);
                });
            });
            row.Add(slider);
        }

        private static string Range(float low, float high) =>
            low.ToString("0.00", CultureInfo.InvariantCulture) + " - " + high.ToString("0.00", CultureInfo.InvariantCulture);

        private void BuildField(ProjectDocument doc, OverlayDef def, StyleField f, ResolvedOverlay settings, VisualElement parent)
        {
            var row = UIKit.Element("Ov_" + f.Key, "st-row st-row-" + f.Kind.ToString().ToLowerInvariant(), parent);
            var labels = UIKit.Element("Labels", "st-labels", row);
            UIKit.Text(f.Label, "st-label", labels);
            string value = settings.Raw(f.Key);
            if (f.Kind == StyleFieldKind.Number) BuildNumber(doc, def.Type, f, value, row, labels);
            else if (f.Kind == StyleFieldKind.Choice) BuildChoice(doc, def.Type, f, value, row);
            else if (f.Kind == StyleFieldKind.Color)
            {
                var picker = new ColourPicker(value);
                picker.Changed += hex =>
                    Edit(def.Type + "/" + f.Key, () => OverlayRules.Write(doc, def.Type, f.Key, hex, Target));
                row.Add(picker);
                if (def.Type == OverlayCatalog.TextGlow)
                {
                    // Eyedropper: the next tap on the preview gives the colour.
                    var eyedropper = UIKit.Element("Pick", "st-swatch ov-eyedropper", picker.Q("CpRow"));
                    eyedropper.tooltip = "Pick a colour from the video";
                    eyedropper.Add(UIKit.Icon("pick"));
                    var target = Target;
                    Tap(eyedropper, () => _pickColour(picked =>
                    {
                        Edit(def.Type + "/pick", () => OverlayRules.Write(doc, def.Type, f.Key, picked, target));
                        Rebuild();
                    }));
                }
            }
        }
    }
}
