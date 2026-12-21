using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Media;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.UI
{
    /// <summary>
    /// CapCut-style caption timeline: ruler, waveform and the caption track under a FIXED centre
    /// playhead; the content scrolls beneath it. Time here is LOCAL seconds from the clip's source-in.
    ///
    /// Gestures: drag scrubs (the timeline moves at once, the transport follows) and flings; two
    /// fingers zoom; a tap selects a caption (or clears the selection); the selected caption shows
    /// trim grips OUTSIDE its edges that act at once and its words, each as long as it is recited; a tap on
    /// one of them selects that word and the grips resize it (the word beside it gives or takes the time). Only the window around the playhead is built.
    /// </summary>
    public sealed class CaptionTimelineElement : VisualElement
    {
        private const float StripPad = 5f;
        private bool _compact, _markAll;
        private string _markId;

        /// <summary>
        /// The small timeline of the Style, Overlay and Transition tabs: caption blocks and the playhead only. It
        /// scrubs, zooms and picks captions; nothing on it changes a timing.
        /// </summary>
        public bool Compact
        {
            get => _compact;
            set
            {
                if (_compact == value) return;
                EndInteraction();
                _compact = value;
                EnableInClassList("mc-timeline-strip", value);
                _track.style.height = StyleKeyword.Null;
                _structureDirty = true;
                Refresh();
            }
        }

        /// <summary>
        /// Compact: a tap. The caption (null = empty space), and the start of the word tapped when that caption was
        /// already picked (media time, else NaN).
        /// </summary>
        public event Action<ManualCaption, double> CaptionTapped;

        /// <summary>Compact: which captions an edit reaches (every one, or one).</summary>
        public void SetMarks(bool all, string id)
        {
            if (all) id = null;
            if (all == _markAll && id == _markId) return;
            _markAll = all;
            _markId = id;
            if (!_compact) return;
            _structureDirty = true;
            Refresh();
        }

        public const float DefaultPps = 64f, MinPps = 24f, MaxPps = 640f;
        private const float RulerH = 20f, TrackH = 48f, TrackBottom = 2f, TrRowH = 24f, TrRowGap = 2f, TrMinHeight = 124f;
        private const float BarStep = 3f;            // px per waveform bar
        private const float GripZone = 30f;          // hit zone outside each edge (as the main timeline)
        private const float EdgeZone = 56f;          // auto-scroll zone while trimming
        private const float DragSlop = 4f;
        private static readonly Color WaveColour = new Color32(0x8D, 0xBB, 0x9B, 255);

        public event Action ScrubBegan;
        public event Action<double> ScrubMoved;   // local seconds
        public event Action ScrubEnded;
        public event Action<string> SelectionChanged;           // caption id or null
        public event Func<string, bool> TrimBegan;               // caption id -> accepted
        public event Action<CaptionEdge, double> TrimMoved;      // edge, MEDIA seconds
        public event Func<string, int, CaptionEdge, bool> WordTrimBegan; // caption id, cut between two words, held grip -> accepted
        public event Action<double> WordTrimMoved;               // MEDIA seconds
        public event Action<bool> TrimEnded;                     // true = lift (commit), false = cancel

        private readonly VisualElement _track;     // caption segments, translated with time
        private readonly VisualElement _ghost;
        private readonly VisualElement _gripStart, _gripEnd;
        private readonly List<Label> _tickLabels = new List<Label>();
        private TimelineThumbnails.Peaks _peaks;
        private double _peakOffset;                // media time of local 0
        private float _peakRef;                    // loud reference (99th percentile): bars are relative to it
        private float _peakGate;                   // at or below: silence (a gap)
        private double _length;
        private double _time;
        private float _pps = DefaultPps;
        private List<ManualCaption> _captions = new List<ManualCaption>();
        private Func<ManualCaption, List<GlyphRun>> _runsOf = c => new List<GlyphRun>();
        private CaptionScript _script;
        private string _freshId;
        private string _selectedId;
        private double _syncedAt = double.NaN;
        private bool _structureDirty = true;
        private double _sourceIn;

        private Func<ManualCaption, List<(int from, int to)>> _unitsOf = c => new List<(int, int)>();
        private int _wordUnit = -1;                // selected word of the selected caption, -1 = the whole caption

        private sealed class Seg { public VisualElement El, Cells; public string Key; public Label Tr; public string TrText; }
        private readonly Dictionary<string, Seg> _segs = new Dictionary<string, Seg>();

        // gesture state
        private enum Mode { None, Pending, Scrub, Trim, Pinch }
        private Mode _mode;
        private int _pointer = -1, _pointer2 = -1;
        private Vector2 _p1, _p2;
        private float _downX;
        private double _downTime;
        private CaptionEdge _trimEdge;
        private float _trimX, _trimGrab;           // finger x; grabbed edge minus finger, so the edge never jumps to it
        private int _trimCut;                      // 0 = the caption's edge, else the cut between two words
        private bool _trimMoved;
        private bool _autoScrolled;
        private float _pinchDistance, _pinchPps;
        private readonly TimelineFling _fling = new TimelineFling(); // in finger pixels (shared with the main timeline)
        private bool Flinging => _fling.Active;
        private float _lastTick;
        private int _noTouchFrames;

        public CaptionTimelineElement()
        {
            AddToClassList("mc-timeline");
            focusable = false;
            generateVisualContent += OnGenerate;

            _track = UIKit.Element("CaptionTrack", "mc-track", this);
            _track.pickingMode = PickingMode.Ignore;
            _ghost = UIKit.Element("CaptionGhost", "mc-ghost", _track);
            _ghost.pickingMode = PickingMode.Ignore;
            _ghost.style.display = DisplayStyle.None;
            _gripStart = Grip("CaptionGripStart", _track);
            _gripEnd = Grip("CaptionGripEnd", _track);

            var playhead = UIKit.Element("CaptionPlayhead", "mc-playhead", this);
            playhead.pickingMode = PickingMode.Ignore;

            RegisterCallback<GeometryChangedEvent>(_ => { _structureDirty = true; Refresh(); });
            RegisterCallback<PointerDownEvent>(OnDown);
            RegisterCallback<PointerMoveEvent>(OnMove);
            RegisterCallback<PointerUpEvent>(OnUp);
            RegisterCallback<PointerCancelEvent>(OnCancel);
            // Capture taken away (an ancestor, a rebuild): end the gesture cleanly, never stay stuck in it.
            RegisterCallback<PointerCaptureOutEvent>(e => { if (e.pointerId == _pointer || e.pointerId == _pointer2) EndInteraction(); });
            RegisterCallback<DetachFromPanelEvent>(_ => EndInteraction());
            // Animated from the editor's frame (FrameTick), never the UI scheduler: a 16 ms schedule is
            // not locked to the display, so flings and auto-scroll advanced in uneven steps (judder).
        }

        private static VisualElement Grip(string name, VisualElement parent)
        {
            var grip = UIKit.Element(name, "mc-grip", parent);
            grip.pickingMode = PickingMode.Ignore;
            var handle = UIKit.Element("Handle", "mc-grip-handle", grip);
            handle.pickingMode = PickingMode.Ignore;
            UIKit.Element("Bar", "mc-grip-bar", handle).pickingMode = PickingMode.Ignore;
            grip.style.display = DisplayStyle.None;
            return grip;
        }

        private float ViewW => Mathf.Max(1f, contentRect.width);
        /// <summary>The translation row shows under the Quran row when a translation is chosen and there is room.</summary>
        private bool TrRow => !_compact && _translationOf != null && contentRect.height >= TrMinHeight;
        private float TrackTop => _compact ? StripPad : Mathf.Max(RulerH + 24f, contentRect.height - TrackH - TrackBottom - (TrRow ? TrRowGap + TrRowH : 0f));

        /// <summary>True while the finger (or a fling) owns the time: the host's clock is ignored then.</summary>
        public bool Interacting => _mode == Mode.Scrub || _mode == Mode.Trim || _mode == Mode.Pinch || Flinging;
        public bool FingerDown => _pointer != -1;
        public string SelectedId => _selectedId;

        /// <summary>
        /// Ends whatever the finger or a fling was doing (trim kept, scrub/fling ended with its seek), so the
        /// host's clock drives the timeline again. Safe to call any time; used when play starts, on lost
        /// capture and by the no-touch watchdog.
        /// </summary>
        public void EndInteraction()
        {
            var mode = _mode;
            bool flinging = Flinging;
            int p1 = _pointer, p2 = _pointer2;
            _pointer = -1;
            _pointer2 = -1;
            _mode = Mode.None;
            foreach (int id in new[] { p1, p2 })
                if (id != -1 && this.HasPointerCapture(id)) this.ReleasePointer(id);
            _fling.Stop();
            _noTouchFrames = 0;
            if (mode == Mode.Trim) EndTrim(true);
            else if (mode == Mode.Scrub || flinging) ScrubEnded?.Invoke();
        }
        public float PixelsPerSecond => _pps;

        /// <summary>The captioned range: local time 0 = media time <paramref name="sourceIn"/>.</summary>
        public void SetRange(double sourceIn, double length)
        {
            length = Math.Max(0.0, length);
            if (Math.Abs(sourceIn - _sourceIn) < 1e-9 && Math.Abs(length - _length) < 1e-9) return;
            _sourceIn = sourceIn;
            _length = Math.Max(0.0, length);
            _structureDirty = true;
            MarkDirtyRepaint();
        }

        public void SetPeaks(TimelineThumbnails.Peaks peaks, double sourceIn)
        {
            _peaks = peaks;
            _peakOffset = sourceIn;
            _peakRef = 0f;
            _peakGate = 0f;
            if (peaks?.Values != null && peaks.Values.Length > 0)
            {
                var sorted = (float[])peaks.Values.Clone();
                Array.Sort(sorted);
                // Reference = 99th percentile, so one click or clap never flattens the recitation.
                _peakRef = Mathf.Max(1e-4f, sorted[Mathf.Min(sorted.Length - 1, (int)(sorted.Length * 0.99f))]);
                // Noise floor = 20th percentile: room tone between recited words draws as a gap.
                float floor = sorted[(int)(sorted.Length * 0.2f)];
                _peakGate = Mathf.Min(Mathf.Max(floor * 1.25f, _peakRef * 0.03f), _peakRef * 0.5f);
            }
            MarkDirtyRepaint();
        }

        /// <summary>Text of a caption's translation, or null/empty for none. Null function = no translation chosen.</summary>
        private Func<ManualCaption, string> _translationOf;

        public void SetCaptions(List<ManualCaption> captions, Func<ManualCaption, List<GlyphRun>> runsOf,
            CaptionScript script, string freshId, Func<ManualCaption, string> translationOf = null,
            Func<ManualCaption, List<(int from, int to)>> unitsOf = null)
        {
            if (unitsOf != null) _unitsOf = unitsOf;
            _translationOf = translationOf;
            _captions = captions ?? new List<ManualCaption>();
            _runsOf = runsOf ?? (c => new List<GlyphRun>());
            _script = script;
            _freshId = freshId;
            if (_selectedId != null && Find(_selectedId) == null) Select(null);
            _structureDirty = true;
            Refresh();
        }

        /// <summary>The host's clock (local seconds). Ignored while the finger or a fling owns the time.</summary>
        public void SetTime(double local)
        {
            if (Interacting) return;
            if (Math.Abs(local - _time) < 1e-6 && !_structureDirty) return;
            _time = local;
            Refresh();
        }

        public void SetGhost(bool ok, double startLocal)
        {
            if (!ok || _compact || _mode == Mode.Trim)
            {
                _ghost.style.display = DisplayStyle.None;
                return;
            }
            _ghost.style.display = DisplayStyle.Flex;
            _ghost.style.left = (float)(startLocal * _pps);
            _ghost.style.width = Mathf.Max(4f, (float)((_time - startLocal) * _pps) - 2f);
        }

        public void Select(string id)
        {
            if (id == _selectedId) return;
            _selectedId = id;
            _wordUnit = -1;
            _structureDirty = true;
            Refresh();
            SelectionChanged?.Invoke(id);
        }

        private ManualCaption Find(string id)
        {
            if (id == null) return null;
            foreach (var c in _captions) if (c.id == id) return c;
            return null;
        }

        // ---------------------------------------------------------------- layout
        private void Refresh()
        {
            float half = ViewW * 0.5f;
            _track.style.top = TrackTop;
            if (_compact) _track.style.height = Mathf.Max(8f, contentRect.height - 2f * StripPad);
            _track.style.translate = new Translate(half - (float)(_time * _pps), 0f);
            double window = ViewW / _pps; // seconds either side that are kept built
            if (_structureDirty || double.IsNaN(_syncedAt) || Math.Abs(_time - _syncedAt) > window * 0.4)
                SyncSegments(window * 1.6);
            SyncTickLabels(half);
            MarkDirtyRepaint();
        }

        /// <summary>
        /// Segments are pooled by caption id: only captions entering the window are built (their Quran
        /// text filled once), positions are updated in place, and those leaving the window are dropped.
        /// </summary>
        private void SyncSegments(double reach)
        {
            _structureDirty = false;
            _syncedAt = _time;
            double lo = _time - reach, hi = _time + reach;
            var keep = new HashSet<string>();
            VisualElement selected = null;
            foreach (var c in _captions)
            {
                double s = c.start - _sourceIn, e = c.end - _sourceIn;
                if (e < lo || s > hi) continue;
                keep.Add(c.id);
                string key = (int)c.kind + ":" + c.surah + ":" + c.ayah + ":" + c.startWord + "-" + c.endWord + ":" + c.phraseKey + c.phraseWords + ":" + (int)_script;
                if (!_segs.TryGetValue(c.id, out var seg))
                {
                    seg = new Seg { El = UIKit.Element("Seg_" + c.id, "mc-seg", _track) };
                    seg.El.pickingMode = PickingMode.Ignore;
                    _segs[c.id] = seg;
                }
                if (seg.Key != key)
                {
                    seg.Key = key;
                    FillSegment(seg.El, c);
                    seg.Cells = null;
                }
                seg.El.style.left = (float)(s * _pps);
                seg.El.style.width = Mathf.Max(4f, (float)((e - s) * _pps) - 2f);
                if (c.kind == ManualCaptionKind.Silence) seg.El[0].style.display = (e - s) * _pps > 44f ? DisplayStyle.Flex : DisplayStyle.None;
                seg.El.EnableInClassList("mc-fresh", c.id == _freshId);
                bool isSelected = c.id == _selectedId && !(_compact && _markAll);
                seg.El.EnableInClassList("mc-seg-target", _compact && c.kind != ManualCaptionKind.Silence && (_markAll || c.id == _markId));
                seg.El.EnableInClassList("mc-seg-selected", isSelected);
                if (isSelected) selected = seg.El;
                SyncCells(seg, c, isSelected, (float)(s * _pps));
                SyncTranslationRow(seg, c, (float)(s * _pps), Mathf.Max(4f, (float)((e - s) * _pps) - 2f), isSelected);
            }
            var drop = new List<string>();
            foreach (var pair in _segs) if (!keep.Contains(pair.Key)) drop.Add(pair.Key);
            foreach (var id in drop)
            {
                _segs[id].El.RemoveFromHierarchy();
                _segs[id].Tr?.RemoveFromHierarchy();
                _segs.Remove(id);
            }
            selected?.BringToFront();
            foreach (var c in _captions) // a silence lies on top of the tapped segment that holds it
                if (c.kind == ManualCaptionKind.Silence && _segs.TryGetValue(c.id, out var silence)) silence.El.BringToFront();
            PlaceGrips();
            _ghost.BringToFront();
            _gripStart.BringToFront();
            _gripEnd.BringToFront();
        }

        /// <summary>
        /// The selected caption shows its words where they are recited (time runs left to right, so the first word
        /// is on the left); any other caption shows its text as written.
        /// </summary>
        private void SyncCells(Seg seg, ManualCaption c, bool selected, float segLeft)
        {
            var units = selected ? _unitsOf(c) : null;
            bool show = units != null && units.Count > 1;
            var words = seg.El.Q("Words");
            if (words != null) words.style.display = show ? DisplayStyle.None : DisplayStyle.Flex;
            if (!show)
            {
                seg.Cells?.RemoveFromHierarchy();
                seg.Cells = null;
                if (selected) _wordUnit = -1;
                return;
            }
            if (_wordUnit >= units.Count) _wordUnit = -1;
            if (seg.Cells == null) seg.Cells = BuildCells(seg.El, _runsOf(c), units.Count);
            var edges = CaptionWords.Edges(c);
            var ends = CaptionWords.Ends(c, edges); // a silence between two words stays empty
            for (int k = 0; k < units.Count; k++)
            {
                var cell = seg.Cells[k];
                float a = (float)((edges[units[k].from] - _sourceIn) * _pps) - segLeft, b = (float)((ends[units[k].to] - _sourceIn) * _pps) - segLeft;
                if (k == units.Count - 1) b -= 4f; // the block ends 2 px early, inside its border
                cell.style.left = a - 2f; // inside the caption's 2 px border
                cell.style.width = Mathf.Max(2f, b - a);
                cell.EnableInClassList("mc-cell-on", k == _wordUnit && !_compact);
                FitCell(cell, b - a);
            }
        }

        private VisualElement BuildCells(VisualElement seg, List<GlyphRun> runs, int count)
        {
            var cells = UIKit.Element("Cells", "mc-cells", seg);
            cells.pickingMode = PickingMode.Ignore;
            for (int k = 0; k < count; k++)
            {
                var cell = UIKit.Element("Word_" + k, k == 0 ? "mc-cell mc-cell-first" : "mc-cell", cells);
                cell.pickingMode = PickingMode.Ignore;
                if (k >= runs.Count) continue;
                cell.Add(CellWord(runs[k]));
                if (k == count - 1 && runs.Count > count) cell.Add(CellWord(runs[count])); // the ayah sign
            }
            return cells;
        }

        private const float CellFont = 17f, MinCellFont = 7f;

        private Label CellWord(GlyphRun run)
        {
            var label = QuranText.Word(run, _script, "mc-seg-word", CellFont);
            // Its width at full size, measured once: FitCell shrinks the text to the word's own block.
            label.RegisterCallback<GeometryChangedEvent>(e =>
            {
                if (label.userData != null || e.newRect.width <= 0f) return;
                label.userData = e.newRect.width;
                var cell = label.parent;
                if (cell != null) FitCell(cell, cell.resolvedStyle.width);
            });
            return label;
        }

        private static void FitCell(VisualElement cell, float width)
        {
            float natural = 0f;
            foreach (var child in cell.Children())
            {
                if (!(child.userData is float w)) return;
                natural += w;
            }
            if (natural <= 0f || float.IsNaN(width)) return;
            float size = Mathf.Clamp(CellFont * (width - 8f) / natural, MinCellFont, CellFont);
            foreach (var child in cell.Children()) child.style.fontSize = size;
        }

        /// <summary>The edges the grips hold: the selected word, or the whole selected caption (media seconds).</summary>
        private void GripEdges(ManualCaption c, out double start, out double end, out int startCut, out int endCut)
        {
            start = c.start; end = c.end; startCut = endCut = 0;
            if (_wordUnit < 0) return;
            var units = _unitsOf(c);
            if (_wordUnit >= units.Count) return;
            var (from, to) = units[_wordUnit];
            var edges = CaptionWords.Edges(c);
            start = edges[from];
            end = CaptionWords.Ends(c, edges)[to];
            startCut = from;                                     // 0 = the caption's own start
            endCut = to + 1 < edges.Length - 1 ? to + 1 : 0;     // 0 = the caption's own end
        }

        /// <summary>The translation segment right under the Quran one: same timing, own text.</summary>
        private void SyncTranslationRow(Seg seg, ManualCaption c, float left, float width, bool selected)
        {
            string text = TrRow && c.kind != ManualCaptionKind.Silence ? _translationOf(c) : null;
            if (string.IsNullOrEmpty(text))
            {
                if (seg.Tr != null) { seg.Tr.RemoveFromHierarchy(); seg.Tr = null; seg.TrText = null; }
                return;
            }
            if (seg.Tr == null)
            {
                seg.Tr = new Label { pickingMode = PickingMode.Ignore, enableRichText = false };
                seg.Tr.AddToClassList("mc-tr-seg");
                _track.Add(seg.Tr);
            }
            if (seg.TrText != text) { seg.TrText = text; seg.Tr.text = text; }
            seg.Tr.style.top = TrackH + TrRowGap;
            seg.Tr.style.height = TrRowH;
            seg.Tr.style.left = left;
            seg.Tr.style.width = width;
            seg.Tr.EnableInClassList("mc-seg-selected", selected);
        }

        private void FillSegment(VisualElement seg, ManualCaption c)
        {
            seg.Clear();
            seg.EnableInClassList("mc-words", c.kind == ManualCaptionKind.Words);
            seg.EnableInClassList("mc-phrase", c.kind == ManualCaptionKind.Phrase);
            seg.EnableInClassList("mc-silence", c.kind == ManualCaptionKind.Silence);
            if (c.kind == ManualCaptionKind.Silence)
            {
                var label = new Label("silence") { pickingMode = PickingMode.Ignore };
                label.AddToClassList("mc-seg-silence-text");
                seg.Add(label);
            }
            else
            {
                var words = UIKit.Element("Words", "mc-seg-words", seg);
                words.pickingMode = PickingMode.Ignore;
                QuranText.Fill(words, _runsOf(c), _script, 17f, "mc-seg-word");
            }
            if (c.kind == ManualCaptionKind.Words && c.startWord == 0)
            {
                var tag = new Label("v" + c.ayah) { pickingMode = PickingMode.Ignore };
                tag.AddToClassList("mc-vtag");
                seg.Add(tag);
            }
        }

        private void PlaceGrips()
        {
            var c = Find(_selectedId);
            bool show = c != null && !_compact;
            _gripStart.style.display = show ? DisplayStyle.Flex : DisplayStyle.None;
            _gripEnd.style.display = show ? DisplayStyle.Flex : DisplayStyle.None;
            if (!show) return;
            GripEdges(c, out double from, out double to, out _, out _);
            float s = (float)((from - _sourceIn) * _pps), e = (float)((to - _sourceIn) * _pps);
            _gripStart.style.left = s - GripZone;
            _gripEnd.style.left = Mathf.Max(s + 4f, e - 2f);
            _gripStart.EnableInClassList("mc-grip-active", _mode == Mode.Trim && _trimEdge == CaptionEdge.Start);
            _gripEnd.EnableInClassList("mc-grip-active", _mode == Mode.Trim && _trimEdge == CaptionEdge.End);
        }

        // ---------------------------------------------------------------- waveform + ruler
        /// <summary>Bar k covers local time [k*dt, (k+1)*dt): a fixed TIME grid, so scrolling never changes a bar.</summary>
        public static int BarIndex(double local, double dt) => (int)Math.Floor(local / dt + 1e-9);

        private void OnGenerate(MeshGenerationContext mgc)
        {
            float w = contentRect.width, h = contentRect.height;
            if (_compact || w < 2f || h < 8f) return;
            float half = w * 0.5f;
            var p = mgc.painter2D;

            // Waveform from the media's own sound (an audio file, or the audio decoded out of a video).
            // Each bar is the loudest sample of ITS time span; at or below the noise floor it is a gap.
            // No peaks (yet): nothing is drawn, never a guess.
            float top = RulerH + 4f, bottom = TrackTop - 4f;
            float mid = (top + bottom) * 0.5f, maxHalf = Mathf.Max(4f, (bottom - top) * 0.5f);
            if (_peaks != null && _peaks.Values != null && _peaks.Values.Length > 0 && _peakRef > 1e-4f)
            {
                double dt = BarStep / _pps;
                double bps = _peaks.Values.Length / Math.Max(0.001, _peaks.Seconds);
                int n = _peaks.Values.Length;
                double t0 = Math.Max(0.0, _time - half / _pps), t1 = Math.Min(_length, _time + half / _pps);
                int k0 = BarIndex(t0, dt), k1 = BarIndex(t1, dt);
                float range = Mathf.Max(1e-4f, _peakRef - _peakGate);
                p.lineWidth = BarStep * 0.66f;
                p.lineCap = LineCap.Butt;
                p.strokeColor = WaveColour;
                p.BeginPath();
                for (int k = k0; k <= k1; k++)
                {
                    double a = k * dt + _peakOffset, b = (k + 1) * dt + _peakOffset;
                    int i0 = (int)Math.Floor(a * bps), i1 = (int)Math.Ceiling(b * bps) - 1;
                    if (i1 < i0) i1 = i0;
                    if (i0 >= n || i1 < 0) continue;
                    i0 = Math.Max(0, i0); i1 = Math.Min(n - 1, i1);
                    float pk = 0f;
                    for (int i = i0; i <= i1; i++) pk = Mathf.Max(pk, _peaks.Values[i]);
                    if (pk <= _peakGate) continue; // silence: a gap
                    float bh = Mathf.Clamp((pk - _peakGate) / range, 0.04f, 1f) * maxHalf;
                    float x = half + (float)(((k + 0.5) * dt - _time) * _pps);
                    p.MoveTo(new Vector2(x, mid - bh));
                    p.LineTo(new Vector2(x, mid + bh));
                }
                p.Stroke();
            }

            // ruler ticks
            double step = TickStep(_pps);
            p.lineWidth = 1f;
            p.lineCap = LineCap.Butt;
            p.strokeColor = new Color(0.36f, 0.36f, 0.40f, 1f);
            p.BeginPath();
            double r0 = Math.Max(0.0, _time - half / _pps), r1 = Math.Min(_length, _time + half / _pps);
            long first = (long)Math.Ceiling(r0 / step - 1e-9), last = (long)Math.Floor(r1 / step + 1e-9);
            for (long i = first; i <= last && i - first < 400; i++)
            {
                float x = half + (float)((i * step - _time) * _pps);
                bool big = i % 2 == 0;
                p.MoveTo(new Vector2(x, RulerH - (big ? 10f : 6f)));
                p.LineTo(new Vector2(x, RulerH));
            }
            p.Stroke();
        }

        /// <summary>Tick spacing for a zoom: the smallest step that keeps ticks at least ~36 px apart.</summary>
        public static double TickStep(float pps)
        {
            double[] steps = { 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60 };
            foreach (double s in steps) if (s * pps >= 36f) return s;
            return 60;
        }

        private void SyncTickLabels(float half)
        {
            double step = TickStep(_pps);
            double r0 = Math.Max(0.0, _time - half / _pps), r1 = Math.Min(_length, _time + half / _pps);
            long first = (long)Math.Ceiling(r0 / step - 1e-9), last = (long)Math.Floor(r1 / step + 1e-9);
            int used = 0;
            if (_compact) last = first - 1; // no ruler
            for (long i = first; i <= last && i - first < 400; i++)
            {
                if (i % 2 != 0) continue;
                Label label;
                if (used < _tickLabels.Count) label = _tickLabels[used];
                else
                {
                    label = new Label { pickingMode = PickingMode.Ignore };
                    label.AddToClassList("mc-tick");
                    Add(label);
                    _tickLabels.Add(label);
                }
                label.style.display = DisplayStyle.Flex;
                label.style.left = half + (float)((i * step - _time) * _pps) + 3f;
                double shown = i * step + _sourceIn;
                int m = (int)(shown / 60);
                double sec = shown - m * 60;
                string text = step < 1 ? m + ":" + sec.ToString("00.0") : m + ":" + ((int)Math.Round(sec)).ToString("00");
                if (label.text != text) label.text = text;
                used++;
            }
            for (int i = used; i < _tickLabels.Count; i++) _tickLabels[i].style.display = DisplayStyle.None;
        }

        // ---------------------------------------------------------------- gestures
        private double LocalAt(float x) => _time + (x - ViewW * 0.5f) / _pps;

        private void OnDown(PointerDownEvent e)
        {
            Vector2 local = this.WorldToLocal(e.position);
            // Android gives every touch a new id and an Up can be missed: with no other finger really
            // on the screen, a stale gesture is ended before this one starts.
            if (_pointer != -1 && Application.isMobilePlatform && Input.touchCount <= 1) EndInteraction();
            if (_pointer != -1 && _pointer2 == -1 && e.pointerId != _pointer)
            {
                // Second finger: pinch zoom (a scrub or trim in progress ends first).
                if (_mode == Mode.Trim) EndTrim(true);
                if (_mode == Mode.Scrub) EndScrub();
                _pointer2 = e.pointerId;
                _p2 = local;
                this.CapturePointer(e.pointerId);
                _mode = Mode.Pinch;
                _pinchDistance = Mathf.Max(8f, Vector2.Distance(_p1, _p2));
                _pinchPps = _pps;
                e.StopPropagation();
                return;
            }
            if (_pointer != -1) return;
            if (Flinging) StopFling();
            _pointer = e.pointerId;
            _p1 = local;
            _downX = local.x;
            _downTime = _time;
            _fling.ClearSamples();
            this.CapturePointer(e.pointerId);
            e.StopPropagation();

            // A grip of the selected caption acts at once.
            var sel = Find(_selectedId);
            if (sel != null && !_compact && local.y >= TrackTop - 12f)
            {
                float half = ViewW * 0.5f;
                GripEdges(sel, out double from, out double to, out int startCut, out int endCut);
                float sx = half + (float)((from - _sourceIn - _time) * _pps);
                float ex = half + (float)((to - _sourceIn - _time) * _pps);
                CaptionEdge? edge = null;
                if (local.x >= sx - GripZone && local.x < sx + 2f) edge = CaptionEdge.Start;
                else if (local.x > ex - 2f && local.x <= ex + GripZone) edge = CaptionEdge.End;
                int cut = edge == CaptionEdge.Start ? startCut : endCut;
                if (edge.HasValue && ((cut > 0 ? WordTrimBegan?.Invoke(sel.id, cut, edge.Value) : TrimBegan?.Invoke(sel.id)) ?? false))
                {
                    _trimCut = cut;
                    _trimGrab = (edge == CaptionEdge.Start ? sx : ex) - local.x;
                    _trimMoved = false;
                    _mode = Mode.Trim;
                    _trimEdge = edge.Value;
                    _trimX = local.x;
                    _autoScrolled = false;
                    _ghost.style.display = DisplayStyle.None;
                    PlaceGrips();
                    return;
                }
            }
            _mode = Mode.Pending;
        }

        private void OnMove(PointerMoveEvent e)
        {
            Vector2 local = this.WorldToLocal(e.position);
            if (e.pointerId == _pointer2 && _mode == Mode.Pinch) { _p2 = local; Pinch(); e.StopPropagation(); return; }
            if (e.pointerId != _pointer) return;
            _p1 = local;
            switch (_mode)
            {
                case Mode.Pinch: Pinch(); break;
                case Mode.Trim:
                    _trimX = local.x;
                    if (!_trimMoved && Mathf.Abs(local.x - _downX) <= DragSlop) break;
                    _trimMoved = true;
                    ApplyTrimAtFinger();
                    break;
                case Mode.Pending:
                    if (Mathf.Abs(local.x - _downX) <= DragSlop) return;
                    _mode = Mode.Scrub;
                    _downX = local.x; // no jump on the slop
                    _downTime = _time;
                    ScrubBegan?.Invoke();
                    goto case Mode.Scrub;
                case Mode.Scrub:
                    SetLocalTime(_downTime - (local.x - _downX) / _pps);
                    _fling.AddSample(Time.realtimeSinceStartup, local.x);
                    break;
            }
            e.StopPropagation();
        }

        private void OnUp(PointerUpEvent e)
        {
            if (e.pointerId == _pointer2 || (e.pointerId == _pointer && _mode == Mode.Pinch))
            {
                EndPinch();
                e.StopPropagation();
                return;
            }
            if (e.pointerId != _pointer) return;
            Vector2 local = this.WorldToLocal(e.position);
            var mode = _mode;
            Release();
            if (mode == Mode.Trim)
            {
                bool still = !_trimMoved;
                EndTrim(!still);
                // A still tap on a word's grip is a tap on the word under it: short words sit under their neighbour's grip.
                if (still && (_wordUnit >= 0 || (Find(_selectedId) is ManualCaption held && _unitsOf(held).Count == 0))) TapAt(local);
            }
            else if (mode == Mode.Scrub) StartFlingOrEnd();
            else if (mode == Mode.Pending) TapAt(local);
            e.StopPropagation();
        }

        private void OnCancel(PointerCancelEvent e)
        {
            if (e.pointerId == _pointer2 || (e.pointerId == _pointer && _mode == Mode.Pinch)) { EndPinch(); return; }
            if (e.pointerId != _pointer) return;
            var mode = _mode;
            Release();
            if (mode == Mode.Trim) EndTrim(false);
            else if (mode == Mode.Scrub) EndScrub();
        }

        private void Release()
        {
            int id = _pointer;
            _pointer = -1;
            _mode = Mode.None;
            if (id != -1 && this.HasPointerCapture(id)) this.ReleasePointer(id);
        }

        private void SetLocalTime(double t)
        {
            t = Math.Max(0.0, Math.Min(_length, t));
            _time = t;
            Refresh();
            ScrubMoved?.Invoke(t);
        }

        private void EndScrub()
        {
            if (_mode == Mode.Scrub) _mode = Mode.None;
            ScrubEnded?.Invoke();
        }

        private void TapAt(Vector2 local)
        {
            if (_compact) { TapStrip(LocalAt(local.x) + _sourceIn); return; }
            if (local.y < TrackTop - 12f) { Select(null); return; }
            double media = LocalAt(local.x) + _sourceIn;
            foreach (var c in _captions)
                if (media >= c.start && media < c.end)
                {
                    if (c.id != _selectedId) { Select(c.id); return; }
                    // Tap on the selected caption: the word under the finger; the same word again = the whole caption.
                    int unit = UnitAt(c, media);
                    if (unit < 0) { Select(null); return; }
                    _wordUnit = unit == _wordUnit ? -1 : unit;
                    _structureDirty = true;
                    Refresh();
                    return;
                }
            Select(null);
        }

        private void TapStrip(double media)
        {
            ManualCaption hit = null;
            foreach (var c in _captions)
                if (media >= c.start && media < c.end && c.kind != ManualCaptionKind.Silence) { hit = c; break; }
            double word = double.NaN;
            if (hit != null && !_markAll && hit.id == _selectedId)
            {
                int unit = UnitAt(hit, media);
                if (unit >= 0) word = CaptionWords.Edges(hit)[_unitsOf(hit)[unit].from];
            }
            Select(hit?.id);
            CaptionTapped?.Invoke(hit, word);
        }

        private int UnitAt(ManualCaption c, double media)
        {
            var units = _unitsOf(c);
            if (units.Count < 2) return -1;
            var edges = CaptionWords.Edges(c);
            for (int k = 0; k < units.Count; k++) if (media < edges[units[k].to + 1]) return k;
            return units.Count - 1;
        }

        // ---- trim ----
        private void ApplyTrimAtFinger()
        {
            double media = Math.Max(_sourceIn, Math.Min(_sourceIn + _length, LocalAt(_trimX + _trimGrab) + _sourceIn));
            if (_trimCut > 0) WordTrimMoved?.Invoke(media);
            else TrimMoved?.Invoke(_trimEdge, media);
            _structureDirty = true;
            Refresh();
        }

        private void EndTrim(bool commit)
        {
            if (_mode == Mode.Trim) _mode = Mode.None;
            TrimEnded?.Invoke(commit);
            if (_autoScrolled) ScrubEnded?.Invoke();
            _autoScrolled = false;
            _structureDirty = true;
            Refresh();
        }

        // ---- pinch zoom (transient: never saved, never undone) ----
        private void Pinch()
        {
            float d = Mathf.Max(8f, Vector2.Distance(_p1, _p2));
            float pps = Mathf.Clamp(_pinchPps * d / _pinchDistance, MinPps, MaxPps);
            if (Mathf.Approximately(pps, _pps)) return;
            _pps = pps;
            _structureDirty = true;
            Refresh();
        }

        private void EndPinch()
        {
            int p1 = _pointer, p2 = _pointer2;
            _pointer = -1;
            _pointer2 = -1;
            _mode = Mode.None;
            foreach (int id in new[] { p1, p2 })
                if (id != -1 && this.HasPointerCapture(id)) this.ReleasePointer(id);
        }

        // ---- fling + edge auto-scroll, one tick per frame ----
        private void StartFlingOrEnd()
        {
            float now = Time.realtimeSinceStartup;
            if (_fling.TryStart(now))
            {
                _lastTick = now;
                return;
            }
            EndScrub();
        }

        /// <summary>The glide ended on its own (speed or edge): close the scrub once.</summary>
        private void FinishFling()
        {
            _fling.Stop();
            ScrubEnded?.Invoke();
        }

        private void StopFling()
        {
            if (!Flinging) return;
            _fling.Stop();
            ScrubEnded?.Invoke();
        }

        /// <summary>Once per rendered frame (host: ManualCaptionView.Tick): fling, edge auto-scroll, watchdog.</summary>
        public void FrameTick()
        {
            float now = Time.realtimeSinceStartup;
            float dt = Mathf.Clamp(now - _lastTick, 0f, 0.05f);
            _lastTick = now;
            // Watchdog (device only): a gesture whose finger is gone (missed Up) would hold the clock
            // forever and the playhead would stop following playback.
            if (Application.isMobilePlatform && _pointer != -1)
            {
                _noTouchFrames = Input.touchCount == 0 ? _noTouchFrames + 1 : 0;
                if (_noTouchFrames >= 3) { EndInteraction(); return; }
            }
            if (Flinging)
            {
                // Finger pixels to the right = earlier time (content follows the finger).
                double t = _time - _fling.Step(dt) / _pps;
                bool atEdge = t <= 0.0 || t >= _length;
                SetLocalTime(t);
                if (atEdge || !_fling.Active) FinishFling();
                return;
            }
            if (_mode == Mode.Trim)
            {
                float w = ViewW;
                float dir = _trimX < EdgeZone ? -1f : _trimX > w - EdgeZone ? 1f : 0f;
                if (dir == 0f || !_trimMoved) return;
                float depth = dir < 0 ? (EdgeZone - _trimX) / EdgeZone : (_trimX - (w - EdgeZone)) / EdgeZone;
                float pxPerSecond = Mathf.Lerp(120f, 700f, Mathf.Clamp01(depth));
                if (!_autoScrolled) { _autoScrolled = true; ScrubBegan?.Invoke(); }
                double before = _time;
                SetLocalTime(_time + dir * pxPerSecond * dt / _pps);
                if (Math.Abs(_time - before) > 1e-9) ApplyTrimAtFinger();
            }
        }
    }
}
