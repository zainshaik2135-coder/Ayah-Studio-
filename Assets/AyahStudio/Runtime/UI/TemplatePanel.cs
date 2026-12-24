using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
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
        private readonly VisualElement _presets;
        private LookPresetList _saved;
        private bool _unreadable;

        private static string PresetFile => Path.Combine(Application.persistentDataPath, "AyahStudio", "presets.json");

        private LookPresetList Saved()
        {
            if (_saved != null) return _saved;
            string json = null;
            try { if (File.Exists(PresetFile)) json = File.ReadAllText(PresetFile); }
            catch (IOException) { }
            _saved = LookPresets.FromJson(json);
            _unreadable = _saved == null; // kept as it is: never written over
            return _saved ??= new LookPresetList();
        }

        private bool Store()
        {
            if (_unreadable) return false;
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(PresetFile));
                string temp = PresetFile + ".tmp";
                File.WriteAllText(temp, LookPresets.ToJson(_saved));
                if (File.Exists(PresetFile)) File.Replace(temp, PresetFile, PresetFile + ".bak");
                else File.Move(temp, PresetFile);
                return true;
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            {
                Debug.LogWarning("[AyahDbg] presets not saved: " + e.Message);
                return false;
            }
        }

        private void FillPresets()
        {
            _presets.Clear();
            var list = Saved();
            var save = UIKit.Button("Save current look", AskName, "st-pill tpl-save", "plus");
            save.name = "SavePreset";
            _presets.Add(save);
            if (_unreadable) UIKit.Text("The saved presets file could not be read; it is left as it is.", "st-note", _presets);
            foreach (var preset in list.presets)
            {
                var p = preset;
                var row = UIKit.Element("Preset_" + p.id, "tpl-preset-row", _presets);
                var card = new Button(() => ApplyPreset(p)) { name = "PresetApply" };
                card.AddToClassList("tpl-card");
                card.AddToClassList("tpl-preset");
                UIKit.Text(p.name, "tpl-name", card);
                row.Add(card);
                row.Add(UIKit.IconButton("Delete preset", "trash", () =>
                {
                    _saved.presets.Remove(p);
                    Store();
                    FillPresets();
                }));
            }
        }

        private void AskName()
        {
            var screen = Root.panel?.visualTree;
            if (screen == null) return;
            var modal = new UIKit.Modal(screen, "Save preset");
            var field = new TextField { name = "PresetName", value = "My look " + (Saved().presets.Count + 1), maxLength = LookPresets.MaxNameLength };
            modal.Content.Add(field);
            modal.Actions.Add(UIKit.Button("Cancel", modal.Close, "secondary"));
            modal.Actions.Add(UIKit.Button("Save", () =>
            {
                var doc = _doc();
                if (doc == null) { modal.Close(); return; }
                Saved().presets.Add(LookPresets.Capture(doc, field.value));
                if (!Store())
                {
                    _saved.presets.RemoveAt(_saved.presets.Count - 1);
                    modal.Close();
                    UIKit.Notice(screen, "Preset not saved", "The preset could not be written to this phone's storage.");
                    return;
                }
                modal.Close();
                FillPresets();
            }, "primary"));
        }

        private void ApplyPreset(LookPreset p)
        {
            var doc = _doc();
            if (doc == null) return;
            _markUndo();
            LookPresets.Apply(doc, p);
            _edited();
            Tick();
        }

        public TemplatePanel(Func<ProjectDocument> doc, Action markUndo, Action edited)
        {
            _doc = doc; _markUndo = markUndo; _edited = edited;
            Root = UIKit.Element("TemplatePanel", "st-root");
            var scroll = UIKit.Scroll("TplScroll", "st-scroll");
            Root.Add(scroll);
            UIKit.Text("My presets", "tpl-title", scroll);
            _presets = UIKit.Element("MyPresets", "tpl-presets", scroll);
            FillPresets();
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
