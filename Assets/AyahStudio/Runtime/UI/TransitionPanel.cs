using System;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.UI
{
    /// <summary>
    /// The captions screen's Transition tab: how the caption comes in and goes out. Each pick plays once on the paused
    /// preview.
    /// </summary>
    public sealed class TransitionPanel : CaptionSettingsPanel
    {
        private static bool _leaving; // the In or the Out settings show
        private readonly Action<bool> _show;
        private readonly Func<bool> _busy;
        private readonly Button _in, _out;
        private readonly TransitionTiles _tiles;

        /// <param name="busy">True while the video plays: the effect boxes stand still.</param>
        public TransitionPanel(Func<ProjectDocument> doc, Func<ManualCaption> current, Action markUndo, Action edited, Action<bool> show,
            Func<bool> busy)
            : base("Transitions", "Tn", doc, current, markUndo, edited)
        {
            _show = show;
            _busy = busy;
            var sides = UIKit.Element("TnSides", "st-targets", Head);
            _in = Side(sides, "TnIn", "In", false);
            _out = Side(sides, "TnOut", "Out", true);
            _tiles = new TransitionTiles("TnTiles", CaptionTransitions.Effects, effect =>
            {
                string key = _leaving ? CaptionTransitions.Out : CaptionTransitions.In;
                Edit(CaptionTransitions.Type + "/" + key, () => OverlayRules.Write(doc(), CaptionTransitions.Type, key, effect, Target));
                Rebuild();
                _show(_leaving);
            });
            Head.Add(_tiles);
            Rebuild();
        }

        /// <summary>The tab opened: the chosen effect is in view.</summary>
        public void Opened() => _tiles.Reveal();

        public override void Tick()
        {
            base.Tick();
            _tiles.Tick(_busy());
        }

        protected override void Build(ProjectDocument doc)
        {
            if (_tiles == null) return; // the base builds once before the boxes exist
            var settings = OverlayRules.Resolve(doc, CaptionTransitions.Type, Target);
            _in.EnableInClassList("st-tab-on", !_leaving);
            _out.EnableInClassList("st-tab-on", _leaving);

            string effect = _leaving ? CaptionTransitions.Out : CaptionTransitions.In;
            void Show() => _show(_leaving);
            _tiles.Show(QuranText.Choice(doc.captionScript), settings.Raw(effect), _leaving,
                settings.Number(_leaving ? CaptionTransitions.OutTime : CaptionTransitions.InTime));
            if (settings.Raw(effect) == CaptionTransitions.None) return;
            var fields = UIKit.Element("Fields", "st-fields", Body);

            var time = Field(_leaving ? CaptionTransitions.OutTime : CaptionTransitions.InTime);
            var timeRow = Row("Tn_time", time.Label, fields, out var labels);
            BuildNumber(doc, CaptionTransitions.Type, time, settings.Raw(time.Key), timeRow, labels, () =>
            {
                _tiles.Seconds = OverlayRules.Resolve(doc, CaptionTransitions.Type, Target).Number(time.Key);
                Show();
            });
            BuildApplyTo(doc, CaptionTransitions.Type, CaptionTransitions.Arabic, CaptionTransitions.Translation, fields);
        }

        protected override void Reset(ProjectDocument doc) => OverlayRules.Reset(doc, CaptionTransitions.Type, Target);

        private static StyleField Field(string key) => OverlayCatalog.FindField(CaptionTransitions.Def, key);

        private Button Side(VisualElement parent, string name, string text, bool leaving)
        {
            var b = new Button(() => { _leaving = leaving; Rebuild(); _tiles.Reveal(); }) { name = name, text = text };
            b.AddToClassList("st-tab");
            parent.Add(b);
            return b;
        }
    }
}
