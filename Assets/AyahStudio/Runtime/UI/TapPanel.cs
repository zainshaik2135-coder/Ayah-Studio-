using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Media;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.UI
{
    /// <summary>Where the recitation starts, as the phone heard it (StartFinder.kt). ayah 0 = the Bismillah before the surah.</summary>
    [Serializable]
    public sealed class FoundStart
    {
        public bool ok;
        public int surah, ayah, word;
        public bool auzubillah;
        public double time;
    }

    /// <summary>
    /// Tap captioning: the media plays and the user taps the big arrow at the end of every word (or segment of N words).
    /// First the ayah is found by itself and the segment size chosen. All rules live in <see cref="TapTimer"/>; the taps
    /// are kept in the project (<see cref="TapTake"/>), captions are only made when the user adds them.
    /// </summary>
    public sealed class TapPanel
    {
        /// <summary>What the panel needs from the captions screen.</summary>
        public sealed class Screen
        {
            public ICaptionHost Host;
            public CaptionTimelineElement Timeline;
            public double Floor, Ceiling;
            public Func<double> Now;
            public Action Play;
            public Action<double> Seek;
            public Action Changed;
            public Action<string, bool> Toast;
            public Action<int, Action<int>> PickSurah;
            public Action<List<ManualCaption>> Add;
        }

        private static TapText _words;
        public static TapText Words => _words ??= new TapText(
            s => QuranText.Repository.GetSurah(s).ayahs.Select(a => a.text).ToArray(), ScriptText.AuzubillahHafs);

        private const string SizePref = "tap.wordsPerSegment";
        private static readonly HashSet<string> Asked = new HashSet<string>();

        public VisualElement Root { get; }
        /// <summary>The segments and silences as blocks for the caption timeline (silences first: they lie on top).</summary>
        public List<ManualCaption> Blocks { get; } = new List<ManualCaption>();

        private readonly Screen _screen;
        private readonly TapTake _take;
        private readonly TapTimer _timer = new TapTimer(Words);
        private List<TapSegment> _segments = new List<TapSegment>();
        private List<(double start, double end)> _found;
        private double _delay;

        private struct Press { public float At; public double Time; public int Pass, Pointer; }
        private Press? _hold;                 // the arrow is down since a tap
        private double? _quiet;               // the Silence button is on since this media time

        private VisualElement _main, _setup, _opener, _next, _nextIcon, _addRow, _auz, _bis, _more, _phrases, _silence, _prev, _findBox, _passageRow, _delayRow, _findFill;
        private Label _nextText, _nextWord, _delayText, _ayahLabel;
        private Button _where, _amount, _undo, _redo, _delete, _surah, _ayahBack, _ayahNext, _begin, _auto;
        private TextField _ayah;
        private Slider _delayBar;
        private VisualElement _sample;
        private SizeBox _size;
        private ScrollView _list;

        public TapPanel(Screen screen, TapTake take)
        {
            _screen = screen;
            _take = take;
            _found = take.foundGaps.Select(g => (g.start, g.end)).ToList();
            if (take.taps.Count == 0 && take.cursor.IsNone)
            {
                take.from = screen.Floor;
                take.size = Mathf.Max(0, PlayerPrefs.GetInt(SizePref, 1));
            }
            _timer.Load(take);
            _timer.DropFound(_found); // silences are the user's own: none found in the sound
            Root = UIKit.Element("TapPanel", "tp-root");
            Build();
            Changed(false);
            ShowSetup(_take.taps.Count == 0);
        }

        private bool Playing => _screen.Host.Playing;
        private double Now => _screen.Now();
        /// <summary>Stopped at the very end: the last word may still be tapped.</summary>
        private bool Ended => !Playing && Now >= _screen.Ceiling - 0.02;
        private bool Waiting => !Playing && !Ended;
        public bool HasTaps => _timer.Taps.Count > 0;
        /// <summary>Where to go on: just after the last tap.</summary>
        public double ResumeAt => HasTaps ? Math.Min(_screen.Ceiling, _timer.Taps[_timer.Taps.Count - 1].t + 0.1) : Math.Max(_screen.Floor, _timer.From - 2.0);

        // ---------------------------------------------------------------- build
        private void Build()
        {
            _main = UIKit.Element("TapMain", "tp-main", Root);
            var nav = UIKit.Element("TapNav", "mc-nav", _main);
            _where = Pill("TapWhere", "Surah and ayah", nav, () => ShowSetup(true));
            _amount = Pill("TapAmount", "Words per segment", nav, () => ShowSetup(true));
            UIKit.Element("Spacer", "mc-spacer", nav);
            _undo = Square("Undo", "undo", "TapUndo", nav, Undo);
            _redo = Square("Redo", "redo", "TapRedo", nav, () => { if (_timer.Redo()) { _screen.Timeline.Select(null); Changed(); } });
            _delete = Square("Delete the selected segment", "trash", "TapDelete", nav, Delete);
            _delete.AddToClassList("mc-delete");

            _opener = UIKit.Element("TapOpener", "tp-opener", _main);
            _opener.style.display = DisplayStyle.None;
            _list = UIKit.Scroll("TapWords", "tp-words");
            _list.verticalScrollerVisibility = ScrollerVisibility.Hidden;
            _list.horizontalScrollerVisibility = ScrollerVisibility.Hidden;
            void Own(EventBase _) { _glide = float.NaN; _ownScroll = Time.realtimeSinceStartup + 2.5f; }
            _list.RegisterCallback<PointerDownEvent>(Own, TrickleDown.TrickleDown);
            _list.RegisterCallback<PointerMoveEvent>(e => { if (e.pressedButtons != 0) Own(e); }, TrickleDown.TrickleDown);
            _list.RegisterCallback<WheelEvent>(Own, TrickleDown.TrickleDown);
            _main.Add(_list);

            _addRow = UIKit.Element("TapAddRow", "tp-row", _main);
            var add = UIKit.Button("Add captions to media", Add, "primary tp-wide");
            add.name = "TapAdd";
            _addRow.Add(add);

            // These act when the finger lands: that moment is the time.
            var says = UIKit.Element("TapSays", "tp-row", _main);
            _auz = Key("TapAuzubillah", "A'udhu", "shield", "tp-say", says, _ => Opener(TapItem.Auzubillah));
            _bis = Key("TapBismillah", "Bismillah", "book", "tp-say", says, _ => Opener(TapItem.Bismillah));
            _more = Key("TapMorePhrases", "More", "more", "tp-say", says, _ =>
                _phrases.style.display = _phrases.style.display == DisplayStyle.Flex ? DisplayStyle.None : DisplayStyle.Flex);
            _silence = Key("TapSilence", "Silence", "mute", "tp-say", says, _ => SilencePressed());
            // Prayer phrases a recording may hold (Amin after al-Fatiha, takbir...): under "More".
            _phrases = UIKit.Element("TapPhrases", "tp-row tp-phrases", _main);
            _phrases.style.display = DisplayStyle.None;
            foreach (var p in CaptionPhrases.All)
            {
                if (!p.Prayer) continue;
                int book = p.Book;
                Key("TapPhrase_" + p.Key, p.Label, null, "tp-say tp-phrase", _phrases, _ =>
                {
                    Opener(book);
                    _phrases.style.display = DisplayStyle.None;
                });
            }
            var row = UIKit.Element("TapKeys", "tp-row", _main);
            _next = Key("TapNext", string.Empty, null, "tp-next", row, NextPressed);
            _nextText = _next.Q<Label>();
            _nextWord = new Label { name = "TapNextWord", pickingMode = PickingMode.Ignore, enableRichText = false };
            _nextWord.AddToClassList("tp-next-word");
            QuranText.Apply(_nextWord);
            _next.Add(_nextWord);
            _next.RegisterCallback<PointerUpEvent>(e => { if (_hold?.Pointer == e.pointerId) LetGo(); });
            _next.RegisterCallback<PointerCancelEvent>(_ => _hold = null);
            _prev = Key("TapPrev", string.Empty, "arrow", "tp-prev", row, _ => Back());

            BuildSetup();
        }

        private static Button Pill(string name, string tip, VisualElement parent, Action a)
        {
            var b = UIKit.Button(string.Empty, a, "tp-pill");
            b.name = name;
            b.tooltip = tip;
            parent.Add(b);
            return b;
        }

        private static Button Square(string tip, string icon, string name, VisualElement parent, Action a)
        {
            var b = UIKit.IconButton(tip, icon, a);
            b.name = name;
            b.AddToClassList("mc-sq");
            parent.Add(b);
            return b;
        }

        /// <summary>A button that acts when the finger lands (a Button acts when it lifts).</summary>
        private static VisualElement Key(string name, string text, string icon, string classes, VisualElement parent, Action<int> down)
        {
            var key = UIKit.Element(name, "tp-key " + classes, parent);
            if (icon != null) key.Add(UIKit.Icon(icon));
            UIKit.Text(text, "tp-key-text", key).pickingMode = PickingMode.Ignore;
            key.RegisterCallback<PointerDownEvent>(e =>
            {
                if (e.button != 0 || !key.enabledInHierarchy) return;
                key.CapturePointer(e.pointerId);
                key.AddToClassList("tp-down");
                e.StopPropagation();
                down(e.pointerId);
            });
            key.RegisterCallback<PointerUpEvent>(e => { if (key.HasPointerCapture(e.pointerId)) key.ReleasePointer(e.pointerId); });
            key.RegisterCallback<PointerCaptureOutEvent>(_ => key.RemoveFromClassList("tp-down"));
            return key;
        }

        // ---------------------------------------------------------------- setup
        private void BuildSetup()
        {
            _setup = UIKit.Element("TapSetup", "tp-setup", Root);
            _findBox = UIKit.Element("TapFinding", "tp-finding", _setup);
            UIKit.Text("Finding the ayah", "st-label", _findBox);
            var bar = UIKit.Element("Track", "mc-progress-track tp-find-track", _findBox);
            _findFill = UIKit.Element("Fill", "mc-progress-fill", bar);
            var stop = UIKit.Button("Cancel", () => { StopFinding(); ShowSetup(true); }, "secondary tp-pill");
            _findBox.Add(stop);

            _passageRow = UIKit.Element("TapPassage", "mc-nav", _setup);
            _surah = Pill("SurahPicker", "Choose the surah", _passageRow, () => _screen.PickSurah(Target().book, s => Choose(s, 1)));
            UIKit.Element("Spacer", "mc-spacer", _passageRow);
            _ayahBack = Square("Previous ayah", "back", "AyahBack", _passageRow, () => Choose(Target().book, AyahNow() - 1));
            var ayah = UIKit.Element("McAyah", "mc-ayah", _passageRow);
            _ayahLabel = UIKit.Text("Ayah", "mc-ayah-label", ayah);
            _ayah = new TextField { name = "VerseField", isDelayed = true, maxLength = 3, keyboardType = TouchScreenKeyboardType.NumberPad };
            _ayah.AddToClassList("mc-verse");
            _ayah.RegisterValueChangedCallback(e => { if (int.TryParse(e.newValue, out int n)) Choose(Target().book, n); else RefreshSetup(); });
            ayah.Add(_ayah);
            _ayahNext = Square("Next ayah", "next", "AyahNext", _passageRow, () => Choose(Target().book, AyahNow() + 1));

            _size = new SizeBox("Per", "Words per segment", () => _timer.Size, (n, _) =>
            {
                _timer.Size = n;
                PlayerPrefs.SetInt(SizePref, n);
                Changed();
            }, () => Words.LongestAyah(Target().book));
            _setup.Add(_size.Root);
            _sample = UIKit.Element("TapSample", "tp-sample", _setup);
            _delayRow = UIKit.Element("TapDelay", "ai-words", _setup);
            UIKit.Text("Tap delay", "tp-delay-label", _delayRow);
            _delayBar = new Slider(-0.1f, 0.5f) { name = "TapDelayBar" };
            _delayBar.AddToClassList("st-slider");
            _delayBar.RegisterValueChangedCallback(e => { _take.ownDelay = true; _take.delay = Math.Round(e.newValue, 2); Changed(); });
            _delayRow.Add(_delayBar);
            _delayText = UIKit.Text(string.Empty, "tp-delay-text", _delayRow);
            _auto = UIKit.Button("Auto", () => { _take.ownDelay = false; Changed(); }, "tp-pill");
            _auto.name = "TapDelayAuto";
            _delayRow.Add(_auto);
            UIKit.Element("Spacer", "mc-spacer", _setup);
            _begin = UIKit.Button("Start", () => { ShowSetup(false); if (!Playing) _screen.Play(); }, "primary tp-wide");
            _begin.name = "TapStart";
            _setup.Add(_begin);
        }

        private bool _setupOpen;

        private void ShowSetup(bool on)
        {
            if (on && Playing) _screen.Play();
            if (on) EndQuiet();
            _setupOpen = on;
            _setup.style.display = on ? DisplayStyle.Flex : DisplayStyle.None;
            _main.style.display = on ? DisplayStyle.None : DisplayStyle.Flex;
            _jump = true;
            if (on) RefreshSetup();
        }

        private TapItem Target() => _timer.Next(Now).Target;
        private int AyahNow() { var t = Target(); return t.IsNone ? 1 : Words.Word(t).Ayah; }

        private void Choose(int surah, int ayah)
        {
            if (surah < 1) return;
            _timer.Pick(Words.Find(surah, Mathf.Clamp(ayah, 1, QuranText.Repository.GetSurah(surah).ayahCount)));
            Changed();
        }

        private void RefreshSetup()
        {
            if (!_setupOpen) return;
            var target = Target();
            bool known = !target.IsNone;
            _findBox.style.display = Finding ? DisplayStyle.Flex : DisplayStyle.None;
            _passageRow.style.display = Finding ? DisplayStyle.None : DisplayStyle.Flex;
            SetText(_surah, known ? Name(target.book) : "Choose the surah");
            int ayah = AyahNow();
            _ayah.SetValueWithoutNotify(ayah.ToString());
            foreach (var e in new VisualElement[] { _ayahBack, _ayahLabel, _ayah, _ayahNext }) e.style.visibility = known ? Visibility.Visible : Visibility.Hidden;
            _ayahBack.SetEnabled(ayah > 1);
            _ayahNext.SetEnabled(known && ayah < QuranText.Repository.GetSurah(target.book).ayahCount);
            _size.Root.SetEnabled(known);
            _size.Refresh();
            _delayRow.style.display = HasTaps ? DisplayStyle.Flex : DisplayStyle.None;
            _delayBar.SetValueWithoutNotify((float)_delay);
            _delayText.text = Mathf.RoundToInt((float)_delay * 1000f) + " ms";
            _auto.SetEnabled(_take.ownDelay);
            _sample.Clear();
            if (_timer.Due(Now, out var last, out int n))
                for (int i = last.word - n + 1; i <= last.word; i++) _sample.Add(WordLabel(last.At(i), "tp-sample-word"));
            SetText(_begin, HasTaps ? "Continue" : "Start");
            _begin.SetEnabled(known && !Finding);
        }

        private static string Name(int surah) => QuranText.Repository.GetSurah(surah).transliteration;
        private static void SetText(Button b, string text) { var l = b.Q<Label>(); if (l.text != text) l.text = text; }

        // ---------------------------------------------------------------- finding the ayah
        public bool Finding { get; private set; }
        private double _foundTime = -1.0;

        /// <summary>Once per media, when nothing is known about it yet.</summary>
        public void FindOnce()
        {
            if (HasTaps || !Target().IsNone || !_screen.Host.CanFindStart || !Asked.Add(_take.mediaId)) return;
            Finding = true;
            _findFill.style.width = Length.Percent(0f);
            RefreshSetup();
            _screen.Host.FindStart(f => _findFill.style.width = Length.Percent(f * 100f), FoundIt);
        }

        public void StopFinding()
        {
            if (!Finding) return;
            Finding = false;
            _screen.Host.CancelFindStart();
        }

        private void FoundIt(FoundStart r)
        {
            if (!Finding) return;
            Finding = false;
            if (Root.panel == null) { Asked.Remove(_take.mediaId); return; }
            if (r == null || !r.ok || r.surah < 1)
            {
                RefreshSetup();
                _screen.Toast("The ayah was not recognised. Choose it here.", true);
                return;
            }
            var item = r.ayah < 1 ? Words.Opener(TapItem.Bismillah, Words.Find(r.surah, 1)) : Words.Find(r.surah, r.ayah, r.word);
            if (r.auzubillah) item = Words.Opener(TapItem.Auzubillah, item);
            _foundTime = r.time;
            double start = StartOf(r.time);
            _screen.Seek(Math.Max(_screen.Floor, start - 2.0));
            _timer.From = start;
            _timer.Pick(item);
            Changed();
        }

        /// <summary>The finder hears the first word late: it started where the silence before it ended.</summary>
        private double StartOf(double heard)
        {
            for (int i = _timer.Gaps.Count - 1; i >= 0; i--)
                if (_timer.Gaps[i].end <= heard) return heard - _timer.Gaps[i].end < 3.0 ? _timer.Gaps[i].end : heard;
            return heard;
        }

        /// <summary>
        /// The media's waveform is there. Its silences only measure how late the user taps ("Auto" delay): they are never
        /// added as segments (user 2026-12-19: everything is manual unless AI captions are chosen).
        /// </summary>
        public void SetPeaks(TimelineThumbnails.Peaks peaks)
        {
            if (_take.gapsKnown || peaks?.Values == null || peaks.Seconds <= 0) return;
            _found = SpeechGaps.Find(peaks.Values, peaks.Values.Length / peaks.Seconds, 0.0, peaks.Seconds);
            _take.foundGaps = _found.Select(g => new TapGap { start = g.start, end = g.end }).ToList();
            _take.gapsKnown = true;
            Debug.Log("[AyahDbg] tap captions: " + _found.Count + " silences heard (delay only)");
            Changed(false);
        }

        // ---------------------------------------------------------------- tapping
        private bool Held => _hold.HasValue && Playing && Time.realtimeSinceStartup - _hold.Value.At >= TapTimer.Hold;
        private double Late => _delay * _screen.Host.Speed;

        /// <summary>The user moved the clock.</summary>
        public void Seeked(double media)
        {
            _quiet = null;
            _hold = null;
            _timer.Seeked(media);
            _key = null;
        }

        private bool Record(TapItem item, double t)
        {
            if (item.IsNone) return false;
            if (Waiting) { _timer.Pick(item); Changed(); return false; }
            if (_quiet.HasValue) { EndQuiet(t); _timer.Pick(item); Changed(); return false; } // the reciter goes on from this word
            if (!_timer.Tap(item, t, _screen.Host.Speed)) return false;
            _ownScroll = 0f;
            _screen.Timeline.Select(null);
            Changed();
            return true;
        }

        private void NextPressed(int pointer)
        {
            if (Waiting) { _screen.Play(); return; }
            if (_quiet.HasValue) { EndQuiet(Now); return; }
            double t = Now;
            if (_timer.Due(t, out var last, out _) && Record(last, t))
                _hold = new Press { At = Time.realtimeSinceStartup, Time = t, Pass = _timer.Pass, Pointer = pointer };
        }

        private void LetGo()
        {
            bool silent = Held && _hold.Value.Pass == _timer.Pass;
            double from = _hold?.Time ?? 0.0;
            _hold = null;
            _key = null;
            if (!silent) return;
            _timer.Silence(Math.Max(0.0, from - Late), Now - Late);
            Changed();
        }

        private void Back()
        {
            if (!_timer.Back(Now)) return;
            _ownScroll = 0f;
            Changed();
        }

        /// <summary>The reciter is saying an opener now; again = not an opener after all.</summary>
        private void Opener(int book)
        {
            var cur = _timer.Next(Now);
            if (cur.IsNone) return;
            _timer.Pick(cur.book == book ? cur.Target : Words.Opener(book, cur.Target));
            Changed();
        }

        /// <summary>
        /// One tap = a silence segment on the media at once, like a tapped word: it ends now (playing: minus the tap delay)
        /// and reaches back to the segment before. Paused, it is selected so its grips show.
        /// </summary>
        private void SilencePressed()
        {
            if (_quiet.HasValue) { EndQuiet(Now); return; }
            bool playing = Playing;
            double t = playing ? Math.Max(0.0, Now - Late) : Now;
            int At() => _timer.Gaps.FindIndex(g => g.start < t && t <= g.end);
            if (At() < 0)
            {
                if (!TapTimer.SilenceBefore(_timer.Gaps, _segments, t, out double start))
                {
                    _screen.Toast(playing ? "Tap Silence when the silence ends." : "No room for a silence here.", true);
                    return;
                }
                _timer.Quiet(start, t);
                _hold = null;
                Changed();
            }
            _screen.Timeline.Select(playing ? null : "g" + At());
        }

        private void EndQuiet() => EndQuiet(Now);
        private void EndQuiet(double t)
        {
            if (!_quiet.HasValue) return;
            double from = _quiet.Value;
            _quiet = null;
            _key = null;
            if (t - from < 0.1) return;
            _timer.Quiet(Math.Max(0.0, from - Late), Ended ? _screen.Ceiling : t - Late);
            Changed();
        }

        private void Undo()
        {
            if (_quiet.HasValue) { _quiet = null; _key = null; return; }
            if (!_timer.Undo()) return;
            _screen.Timeline.Select(null);
            Changed();
        }

        private void Add()
        {
            EndQuiet();
            if (Playing) _screen.Play();
            var captions = CaptionGrouping.FromSegments(Words, _segments, _screen.Floor, _screen.Ceiling, _take.group);
            if (captions.Count > 0) _screen.Add(captions);
        }

        // ---------------------------------------------------------------- segments on the timeline
        private TapTimer.Grab _grab;
        private bool _grabMoved;

        private bool Locate(string id, out bool gap, out int index)
        {
            gap = false; index = -1;
            if (string.IsNullOrEmpty(id)) return false;
            gap = id[0] == 'g';
            int n = int.Parse(id.Substring(1));
            index = gap ? (n < _timer.Gaps.Count ? n : -1) : _segments.FindIndex(s => s.Id == n);
            return index >= 0;
        }

        public bool BeginTrim(string id)
        {
            if (Playing) _screen.Play();
            if (!Locate(id, out bool gap, out int index)) return false;
            _grab = _timer.BeginResize(_segments, gap, index);
            _grabMoved = false;
            return true;
        }

        public void MoveTrim(CaptionEdge edge, double media)
        {
            if (_grab == null) return;
            if (!_grabMoved) _timer.Remember();
            _grabMoved = true;
            _timer.Resize(_grab, edge, media, _screen.Ceiling);
            Changed();
        }

        public void EndTrim(bool commit)
        {
            bool undo = _grab != null && _grabMoved && !commit;
            _grab = null;
            if (!undo) return;
            _timer.Cancel();
            Changed();
        }

        private void Delete()
        {
            if (!Locate(_screen.Timeline.SelectedId, out bool gap, out int index)) return;
            _timer.Remove(_segments, gap, index);
            _screen.Timeline.Select(null);
            Changed();
        }

        // ---------------------------------------------------------------- state
        private void Changed(bool edit = true)
        {
            _delay = _take.ownDelay ? _take.delay : TapTimer.Reaction(_timer.Taps, _found) ?? 0.0;
            _segments = _timer.Segments(_delay, _screen.Ceiling);
            _timer.Save(_take);
            if (edit) _screen.Host.Keep();
            Blocks.Clear();
            for (int i = 0; i < _timer.Gaps.Count; i++)
                Blocks.Add(new ManualCaption { id = "g" + i, kind = ManualCaptionKind.Silence, start = _timer.Gaps[i].start, end = _timer.Gaps[i].end });
            foreach (var s in _segments)
            {
                var c = CaptionGrouping.Shape(Words, s.First, s.Item);
                c.id = "t" + s.Id; c.start = s.Start; c.end = s.End;
                Blocks.Add(c);
            }
            _undo.SetEnabled(_timer.CanUndo);
            _redo.SetEnabled(_timer.CanRedo);
            _doneStale = true;
            _key = null;
            RefreshSetup();
            _screen.Changed();
        }

        private ManualCaption _shown;

        /// <summary>The segment the preview shows: the timed one under the playhead, else the one being recited.</summary>
        public ManualCaption ShownAt(double t)
        {
            TapItem first = default, last = default;
            int at = _segments.FindLastIndex(s => s.Start <= t && t < s.End);
            if (at >= 0) { first = _segments[at].First; last = _segments[at].Item; }
            else if (!_quiet.HasValue && !Held && _timer.Due(t, out last, out int n) && _timer.Live(_segments, t, n, out _)) first = last.At(last.word - n + 1);
            else return null;
            string id = "tap:" + first.book + ":" + first.word + "-" + last.word;
            if (_shown?.id == id) return _shown;
            _shown = CaptionGrouping.Shape(Words, first, last);
            _shown.id = id;
            _shown.end = double.MaxValue / 4;
            return _shown;
        }

        // ---------------------------------------------------------------- words
        private readonly Dictionary<int, VisualElement> _tiles = new Dictionary<int, VisualElement>();
        private readonly List<VisualElement> _lit = new List<VisualElement>(), _openerTiles = new List<VisualElement>();
        private int _book, _openerBook, _builtFrom, _builtTo = -1; // built words of _book: [from, to)
        private TapItem _focusItem;
        private VisualElement _focus;
        private bool _jump, _follow, _doneStale;
        private float _glide = float.NaN, _ownScroll;
        private string _key;

        private Label WordLabel(TapItem item, string classes) =>
            QuranText.Word(new GlyphRun(Words.Word(item).Text, 0), CaptionScript.Hafs, classes);

        private VisualElement Tile(TapItem item)
        {
            var tile = UIKit.Element((item.IsOpener ? "TapO_" : "TapW_") + item.word, "tp-w");
            tile.Add(WordLabel(item, "tp-w-text"));
            Vector2 down = Vector2.zero;
            double at = 0.0;
            tile.RegisterCallback<PointerDownEvent>(e => { down = e.position; at = Now; });
            tile.RegisterCallback<PointerUpEvent>(e =>
            {
                if (((Vector2)e.position - down).magnitude > 10f) return;
                var cur = _timer.Next(at);
                Record(item.IsOpener ? cur.At(item.word) : item, at); // the moment the finger landed
            });
            return tile;
        }

        /// <summary>A window of ayahs around the word: a long surah is never built whole.</summary>
        private void BuildAround(TapItem it)
        {
            var words = Words.Book(it.book);
            if (it.book != _book || it.word < _builtFrom || it.word >= _builtTo || (_builtTo - _builtFrom > 400 && _builtTo - it.word < 40 && _builtTo < words.Length))
            {
                _list.Clear();
                _tiles.Clear();
                _lit.Clear();
                _book = it.book;
                int from = Math.Max(0, it.word - 40);
                while (from > 0 && words[from - 1].Ayah == words[from].Ayah) from--;
                _builtFrom = _builtTo = from;
                _jump = true;
            }
            int before = _builtTo;
            while (_builtTo < words.Length && _builtTo - it.word < 60)
            {
                int ayah = words[_builtTo].Ayah;
                var row = UIKit.Element("TapAyah_" + ayah, "tp-ayah", _list);
                UIKit.Text(ayah.ToString(), "tp-num", row);
                for (; _builtTo < words.Length && words[_builtTo].Ayah == ayah; _builtTo++)
                    row.Add(_tiles[_builtTo] = Tile(new TapItem(it.book, _builtTo)));
            }
            if (_builtTo != before) _doneStale = true;
        }

        private void ShowOpener(int book)
        {
            if (book == _openerBook) return;
            _openerBook = book;
            _openerTiles.Clear();
            _opener.Clear();
            _opener.style.display = book == 0 ? DisplayStyle.None : DisplayStyle.Flex;
            for (int i = 0; book != 0 && i < Words.Book(book).Length; i++)
            {
                var tile = Tile(new TapItem(book, i));
                _openerTiles.Add(tile);
                _opener.Add(tile);
            }
            _doneStale = true;
            _jump = true; // the list's height changed
        }

        private void MarkDone()
        {
            _doneStale = false;
            var done = new HashSet<(int, int)>();
            foreach (var x in _timer.Taps)
                if (x.item.book == _book || x.item.book == _openerBook)
                    for (int i = x.item.word - x.n + 1; i <= x.item.word; i++) done.Add((x.item.book, i));
            foreach (var pair in _tiles) pair.Value.EnableInClassList("tp-done", done.Contains((_book, pair.Key)));
            for (int i = 0; i < _openerTiles.Count; i++) _openerTiles[i].EnableInClassList("tp-done", done.Contains((_openerBook, i)));
        }

        /// <summary>Once per frame: the word to tap, the keys, the scroll. Returns where the growing segment (or silence) started.</summary>
        public double? Tick(double t, bool playing)
        {
            if (_hold.HasValue && !_screen.Host.FingerDown(_hold.Value.Pointer)) LetGo(); // its Up was lost
            if (_quiet.HasValue && Ended) EndQuiet();
            bool due = _timer.Due(t, out var last, out int n);
            var first = due ? last.At(last.word - n + 1) : TapItem.None;
            bool silent = _quiet.HasValue || Held;
            if (!_setupOpen) RefreshKeys(t, due, first, last, n, silent);
            if (_quiet.HasValue) return _quiet;
            return due && !silent && HasStarted(playing) && _timer.Live(_segments, t, n, out double start) ? start : (double?)null;
        }

        private bool HasStarted(bool playing) => playing || HasTaps;

        private void RefreshKeys(double t, bool due, TapItem first, TapItem last, int n, bool silent)
        {
            bool wait = Waiting;
            string key = wait + ":" + Ended + ":" + silent + ":" + n + ":" + first.book + ":" + first.word + ":" + first.thenSurah + ":" + first.thenWord + ":" + HasTaps;
            if (key != _key)
            {
                _key = key;
                var target = first.Target;
                ShowOpener(first.IsOpener ? first.book : 0);
                if (!target.IsNone) BuildAround(target);
                foreach (var e in _lit) { e.RemoveFromClassList("tp-seg"); e.RemoveFromClassList("tp-now"); }
                _lit.Clear();
                for (int i = first.word; due && i <= last.word; i++) // the tap comes at the end of the green word
                {
                    var tile = first.IsOpener ? _openerTiles[i] : _tiles.TryGetValue(i, out var e) ? e : null;
                    if (tile == null) continue;
                    tile.AddToClassList(i == last.word ? "tp-now" : "tp-seg");
                    _lit.Add(tile);
                }
                if (!target.Same(_focusItem)) { _focusItem = target; _follow = true; }
                _focus = !target.IsNone && _tiles.TryGetValue(target.word, out var f) ? f : null;

                _nextIcon?.RemoveFromHierarchy();
                _nextIcon = UIKit.Icon(wait ? "play" : "arrowleft");
                _next.Insert(0, _nextIcon);
                _nextText.text = wait ? (HasTaps ? "Continue" : "Start") : silent ? "Silence" : string.Empty;
                _nextText.style.display = _nextText.text.Length > 0 ? DisplayStyle.Flex : DisplayStyle.None;
                _nextWord.text = due ? (n > 1 ? "\u2026 " : string.Empty) + Words.Word(last).Text : string.Empty;
                _next.SetEnabled(due || wait);
                _prev.SetEnabled(due ? first.word > 0 : HasTaps);
                _addRow.style.display = !Playing && HasTaps ? DisplayStyle.Flex : DisplayStyle.None;
                _auz.EnableInClassList("tp-on", first.book == TapItem.Auzubillah && !silent);
                _bis.EnableInClassList("tp-on", first.book == TapItem.Bismillah && !silent);
                _more.EnableInClassList("tp-on", CaptionPhrases.ByBook(first.book)?.Prayer == true && !silent);
                _silence.EnableInClassList("tp-on", _quiet.HasValue);
                SetText(_where, target.IsNone ? "Surah" : Name(target.book) + " " + Words.Word(target).Ayah);
                SetText(_amount, _timer.Size == 0 ? "Full ayah" : _timer.Size == 1 ? "1 word" : _timer.Size + " words");
            }
            _delete.SetEnabled(_screen.Timeline.SelectedId != null);
            if (_doneStale) MarkDone();
            Follow();
        }

        /// <summary>Keeps the word to tap in the upper part of the list, unless the user is scrolling.</summary>
        private void Follow()
        {
            var port = _list.contentViewport;
            float view = port.layout.height;
            if (_focus == null || !(view > 0f) || !(_focus.layout.height > 0f)) return; // not laid out yet
            float y = _focus.worldBound.yMin - port.worldBound.yMin, offset = _list.scrollOffset.y;
            float max = Mathf.Max(0f, _list.contentContainer.layout.height - view);
            float goal = Mathf.Clamp(offset + y - view * 0.3f, 0f, max);
            if (_jump)
            {
                _jump = _follow = false;
                _glide = float.NaN;
                _list.scrollOffset = new Vector2(0f, goal);
                return;
            }
            if (_follow && Time.realtimeSinceStartup >= _ownScroll)
            {
                _follow = false;
                if (y < view * 0.08f || y + _focus.worldBound.height > view * 0.7f) _glide = goal;
            }
            if (float.IsNaN(_glide)) return;
            float next = Mathf.Lerp(offset, _glide, 1f - Mathf.Exp(-12f * Time.unscaledDeltaTime));
            if (Mathf.Abs(next - _glide) < 0.5f) { next = _glide; _glide = float.NaN; }
            _list.scrollOffset = new Vector2(0f, next);
        }

        /// <summary>The screen shows something else: nothing stays half done.</summary>
        public void Closed()
        {
            _hold = null;
            EndQuiet();
        }
    }
}
