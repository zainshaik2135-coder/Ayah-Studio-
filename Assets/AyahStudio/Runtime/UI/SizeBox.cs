using System;
using UnityEngine;
using UnityEngine.UIElements;

namespace AyahStudio.UI
{
    /// <summary>A number of words: the count and "Full ayah" on top, then -, a bar and +. 0 = the full ayah.</summary>
    public sealed class SizeBox
    {
        public VisualElement Root { get; }

        private readonly Func<int> _get, _max;
        private readonly Action<int, bool> _set;
        private readonly Label _count;
        private readonly Slider _bar;
        private readonly Button _less, _more, _full;
        private int _last = 3;
        private bool _dragging;

        /// <param name="set">The new size, and whether it is the first change of a press or drag (the undo point).</param>
        public SizeBox(string name, string title, Func<int> get, Action<int, bool> set, Func<int> max)
        {
            _get = get; _set = set; _max = max;
            Root = UIKit.Element(name, "sz-box");
            var head = UIKit.Element("Head", "sz-head", Root);
            UIKit.Text(title, "st-label", head);
            _count = UIKit.Text(string.Empty, "sz-count", head);
            _count.name = name + "Count";
            _full = new Button(() => Change(_get() > 0 ? 0 : Math.Min(_last, _max()))) { name = name + "Full", text = "Full ayah" };
            _full.AddToClassList("st-tab");
            _full.AddToClassList("sz-full");
            head.Add(_full);
            var row = UIKit.Element("Row", "ai-words", Root);
            _less = Step("One word less", "minus", name + "Less", () => Change(_get() > 0 ? _get() - 1 : _max()));
            row.Add(_less);
            _bar = new Slider(0f, 1f) { name = name + "Bar" };
            _bar.AddToClassList("st-slider");
            _bar.RegisterValueChangedCallback(e => Change(BarToWords(e.newValue, _max()), true));
            _bar.RegisterCallback<PointerCaptureOutEvent>(_ => _dragging = false, TrickleDown.TrickleDown);
            row.Add(_bar);
            _more = Step("One word more", "plus", name + "More", () => Change(Math.Min(_max(), _get() + 1)));
            row.Add(_more);
        }

        private static Button Step(string tip, string icon, string name, Action a)
        {
            var b = UIKit.IconButton(tip, icon, a);
            b.name = name;
            b.AddToClassList("mc-sq");
            return b;
        }

        private void Change(int size, bool drag = false)
        {
            if (size == _get()) return;
            if (_get() > 0) _last = _get();
            bool first = !drag || !_dragging;
            _dragging = drag;
            _set(size, first);
            Refresh();
        }

        public void Refresh()
        {
            int n = _get(), max = Math.Max(1, _max());
            _count.text = n > 0 ? n.ToString() : string.Empty;
            if (!_dragging) _bar.SetValueWithoutNotify(n > 0 ? WordsToBar(n, max) : 1f);
            _less.SetEnabled(n != 1);
            _more.SetEnabled(n > 0 && n < max);
            _full.EnableInClassList("st-tab-on", n == 0);
        }

        // Most captions are a few words: half of the bar covers 1 to about a fifth of the range.
        private const float Curve = 2.4f;
        public static int BarToWords(float p, int max) => 1 + Mathf.RoundToInt(Mathf.Pow(Mathf.Clamp01(p), Curve) * (max - 1));
        public static float WordsToBar(int words, int max) => Mathf.Pow((words - 1f) / Mathf.Max(1, max - 1), 1f / Curve);
    }
}
