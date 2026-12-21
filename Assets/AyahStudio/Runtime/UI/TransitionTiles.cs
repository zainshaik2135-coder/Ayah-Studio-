using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.UI
{
    /// <summary>
    /// Effects as small boxes, two rows that scroll sideways: each plays its effect on the Bismillah in the project's
    /// script, at the chosen duration; as one block (transitions) or word by word. The boxes are built once and only transforms and opacity change
    /// afterwards (no text layout, no pictures), only for boxes on screen, and never while the video plays or a finger
    /// scrolls.
    /// </summary>
    public sealed class TransitionTiles : VisualElement
    {
        private const float TextWidth = 70f, FontAtStart = 16f, MinFont = 8f, MaxFont = 20f, MoveUnit = 14f;
        private const float Before = 0.25f, InHold = 1f, OutHold = 0.6f, Gone = 0.35f;

        private sealed class Tile { public string Effect; public Button El; public VisualElement Column, Text; public bool Moving; }

        private readonly List<Tile> _tiles = new List<Tile>();
        private readonly ScrollView _scroll;
        private ScrollView _outer;
        private CaptionScript? _script, _filled;
        private readonly CaptionMotion _motion = new CaptionMotion();
        // Word by word samples: the four words' times in a short made-up recitation.
        private static readonly double[] WordTimes = { 0.25, 0.7, 1.15, 1.6 };
        private const float WordsLength = 2.1f, WordsPause = 0.6f;

        /// <summary>Word by word: the settings a box plays for an effect; null = the effect moves the whole text.</summary>
        public Func<string, WordSpec> Sample { get; set; }
        private string _selected;
        private bool _leaving, _fitted;
        private float _start, _stillAt;
        private Vector2 _lastOffset;
        private int _frames;
        private float _framesFrom, _slowest;

        /// <summary>The chosen duration; the boxes keep it between 0.3 and 1 s so every effect can be read.</summary>
        public double Seconds { get; set; } = 0.4;

        public TransitionTiles(string id, string[] options, Action<string> picked)
        {
            name = id;
            AddToClassList("tn-tiles");
            _scroll = UIKit.Scroll(id + "Scroll", "tn-scroll", ScrollViewMode.Horizontal);
            Add(_scroll);
            VisualElement column = null;
            for (int i = 0; i < options.Length; i++)
            {
                if (i % 2 == 0) column = UIKit.Element("Column_" + i / 2, "tn-column", _scroll);
                string effect = options[i];
                var button = new Button(() => picked(effect)) { name = "Opt_" + effect, tooltip = effect };
                button.AddToClassList("tn-tile");
                column.Add(button);
                var picture = UIKit.Element("Picture", "tn-picture", button);
                picture.pickingMode = PickingMode.Ignore;
                var text = new VisualElement { name = "Text", pickingMode = PickingMode.Ignore, usageHints = UsageHints.DynamicTransform };
                text.AddToClassList("tn-text");
                picture.Add(text);
                UIKit.Text(effect, "tn-name", button).pickingMode = PickingMode.Ignore;
                _tiles.Add(new Tile { Effect = effect, El = button, Column = column, Text = text });
            }
            _tiles[0].Text.RegisterCallback<GeometryChangedEvent>(e => Fit(e.newRect.width));
        }

        /// <summary>What the boxes show; cheap when nothing changed.</summary>
        public void Show(CaptionScript script, string selected, bool leaving, double seconds)
        {
            Seconds = seconds;
            _script = script;
            if (_leaving != leaving)
            {
                _leaving = leaving;
                _start = Time.realtimeSinceStartup;
            }
            if (_selected == selected) return;
            _selected = selected;
            foreach (var t in _tiles) t.El.EnableInClassList("tn-on", t.Effect == selected);
        }

        /// <summary>The same boxes playing word by word.</summary>
        public void ShowWords(CaptionScript script, string selected, Func<string, WordSpec> sample)
        {
            Sample = sample;
            Show(script, selected, false, Seconds);
        }

        // Only once the tab is open: a closed tab costs nothing.
        private void Fill()
        {
            if (!_script.HasValue || _filled == _script) return;
            _filled = _script;
            _fitted = false;
            var runs = QuranText.Script(_script.Value).PhraseRuns(ManualCaption.PhraseBismillah);
            foreach (var t in _tiles)
            {
                QuranText.Fill(t.Text, runs, _script.Value, FontAtStart, "tn-word");
                foreach (var word in t.Text.Children()) WordLooks.SetBase(word, Color.white, default);
            }
        }

        /// <summary>Scrolls to the chosen effect.</summary>
        public void Reveal()
        {
            _scroll.schedule.Execute(() =>
            {
                if (!(_scroll.contentViewport.layout.width > 0f)) return;
                foreach (var t in _tiles)
                    if (t.Effect == _selected) _scroll.ScrollTo(t.Column);
            }).StartingIn(50);
        }

        // One size for every box, from the Bismillah's own width in this script.
        private void Fit(float width)
        {
            if (_fitted || !(width > 0f) || !_script.HasValue) return;
            _fitted = true;
            float size = Mathf.Clamp(FontAtStart * TextWidth / width, MinFont, MaxFont);
            foreach (var t in _tiles) QuranText.Size(t.Text, _script.Value, size);
        }

        /// <summary>Once per frame while the tab shows.</summary>
        public void Tick(bool busy)
        {
            Fill();
            float now = Time.realtimeSinceStartup;
            _outer ??= GetFirstAncestorOfType<ScrollView>();
            var offset = new Vector2(_scroll.scrollOffset.x, _outer?.scrollOffset.y ?? 0f);
            if (busy || (offset - _lastOffset).sqrMagnitude > 0.01f) _stillAt = now + 0.2f;
            _lastOffset = offset;
            var view = _scroll.contentViewport.worldBound;
            bool shown = panel != null && view.width > 0f && (_outer == null || _outer.contentViewport.worldBound.Overlaps(view));
            if (!shown || now < _stillAt)
            {
                foreach (var t in _tiles) Rest(t);
                _start = now;
                _frames = 0;
                return;
            }

            Measure(now);
            if (Sample != null) { PlayWords(now, view); return; }
            float time = Mathf.Clamp((float)Seconds, 0.3f, 1f), at = now - _start;
            if (at >= (_leaving ? OutHold + time + Gone : Before + time + InHold))
            {
                _start = now;
                at = 0f;
            }
            double progress = _leaving ? 1.0 - (at - OutHold) / time : (at - Before) / time;
            foreach (var t in _tiles)
            {
                if (t.Effect == CaptionTransitions.None) continue;
                var box = t.Column.worldBound;
                bool seen = box.xMax > view.xMin && box.xMin < view.xMax;
                var pose = seen ? CaptionMotion.Pose(t.Effect, progress, _leaving) : MotionPose.Rest;
                if (pose.AtRest) { Rest(t); continue; }
                t.Moving = true;
                CaptionOverlay.Pose(t.Text, pose, MoveUnit);
            }
        }

        private void PlayWords(float now, Rect view)
        {
            float at = now - _start;
            if (at >= WordsLength + WordsPause)
            {
                _start = now;
                at = 0f;
            }
            foreach (var t in _tiles)
            {
                if (t.Effect == CaptionTransitions.None) continue;
                var box = t.Column.worldBound;
                var spec = Sample(t.Effect);
                // Words that left stay away until the next round; anything else rests after the last word.
                if (box.xMax <= view.xMin || box.xMin >= view.xMax || (at >= WordsLength && !spec.Leaves)) { Rest(t); continue; }
                t.Moving = true;
                _motion.Evaluate(default, spec, at, WordsLength, WordTimes);
                for (int i = 0; i < t.Text.childCount; i++)
                {
                    int k = Mathf.Min(i, WordTimes.Length - 1);
                    WordLooks.Show(t.Text[i], _motion.Words[k], MoveUnit, _motion.Marks[k], _motion.Highlight, _motion.Colour);
                }
            }
        }

        // Device check: do the moving boxes cost frames?
        private void Measure(float now)
        {
            if (_frames++ == 0) { _framesFrom = now; _slowest = 0f; return; }
            _slowest = Mathf.Max(_slowest, Time.unscaledDeltaTime);
            if (now - _framesFrom < 5f) return;
            Debug.Log($"[AyahDbg] transition boxes: {(_frames - 1) / (now - _framesFrom):0} fps, slowest frame {_slowest * 1000f:0} ms");
            _frames = 0;
        }

        private static void Rest(Tile t)
        {
            if (!t.Moving) return; // standing still costs nothing
            t.Moving = false;
            CaptionOverlay.Pose(t.Text, MotionPose.Rest, MoveUnit);
            foreach (var word in t.Text.Children()) WordLooks.Show(word, MotionPose.Rest, MoveUnit, 0f, null, Color.clear);
        }
    }
}
