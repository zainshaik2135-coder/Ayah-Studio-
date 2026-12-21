using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Core;
using AyahStudio.Editor;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.UI
{
    /// <summary>The captions of a media: words per caption for all of them, and a list where one caption takes or gives a word. Draws and forwards.</summary>
    public sealed class CaptionGroupPanel
    {
        public VisualElement Root { get; }
        private readonly SizeBox _size;
        private readonly ListView _list;
        private readonly Func<ManualCaption, List<GlyphRun>> _runsOf;
        private readonly Func<CaptionScript> _script;
        private List<ManualCaption> _captions = new List<ManualCaption>();
        private double _sourceIn;
        private string _selected;
        private bool _less, _more;
        private int _active = -1;

        private sealed class Row
        {
            public int Index = -1;
            public string Key;
            public Label Time;
            public VisualElement Words;
            public Button Less, More;
        }

        /// <param name="resize">Caption id, words more (+1) or less (-1).</param>
        public CaptionGroupPanel(VisualElement nav, Func<int> size, Action<int, bool> setSize, Func<int> max,
            Func<ManualCaption, List<GlyphRun>> runsOf, Func<CaptionScript> script, Action<ManualCaption> picked, Action<string, int> resize)
        {
            _runsOf = runsOf; _script = script;
            Root = UIKit.Element("CaptionGroups", "cg-root");
            Root.Add(nav);
            _size = new SizeBox("Group", "Words per caption", size, setSize, max);
            Root.Add(_size.Root);
            _list = new ListView
            {
                name = "CaptionList", fixedItemHeight = 48f, selectionType = SelectionType.None,
                virtualizationMethod = CollectionVirtualizationMethod.FixedHeight, itemsSource = _captions
            };
            _list.AddToClassList("cg-list");
            _list.makeItem = () =>
            {
                var row = new Row();
                var e = new VisualElement { userData = row };
                e.AddToClassList("cg-row");
                row.Time = UIKit.Text(string.Empty, "cg-time", e);
                row.Words = UIKit.Element("Words", "cg-words", e);
                row.Words.pickingMode = PickingMode.Ignore;
                Button Step(string tip, string icon, int by)
                {
                    var b = UIKit.IconButton(tip, icon, () => resize(_captions[row.Index].id, by));
                    b.name = by < 0 ? "CapLess" : "CapMore";
                    b.AddToClassList("mc-sq");
                    b.RegisterCallback<PointerUpEvent>(up => up.StopPropagation());
                    e.Add(b);
                    return b;
                }
                row.Less = Step("One word less", "minus", -1);
                row.More = Step("One word more", "plus", 1);
                Vector2 down = Vector2.zero;
                bool onButton = false;
                e.RegisterCallback<PointerDownEvent>(d =>
                {
                    down = d.position;
                    onButton = d.target is VisualElement t && (row.Less.Contains(t) || row.More.Contains(t));
                }, TrickleDown.TrickleDown);
                e.RegisterCallback<PointerUpEvent>(up =>
                {
                    if (onButton || ((Vector2)up.position - down).magnitude > 10f || row.Index < 0 || row.Index >= _captions.Count) return;
                    picked(_captions[row.Index]);
                });
                return e;
            };
            _list.bindItem = Bind;
            Root.Add(_list);
        }

        private void Bind(VisualElement e, int i)
        {
            var row = (Row)e.userData;
            row.Index = i;
            if (i < 0 || i >= _captions.Count) return;
            var c = _captions[i];
            var script = _script();
            e.name = "Cap_" + i;
            row.Time.text = TimeFormat.Clock(Math.Max(0.0, c.start - _sourceIn));
            string key = (int)script + ":" + c.kind + c.phraseKey + c.phraseWords + ":" + c.surah + ":" + c.ayah + ":" + c.startWord + "-" + c.endWord;
            if (row.Key != key)
            {
                row.Key = key;
                row.Words.Clear();
                if (c.kind == ManualCaptionKind.Silence) UIKit.Text("Silence", "cg-silence", row.Words);
                else QuranText.Fill(row.Words, _runsOf(c), script, 20f, "cg-word");
            }
            bool on = c.id == _selected;
            e.EnableInClassList("cg-on", on || (_selected == null && i == _active));
            row.Less.style.display = row.More.style.display = on && (_less || _more) ? DisplayStyle.Flex : DisplayStyle.None;
            row.Less.SetEnabled(_less);
            row.More.SetEnabled(_more);
        }

        /// <summary>The captions changed, or the selected one.</summary>
        public void Refresh(List<ManualCaption> captions, double sourceIn, string selected, (bool less, bool more) room, bool groupable)
        {
            bool moved = selected != null && selected != _selected;
            _captions = captions;
            _sourceIn = sourceIn;
            _selected = selected;
            (_less, _more) = room;
            _active = -1;
            _size.Root.style.display = groupable ? DisplayStyle.Flex : DisplayStyle.None;
            _size.Refresh();
            _list.itemsSource = _captions;
            _list.RefreshItems();
            if (moved) _list.ScrollToItem(_captions.FindIndex(c => c.id == selected));
        }

        /// <summary>Playing: the caption being recited is marked and kept in view.</summary>
        public void Tick(double media, bool playing)
        {
            int at = _captions.FindIndex(c => c.start <= media && media < c.end);
            if (at == _active) return;
            int before = _active;
            _active = at;
            if (before >= 0 && before < _captions.Count) _list.RefreshItem(before);
            if (at < 0) return;
            _list.RefreshItem(at);
            if (playing) _list.ScrollToItem(at);
        }
    }
}
