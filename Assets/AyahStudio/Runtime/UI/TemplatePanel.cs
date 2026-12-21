using System;
using System.Collections.Generic;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.UI
{
    /// <summary>
    /// Templates tab of the captions screen (experiment): each card puts one reference video's whole look on every caption
    /// in one undo step. What a template still lacks in the app is listed under it, never faked.
    /// </summary>
    public sealed class TemplatePanel
    {
        /// <summary>English translation a template picks when the project shows none (Saheeh International).</summary>
        public const int EnglishTranslation = 20;

        public VisualElement Root { get; }
        private readonly Func<ProjectDocument> _doc;
        private readonly Action _markUndo, _edited;
        private readonly List<(TemplateDef def, Button card)> _cards = new List<(TemplateDef, Button)>();
        private string _shown;

        public TemplatePanel(Func<ProjectDocument> doc, Action markUndo, Action edited)
        {
            _doc = doc; _markUndo = markUndo; _edited = edited;
            Root = UIKit.Element("TemplatePanel", "st-root");
            var scroll = UIKit.Scroll("TplScroll", "st-scroll");
            Root.Add(scroll);
            UIKit.Text("Templates (experiment)", "tpl-title", scroll);
            foreach (var def in CaptionTemplates.All)
            {
                var d = def;
                var card = new Button(() => Apply(d)) { name = "Tpl_" + d.Id };
                card.AddToClassList("tpl-card");
                UIKit.Text(d.Name, "tpl-name", card);
                UIKit.Text("Video " + d.Source, "tpl-source", card);
                if (d.Planned.Length > 0)
                {
                    UIKit.Text("Not in the app yet:", "tpl-planned-title", card);
                    foreach (string p in d.Planned) UIKit.Text("• " + p, "tpl-planned", card);
                }
                scroll.Add(card);
                _cards.Add((d, card));
            }
            Tick();
        }

        private void Apply(TemplateDef def)
        {
            var doc = _doc();
            if (doc == null) return;
            _markUndo();
            CaptionTemplates.Apply(doc, def, EnglishTranslation);
            _edited();
            Tick();
        }

        /// <summary>Per frame while shown: the applied template is marked (follows undo/redo).</summary>
        public void Tick()
        {
            string id = _doc()?.templateId ?? string.Empty;
            if (id == _shown) return;
            _shown = id;
            foreach (var (def, card) in _cards) card.EnableInClassList("tpl-on", def.Id == id);
        }
    }
}
