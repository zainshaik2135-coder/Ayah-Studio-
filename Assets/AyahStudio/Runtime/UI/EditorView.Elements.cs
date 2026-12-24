using System;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Media;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.UI
{
    /// <summary>
    /// The Text tool: surah name, reciter name, own text and logos over the video (<see cref="ProjectElement"/>).
    /// Drawn by <see cref="ElementsView"/> in the preview and the export. Every change is undoable; a slider drag is one step.
    /// </summary>
    public sealed partial class EditorView
    {
        private VisualElement _elementsBody;
        private string _elementId;
        private string _elementUndoKey;
        private float _elementUndoAt;

        private VisualElement BuildElementsBody()
        {
            _elementsBody = UIKit.Element("ElementsBody", "st-root el-root");
            FillElements();
            return _elementsBody;
        }

        private ProjectElement SelectedElement()
        {
            if (_document.elements == null) return null;
            foreach (var e in _document.elements) if (e != null && e.id == _elementId) return e;
            return null;
        }

        /// <summary>One undo step per field per gesture (a slider drag sends many values).</summary>
        private void ChangeElement(string key, Action edit)
        {
            float now = Time.realtimeSinceStartup;
            if (key != _elementUndoKey || now - _elementUndoAt > 1.5f) RecordUndo();
            _elementUndoKey = key;
            _elementUndoAt = now;
            edit();
            ElementRules.Changed();
            MarkDirty();
            UpdateUndoRedo();
        }

        private void FillElements()
        {
            if (_elementsBody == null) return;
            _elementsBody.Clear();
            _document.elements ??= new System.Collections.Generic.List<ProjectElement>();

            var add = UIKit.Element("ElementAdd", "st-targets el-add", _elementsBody);
            void AddKind(string kind, string label, string icon)
            {
                var b = UIKit.Button(label, () => AddElement(kind), "st-tab el-add-btn", icon);
                b.name = "AddElement_" + kind;
                add.Add(b);
            }
            AddKind(ProjectElement.SurahName, "Surah", "captions");
            AddKind(ProjectElement.ReciterName, "Reciter", "style");
            AddKind(ProjectElement.Text, "Text", "style");
            AddKind(ProjectElement.Logo, "Logo", "image");

            if (_document.elements.Count == 0) return;
            var list = UIKit.Element("ElementList", "st-swatches el-list", _elementsBody);
            foreach (var e in _document.elements)
            {
                var item = e;
                string label = ElementRules.Label(item);
                if (item.kind == ProjectElement.Text && !string.IsNullOrWhiteSpace(item.text))
                    label = item.text.Length > 14 ? item.text.Substring(0, 14) + "..." : item.text;
                var chip = UIKit.Button(label, () => { _elementId = item.id; FillElements(); }, "st-pill el-chip");
                chip.EnableInClassList("st-tab-on", item.id == _elementId);
                list.Add(chip);
            }

            var el = SelectedElement();
            if (el == null) return;
            var scroll = UIKit.Scroll("ElementScroll", "st-scroll");
            _elementsBody.Add(scroll);
            var group = UIKit.Element("ElementFields", "st-group el-fields", scroll);

            switch (el.kind)
            {
                case ProjectElement.SurahName:
                    Slide(group, "Surah", "surah", 0, 114, () => el.surah, v => el.surah = Mathf.RoundToInt(v),
                        v => v < 0.5f ? "Auto (" + SurahLabel(ElementRules.SurahOf(_document, el)) + ")" : SurahLabel(Mathf.RoundToInt(v)));
                    Toggle(group, "Arabic calligraphy", "showArabic", () => el.showArabic, v => el.showArabic = v);
                    Toggle(group, "Name in English", "showLatin", () => el.showLatin, v => el.showLatin = v);
                    break;
                case ProjectElement.ReciterName:
                    Field(group, "Name", "text", () => el.text, v => el.text = v, false);
                    Field(group, "Name in Arabic", "arabic", () => el.arabic, v => el.arabic = v, false);
                    break;
                case ProjectElement.Text:
                    Field(group, "Text", "text", () => el.text, v => el.text = v, true);
                    break;
                case ProjectElement.Logo:
                {
                    var asset = _document.FindMedia(el.mediaAssetId);
                    var row = UIKit.Element("LogoRow", "st-row", group);
                    UIKit.Text(asset == null ? "No image chosen" : asset.fileName, "st-label", row);
                    row.Add(UIKit.Button(asset == null ? "Choose image" : "Change image", () => PickLogo(el.id), "st-pill", "image"));
                    break;
                }
            }

            Slide(group, "Size", "size", 20, 400, () => el.size * 100f, v => el.size = Mathf.Round(v) / 100f, v => Mathf.RoundToInt(v) + "%");
            Slide(group, "Opacity", "opacity", 10, 100, () => el.opacity * 100f, v => el.opacity = Mathf.Round(v) / 100f, v => Mathf.RoundToInt(v) + "%");
            Slide(group, "Horizontal position", "x", 0, 100, () => el.x * 100f, v => el.x = Mathf.Round(v) / 100f, v => Mathf.RoundToInt(v) + "%");
            Slide(group, "Vertical position", "y", 0, 100, () => el.y * 100f, v => el.y = Mathf.Round(v) / 100f, v => Mathf.RoundToInt(v) + "%");
            if (el.kind != ProjectElement.Logo)
            {
                Choice(group, "Font", "font", CaptionStyleSchema.FontOptions, () => el.font, v => el.font = v);
                Toggle(group, "Bold", "bold", () => el.bold, v => el.bold = v);
                Toggle(group, "Shadow", "shadow", () => el.shadow, v => el.shadow = v);
                var colourRow = UIKit.Element("ElementColour", "st-row", group);
                UIKit.Text("Colour", "st-label", colourRow);
                var picker = new ColourPicker(el.color);
                picker.Changed += hex => ChangeElement("color", () => el.color = hex);
                colourRow.Add(picker);
            }

            // Time: whole video, or from/to the playhead.
            var timeRow = UIKit.Element("ElementTime", "st-row", group);
            var timeHead = UIKit.Element("ElementTimeHead", "st-labels", timeRow);
            UIKit.Text("Shows", "st-label", timeHead);
            var timeValue = UIKit.Text(ElementRules.Timing(el), "st-value", timeHead);
            var timeButtons = UIKit.Element("ElementTimeButtons", "st-targets", timeRow);
            void Times(string label, Action edit)
            {
                timeButtons.Add(UIKit.Button(label, () =>
                {
                    ChangeElement("time-" + label, edit);
                    timeValue.text = ElementRules.Timing(el);
                }, "st-pill el-time"));
            }
            Times("Whole video", () => { el.start = 0; el.end = -1; });
            Times("Start here", () =>
            {
                el.start = Playback.CurrentTime;
                if (el.end >= 0 && el.end <= el.start) el.end = -1;
            });
            Times("End here", () =>
            {
                double t = Playback.CurrentTime;
                if (t > el.start + 0.1) el.end = t;
                else UIKit.Notice(Root, "Shows", "The end must come after the start (" + AyahStudio.Core.TimeFormat.Clock(el.start) + ").");
            });

            var bar = UIKit.Element("ElementBar", "st-bar", _elementsBody);
            bar.Add(UIKit.Button("Delete", () =>
            {
                ChangeElement("delete", () => _document.elements.Remove(el));
                _elementId = null;
                FillElements();
            }, "st-reset-link"));
        }

        private static string SurahLabel(int surah)
        {
            if (surah < 1) return "no captions yet";
            var info = QuranText.Repository.GetSurah(surah);
            return info == null ? surah.ToString() : surah + ". " + info.transliteration;
        }

        private void AddElement(string kind)
        {
            var e = ElementRules.Create(kind);
            if (kind == ProjectElement.Text || kind == ProjectElement.ReciterName) e.text = kind == ProjectElement.Text ? "Your text" : string.Empty;
            ChangeElement("add", () => _document.elements.Add(e));
            _elementUndoKey = null;
            _elementId = e.id;
            FillElements();
            if (kind == ProjectElement.Logo) PickLogo(e.id);
        }

        private void PickLogo(string elementId)
        {
            if (_importBusy) return;
            if (_picker == null || !_picker.IsSupported)
            {
                UIKit.Notice(Root, "Import unavailable", "Choosing files isn't available on this platform.");
                return;
            }
            if (_player != null && _player.Playing) PausePlayback();
            _importBusy = true;
            _picker.Pick(new PickFilter { AllowVideo = false, AllowImage = true, AllowAudio = false },
                picked =>
                {
                    _importBusy = false;
                    if (picked == null || _importRunning) return;
                    _importRunning = true;
                    _player.StartCoroutine(MediaImportService.Import(_player, _document, _app.Repository, picked,
                        ClipLane.Video, result =>
                        {
                            _importRunning = false;
                            if (!result.Success)
                            {
                                UIKit.Notice(Root, result.ErrorTitle, result.ErrorMessage);
                                return;
                            }
                            if (result.Asset.kind != MediaKind.Image)
                            {
                                UIKit.Notice(Root, "Logo", "Choose an image (PNG keeps a see-through background).");
                                return;
                            }
                            _elementId = elementId;
                            var el = SelectedElement();
                            if (el == null) return;
                            ChangeElement("logo", () =>
                            {
                                _document.media.Add(result.Asset);
                                el.mediaAssetId = result.Asset.id;
                            });
                            FillElements();
                        }));
                },
                error =>
                {
                    _importBusy = false;
                    UIKit.Notice(Root, "Import unavailable", error);
                });
        }

        // ---------------------------------------------------------------- field builders

        private void Slide(VisualElement parent, string label, string key, float min, float max, Func<float> get, Action<float> set, Func<float, string> show)
        {
            var row = UIKit.Element("Element_" + key, "st-row", parent);
            var head = UIKit.Element(null, "st-labels", row);
            UIKit.Text(label, "st-label", head);
            var value = UIKit.Text(show(get()), "st-value", head);
            var slider = new Slider(min, max) { name = "ElementBar_" + key };
            slider.AddToClassList("st-slider");
            slider.SetValueWithoutNotify(get());
            slider.RegisterValueChangedCallback(e =>
            {
                ChangeElement(key, () => set(e.newValue));
                value.text = show(get());
            });
            row.Add(slider);
        }

        private void Toggle(VisualElement parent, string label, string key, Func<bool> get, Action<bool> set)
        {
            var row = UIKit.Element("Element_" + key, "st-row", parent);
            var head = UIKit.Element(null, "st-labels", row);
            UIKit.Text(label, "st-label", head);
            var toggle = new Toggle { value = get() };
            toggle.AddToClassList("st-toggle");
            toggle.RegisterValueChangedCallback(e => ChangeElement(key, () => set(e.newValue)));
            head.Add(toggle);
        }

        private void Choice(VisualElement parent, string label, string key, string[] options, Func<string> get, Action<string> set)
        {
            var row = UIKit.Element("Element_" + key, "st-row", parent);
            UIKit.Text(label, "st-label", row);
            var pills = UIKit.Element(null, "st-swatches", row);
            foreach (var option in options)
            {
                var o = option;
                var b = UIKit.Button(o, null, "st-pill el-option");
                b.clicked += () =>
                {
                    ChangeElement(key, () => set(o));
                    foreach (var other in pills.Children()) other.EnableInClassList("st-tab-on", other == b);
                };
                b.EnableInClassList("st-tab-on", get() == o);
                pills.Add(b);
            }
        }

        private void Field(VisualElement parent, string label, string key, Func<string> get, Action<string> set, bool multiline)
        {
            var row = UIKit.Element("Element_" + key, "st-row", parent);
            UIKit.Text(label, "st-label", row);
            var field = new TextField { name = "ElementField_" + key, multiline = multiline, isDelayed = true, value = get() ?? string.Empty };
            field.AddToClassList("st-own-text");
            field.RegisterValueChangedCallback(e => ChangeElement(key, () => set(e.newValue ?? string.Empty)));
            row.Add(field);
        }
    }
}
