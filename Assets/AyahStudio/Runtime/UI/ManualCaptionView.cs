using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Core;
using AyahStudio.Editor;
using AyahStudio.Media;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.UI
{
    /// <summary>What the manual caption screen needs from the editor. Implemented by EditorView.</summary>
    public interface ICaptionHost
    {
        ProjectDocument Document { get; }
        /// <summary>The picked clip, or null when none was picked or it no longer exists.</summary>
        TimelineClip ActiveClip { get; }
        string ActiveClipName { get; }
        MediaKind ActiveMediaKind { get; }
        string ActiveMediaPath { get; }
        MonoBehaviour Runner { get; }
        double TimelineTime { get; }
        bool Playing { get; }
        void BeginScrub();
        void ScrubTo(double timeline);
        void EndScrub();
        void SeekTo(double timeline);
        /// <summary>Caption-mode playback speed (1 = normal). Reset to 1 when the section closes.</summary>
        double Speed { get; }
        void SetSpeed(double speed);
        /// <summary>Move only the playhead (decoder keeps its last frame): used for the clip's very end.</summary>
        void ParkAt(double timeline);
        void TogglePlay();
        /// <summary>Captions, placement or script changed: save and repaint.</summary>
        void Edited();
        void PickMedia();
        /// <summary>The preview's caption frames (the Style panel reads and moves them).</summary>
        CaptionOverlay Overlay { get; }
        /// <summary>Stores a placement made in the Style panel, for every caption or the one on screen.</summary>
        void Place(CaptionPlacement placement, bool allCaptions, bool undoPoint);
        /// <summary>Eyedropper: the colour under the next tap on the preview, as "#RRGGBB".</summary>
        void PickColour(Action<string> picked);
        /// <summary>The picture under the captions without its effects (null = none): what the effect boxes show.</summary>
        Texture RawPicture { get; }
        PanelSettings Panel { get; }
        /// <summary>Plays one part of the caption's transition or word by word effect once on the paused preview.</summary>
        void ShowMotion(CaptionPart part);
        /// <summary>The Captions / Style tab changed: each has its own preview size.</summary>
        void ModeChanged();
        /// <summary>Audio captioning: what shows behind the captions (black, colour, image, video).</summary>
        void ShowBackground();
        /// <summary>AI Captions: listen to the picked clip on the phone and caption it.</summary>
        void StartAiCaptions();
        void CloseSection();
        void Notice(string title, string message);
        /// <summary>True while this pointer is really down (editor root tracking): ends gestures whose Up was lost.</summary>
        bool FingerDown(int pointerId);
        /// <summary>Tap captions: something worth saving changed, the captions themselves did not.</summary>
        void Keep();
        /// <summary>The phone can find the recited ayah by itself.</summary>
        bool CanFindStart { get; }
        /// <summary>Listens to the start of the picked clip; done gets null when it failed.</summary>
        void FindStart(Action<float> progress, Action<FoundStart> done);
        void CancelFindStart();
        /// <summary>Style, Overlay, Transition tabs: height of the small caption timeline, 0 = closed (transient).</summary>
        float StripHeight { get; set; }
    }

    /// <summary>
    /// The captions screen body, top to bottom: the caption timeline (its height set by the editor's preview/timeline
    /// divider, may be hidden), then the FIXED editor: transport, the tabs, and the tab's panel. The Captions tab has two
    /// states: the words being tapped (<see cref="TapPanel"/>), and the captions made of them (<see cref="CaptionGroupPanel"/>).
    /// </summary>
    public sealed class ManualCaptionView
    {
        public VisualElement Root { get; }

        private readonly ICaptionHost _host;
        private readonly CaptionOverlayFeeder _feeder;
        private ManualCaptionSession _session;
        private CaptionClipMap _map;
        private TimelineClip _clip;
        private ScriptText _script;

        private Label _toast;
        private Button _undo, _redo, _delete, _play, _back3, _speed;
        private Label _speedLabel, _timeLabel;
        private TapPanel _tap;
        private TapTake _take;
        private CaptionGroupPanel _groups;
        private bool _tapping;                     // the Captions tab shows the words to tap
        private VisualElement _editor, _progress, _progressFill, _progressThumb;
        public static readonly double[] Speeds = { 0.5, 0.75, 1.0, 1.25, 1.5, 2.0 };
        private CaptionTimelineElement _timeline;
        private CaptionStylePanel _style;
        private Button _modeCaptions, _modeStyle, _modeOverlay, _modeTransition, _modeWords, _styleUndo, _styleRedo, _ai;
        private OverlayPanel _overlayPanel;
        private TransitionPanel _transitionPanel;
        private WordPanel _wordPanel;
        private enum Tab { Captions, Style, Overlay, Transition, Words, Templates }
        private TemplatePanel _templatePanel;
        private Button _modeTemplates;
        private static Tab _tab;
        /// <summary>Any tab but Captions: settings under a small caption timeline that picks captions (never times them).</summary>
        private static bool _styleMode => _tab != Tab.Captions;

        /// <summary>
        /// False in the Style, Overlay and Transition tabs: tapping the preview there only deselects (it never plays the
        /// video; the play button does). The Captions tab keeps tap-to-play.
        /// </summary>
        public bool PreviewTapPlays => !_styleMode;
        public bool StyleMode => _styleMode;
        private IVisualElementScheduledItem _toastHide;
        private bool _playShown, _wasPlaying;
        private bool _scrubbing;

        public ManualCaptionView(ICaptionHost host, CaptionOverlayFeeder feeder)
        {
            _host = host;
            _feeder = feeder;
            Root = UIKit.Element("ManualCaption", "mc-root");
            Build();
        }

        private CaptionScript ScriptChoice => QuranText.Choice(_host.Document.captionScript);

        // ---------------------------------------------------------------- build
        private void Build()
        {
            _clip = _host.ActiveClip;
            if (_clip == null)
            {
                BuildEmpty();
                return;
            }
            _map = new CaptionClipMap(_clip);
            _script = QuranText.Script(ScriptChoice);
            _session = new ManualCaptionSession(_host.Document, _clip.id, _script)
            { Floor = _map.SourceIn, Ceiling = _map.SourceOut };

            // 1. Caption timeline, edge to edge.
            _timeline = new CaptionTimelineElement { name = "CaptionTimeline" };
            Root.Add(_timeline);
            _timeline.SetRange(_map.SourceIn, _map.Length);
            _timeline.ScrubBegan += () => { _scrubbing = true; _host.BeginScrub(); };
            _timeline.ScrubMoved += local => _host.ScrubTo(_map.ToTimeline(_map.ClampMedia(_map.SourceIn + local)));
            _timeline.ScrubEnded += () => { _scrubbing = false; _host.EndScrub(); UserMoved(); };
            _timeline.SelectionChanged += _ => { if (_groups != null && !_tapping) RefreshGroups(); };
            _timeline.TrimBegan += id => _tapping ? _tap.BeginTrim(id) : _session.BeginTrim(id);
            _timeline.TrimMoved += (edge, media) =>
            {
                if (_tapping) _tap.MoveTrim(edge, media);
                else _session.ApplyTrim(edge, media); // saved on lift (AfterEdit)
            };
            _timeline.WordTrimBegan += (id, cut, edge) => _session.BeginWordTrim(id, cut, edge);
            _timeline.WordTrimMoved += media => _session.ApplyWordTrim(media);
            _timeline.TrimEnded += commit =>
            {
                if (_tapping) { _tap.EndTrim(commit); return; }
                if (commit) _session.CommitTrim();
                else _session.AbortTrim();
                AfterEdit();
            };
            _timeline.CaptionTapped += StripTapped;

            // 1a. Under the small timeline of the other tabs: a drag resizes it, a tap closes or opens it.
            _stripGrip = UIKit.Element("McStripGrip", "mc-strip-grip", Root);
            UIKit.Element("Handle", "grab-handle", _stripGrip).pickingMode = PickingMode.Ignore;
            _stripArrow = UIKit.Icon("next");
            _stripArrow.pickingMode = PickingMode.Ignore;
            _stripArrow.AddToClassList("mc-strip-arrow");
            _stripGrip.Add(_stripArrow);
            _stripGrip.RegisterCallback<PointerDownEvent>(OnStripGripDown);
            _stripGrip.RegisterCallback<PointerMoveEvent>(OnStripGripMove);
            _stripGrip.RegisterCallback<PointerUpEvent>(e =>
            {
                if (e.pointerId != _stripPointer) return;
                bool tap = !_stripMoved;
                EndStripGrip();
                if (tap) ToggleStrip();
            });
            _stripGrip.RegisterCallback<PointerCancelEvent>(e => { if (e.pointerId == _stripPointer) EndStripGrip(); });
            _stripGrip.RegisterCallback<PointerCaptureOutEvent>(e => { if (e.pointerId == _stripPointer) EndStripGrip(); });

            _editor = UIKit.Element("McEditor", "mc-editor", Root);

            // 2. Transport: play, progress through the media, time, speed.
            var transport = UIKit.Element("McTransport", "mc-transport", _editor);
            _play = UIKit.IconButton("Play", "play", PlayPressed);
            _play.name = "McPlay";
            _play.AddToClassList("mc-play");
            transport.Add(_play);
            _back3 = UIKit.IconButton("Back 3 seconds", "rewind", () => SeekMedia(MediaNow() - 3.0, keepPlaying: true));
            _back3.name = "McBack3";
            _back3.AddToClassList("mc-play");
            _back3.AddToClassList("mc-back3");
            transport.Add(_back3);
            _progress = UIKit.Element("McProgress", "mc-progress", transport);
            var track = UIKit.Element("Track", "mc-progress-track", _progress);
            track.pickingMode = PickingMode.Ignore;
            _progressFill = UIKit.Element("Fill", "mc-progress-fill", track);
            _progressFill.pickingMode = PickingMode.Ignore;
            _progressThumb = UIKit.Element("Thumb", "mc-progress-thumb", _progress);
            _progressThumb.pickingMode = PickingMode.Ignore;
            _progress.RegisterCallback<PointerDownEvent>(OnProgressDown);
            _progress.RegisterCallback<PointerMoveEvent>(OnProgressMove);
            _progress.RegisterCallback<PointerUpEvent>(e => { if (e.pointerId == _progressPointer) EndProgress(); });
            _progress.RegisterCallback<PointerCancelEvent>(e => { if (e.pointerId == _progressPointer) EndProgress(); });
            _progress.RegisterCallback<PointerCaptureOutEvent>(e => { if (e.pointerId == _progressPointer) EndProgress(); });
            _timeLabel = UIKit.Text("0:00", "mc-time-text", transport);
            _timeLabel.name = "McTime";
            _speed = new Button(ShowSpeedPicker) { name = "McSpeed", tooltip = "Playback speed" };
            _speed.AddToClassList("button");
            _speed.AddToClassList("mc-speed");
            _speedLabel = UIKit.Text(SpeedText(_host.Speed), "mc-speed-text", _speed);
            transport.Add(_speed);

            // 1b. Mode: make captions, or style them (the preview stays live in both).
            var modes = UIKit.Element("McModes", "st-modes", _editor);
            var modeSeg = UIKit.Element("McModeSeg", "st-seg", modes);
            Button ModeButton(Tab tab, string icon)
            {
                var b = new Button(() => { SetTab(tab); _host.ModeChanged(); }) { name = "McMode" + tab, tooltip = tab.ToString() };
                b.Add(UIKit.Icon(icon));
                b.AddToClassList("st-seg-btn");
                modeSeg.Add(b);
                return b;
            }
            _modeCaptions = ModeButton(Tab.Captions, "captions");
            _modeStyle = ModeButton(Tab.Style, "style");
            _modeOverlay = ModeButton(Tab.Overlay, "effects");
            _modeTransition = ModeButton(Tab.Transition, "transition");
            _modeWords = ModeButton(Tab.Words, "words");
            _modeTemplates = ModeButton(Tab.Templates, "templates");
            _modeOverlay.tooltip = "Effects";
            _modeWords.tooltip = "Word by word";
            UIKit.Element("Spacer", "mc-spacer", modes);
            // Captions tab only: its undo/redo sit in its own row, so this one has room.
            _ai = new Button(() => { _timeline.EndInteraction(); _host.StartAiCaptions(); }) { name = "McAi", tooltip = "AI Captions" };
            _ai.AddToClassList("mc-ai");
            _ai.Add(new GradientFill(10f));
            _ai.Add(UIKit.Icon("spark"));
            UIKit.Text("AI Captions", "mc-ai-text", _ai);
            modes.Add(_ai);
            _styleUndo = ControlIcon("Undo", "undo", () => { if (_session.Undo()) AfterEdit(); });
            _styleUndo.name = "StUndo";
            _styleUndo.AddToClassList("st-mini");
            modes.Add(_styleUndo);
            _styleRedo = ControlIcon("Redo", "redo", () => { if (_session.Redo()) AfterEdit(); });
            _styleRedo.name = "StRedo";
            _styleRedo.AddToClassList("st-mini");
            modes.Add(_styleRedo);

            // 3. Captions tab: the words to tap (made when first needed), or the captions.
            var nav = UIKit.Element("McNav", "mc-nav");
            var toWords = UIKit.Button("Words", () => ShowWords(true), "tp-pill", "back");
            toWords.name = "McWords";
            nav.Add(toWords);
            UIKit.Element("Spacer", "mc-spacer", nav);
            _undo = SquareIcon("Undo", "undo", () => { if (_session.Undo()) HistoryMoved(); });
            _undo.name = "McUndo";
            nav.Add(_undo);
            _redo = SquareIcon("Redo", "redo", () => { if (_session.Redo()) HistoryMoved(); });
            _redo.name = "McRedo";
            nav.Add(_redo);
            _delete = SquareIcon("Delete the selected caption (or the one under the playhead)", "trash", DeletePressed);
            _delete.name = "McDelete";
            _delete.AddToClassList("mc-delete");
            nav.Add(_delete);
            _groups = new CaptionGroupPanel(nav, () => _groupSize, Regroup, () => CaptionGrouping.Longest(TapPanel.Words, _session.Captions),
                c => _script.Runs(c), () => ScriptChoice, GroupPicked, GroupResize);
            _editor.Add(_groups.Root);

            // 4. The panels of the other tabs.
            _style = new CaptionStylePanel(() => _host.Document, CurrentCaption,
                () => { _session.MarkUndoPoint(); RefreshHistory(); }, () => { _host.Edited(); RefreshHistory(); }, RootOf,
                () => _host.Overlay, _host.Place, ShowScriptPicker, () => ScriptText.Title(ScriptChoice));
            _editor.Add(_style.Root);
            _overlayPanel = new OverlayPanel(() => _host.Document, CurrentCaption, () => { _session.MarkUndoPoint(); RefreshHistory(); },
                () => { _host.Edited(); RefreshHistory(); }, _host.PickColour, () => _host.RawPicture, () => _host.Panel, () => _host.Playing);
            _editor.Add(_overlayPanel.Root);
            _transitionPanel = new TransitionPanel(() => _host.Document, CurrentCaption, () => { _session.MarkUndoPoint(); RefreshHistory(); },
                () => { _host.Edited(); RefreshHistory(); }, leaving => _host.ShowMotion(leaving ? CaptionPart.Out : CaptionPart.In),
                () => _host.Playing);
            _editor.Add(_transitionPanel.Root);
            _wordPanel = new WordPanel(() => _host.Document, CurrentCaption, () => { _session.MarkUndoPoint(); RefreshHistory(); },
                () => { _host.Edited(); RefreshHistory(); }, _host.ShowMotion, () => _host.Playing,
                () => _host.Notice("No translation", "Choose a translation in the Style tab first."));
            _editor.Add(_wordPanel.Root);
            _templatePanel = new TemplatePanel(() => _host.Document, () => { _session.MarkUndoPoint(); RefreshHistory(); },
                () => { _host.Edited(); RefreshAll(); });
            _editor.Add(_templatePanel.Root);
            _take = _host.Document.tapTakes.Find(t => t.mediaId == _clip.id);
            _tapping = _take?.open ?? _session.Captions.Count == 0;
            _groupSize = CaptionGrouping.SizeOf(TapPanel.Words, _session.Captions);
            if (_tapping) MakeTap();
            SetTab(_tab);

            _toast = UIKit.Text(string.Empty, "mc-toast", Root);
            _toast.style.display = DisplayStyle.None;
            StartPosition();
            RequestPeaks();
            RefreshAll();
            if (_tapping) _tap.FindOnce();
        }

        // ---------------------------------------------------------------- layout
        private float _editorHeight;

        /// <summary>Heights from the editor: caption timeline (0 = hidden) and the fixed caption editor.</summary>
        public void SetLayout(float timelineHeight, float editorHeight)
        {
            _layoutTimeline = timelineHeight;
            _layoutEditor = editorHeight;
            ApplyLayout();
        }

        private float _layoutTimeline, _layoutEditor;

        /// <summary>
        /// The other tabs show the caption timeline small and closable, inside the room the Captions tab's timeline and
        /// editor take together: the preview keeps its size, the settings panel gets what is left.
        /// </summary>
        private void ApplyLayout()
        {
            float section = _layoutEditor + Mathf.Max(0f, _layoutTimeline);
            _stripUsed = _styleMode && AnyCaption();
            float height = !_styleMode ? _layoutTimeline
                : _stripUsed ? EditorSplitLayout.ClampCaptionStrip(_host.StripHeight, section) : 0f;
            bool showTimeline = height > 0f;
            if (_timeline != null)
            {
                _timeline.Compact = _styleMode;
                _timeline.style.display = showTimeline ? DisplayStyle.Flex : DisplayStyle.None;
                if (showTimeline) _timeline.style.height = height;
                else if (_timeline.Interacting) _timeline.EndInteraction();
                _stripGrip.style.display = _stripUsed ? DisplayStyle.Flex : DisplayStyle.None;
                _stripArrow.EnableInClassList("mc-strip-arrow-open", showTimeline);
                _stripGrip.tooltip = showTimeline ? "Close the caption timeline" : "Open the caption timeline";
            }
            if (_editor == null || _layoutEditor <= 0f) return; // the host has not sized us yet
            _editorHeight = _styleMode ? section - height - (_stripUsed ? EditorSplitLayout.StripGrip : 0f) : _layoutEditor;
            _editor.style.height = _editorHeight;
        }

        // ---- small caption timeline (Style, Overlay, Transition tabs)
        private VisualElement _stripGrip, _stripArrow;
        private bool _stripUsed, _stripMoved;
        private int _stripPointer = -1;
        private float _stripStartY, _stripStartHeight;
        private float _stripOpenHeight = EditorSplitLayout.DefaultStrip;
        private StyleScope _scope = StyleScope.AllCaptions; // carried from one settings tab to the next

        private bool AnyCaption()
        {
            foreach (var c in _session.Captions) if (c.kind != ManualCaptionKind.Silence) return true;
            return false;
        }

        private StyleScope PanelScope
        {
            get => _tab == Tab.Style ? _style.Scope : _tab == Tab.Overlay ? _overlayPanel.Scope
                : _tab == Tab.Transition ? _transitionPanel.Scope : _wordPanel.Scope;
            set
            {
                if (_tab == Tab.Style) _style.Scope = value;
                else if (_tab == Tab.Overlay) _overlayPanel.Scope = value;
                else if (_tab == Tab.Transition) _transitionPanel.Scope = value;
                else if (_tab == Tab.Words) _wordPanel.Scope = value;
            }
        }

        /// <summary>A tap picks who the settings reach: a caption (the preview goes to it, or to its word), or empty space = all.</summary>
        private void StripTapped(ManualCaption caption, double word)
        {
            if (!_styleMode) return;
            PanelScope = caption == null ? StyleScope.AllCaptions : StyleScope.ThisCaption;
            if (caption == null) return;
            double now = MediaNow(), to;
            if (!double.IsNaN(word)) to = word + 0.02;
            else if (now >= caption.start && now < caption.end) return;
            else to = caption.start + Math.Min(0.1, caption.Duration * 0.5); // safely inside: a frame may land early
            _host.SeekTo(_map.ToTimeline(_map.ClampMedia(to)));
        }

        private void OnStripGripDown(PointerDownEvent e)
        {
            if (_stripPointer != -1 && !_host.FingerDown(_stripPointer)) EndStripGrip();
            if (_stripPointer != -1 || e.button != 0) return;
            _stripPointer = e.pointerId;
            _stripMoved = false;
            _stripStartY = e.position.y;
            _stripStartHeight = _host.StripHeight;
            _stripGrip.CapturePointer(e.pointerId);
            _stripGrip.AddToClassList("dragging");
            e.StopPropagation();
        }

        private void OnStripGripMove(PointerMoveEvent e)
        {
            if (e.pointerId != _stripPointer) return;
            float dy = e.position.y - _stripStartY;
            if (!_stripMoved && Mathf.Abs(dy) <= 6f) return;
            _stripMoved = true;
            SetStrip(_stripStartHeight + dy);
            e.StopPropagation();
        }

        private void EndStripGrip()
        {
            int id = _stripPointer;
            _stripPointer = -1;
            _stripGrip?.RemoveFromClassList("dragging");
            if (id >= 0 && _stripGrip != null && _stripGrip.HasPointerCapture(id)) _stripGrip.ReleasePointer(id);
        }

        private void ToggleStrip() => SetStrip(_host.StripHeight > 0f ? 0f : _stripOpenHeight);

        private void SetStrip(float height)
        {
            float h = EditorSplitLayout.ClampCaptionStrip(height, _layoutEditor + Mathf.Max(0f, _layoutTimeline));
            if (h > 0f) _stripOpenHeight = h;
            _host.StripHeight = h;
            ApplyLayout();
        }

        // ---------------------------------------------------------------- progress bar
        private int _progressPointer = -1;
        private float _progressShown = -1f;

        private void OnProgressDown(PointerDownEvent e)
        {
            if (_progressPointer != -1 && !_host.FingerDown(_progressPointer)) EndProgress();
            if (_progressPointer != -1 || e.button != 0 || _map.Length <= 0) return;
            _timeline.EndInteraction(); // one clock owner at a time
            _progressPointer = e.pointerId;
            _progress.CapturePointer(e.pointerId);
            _progress.AddToClassList("dragging");
            _scrubbing = true;
            _host.BeginScrub();
            ProgressTo(e.localPosition.x);
            e.StopPropagation();
        }

        private void OnProgressMove(PointerMoveEvent e)
        {
            if (e.pointerId != _progressPointer) return;
            ProgressTo(e.localPosition.x);
            e.StopPropagation();
        }

        private void ProgressTo(float x)
        {
            float w = _progress.contentRect.width;
            if (w <= 0f || float.IsNaN(w)) return;
            double frac = Mathf.Clamp01(x / w);
            _host.ScrubTo(_map.ToTimeline(_map.ClampMedia(_map.SourceIn + frac * _map.Length)));
        }

        private void EndProgress()
        {
            if (_progressPointer == -1) return;
            int id = _progressPointer;
            _progressPointer = -1;
            _progress.RemoveFromClassList("dragging");
            if (_progress.HasPointerCapture(id)) _progress.ReleasePointer(id);
            _scrubbing = false;
            _host.EndScrub();
            UserMoved();
        }

        private void UpdateProgress(double media)
        {
            double local = Math.Max(0.0, media - _map.SourceIn);
            float frac = _map.Length > 0 ? Mathf.Clamp01((float)(local / _map.Length)) : 0f;
            if (Mathf.Abs(frac - _progressShown) > 0.0005f)
            {
                _progressShown = frac;
                _progressFill.style.width = Length.Percent(frac * 100f);
                _progressThumb.style.left = Length.Percent(frac * 100f);
            }
            string t = TimeFormat.Clock(local);
            if (_timeLabel.text != t) _timeLabel.text = t;
        }

        private static Button SquareIcon(string tip, string icon, Action a)
        {
            var b = UIKit.IconButton(tip, icon, a);
            b.AddToClassList("mc-sq");
            return b;
        }

        private static Button ControlIcon(string tip, string icon, Action a)
        {
            var b = UIKit.IconButton(tip, icon, a);
            b.AddToClassList("mc-ctl");
            return b;
        }

        private void BuildEmpty()
        {
            var empty = UIKit.Element("McEmpty", "mc-empty", Root);
            bool had = !string.IsNullOrEmpty(_host.Document.activeCaptionMediaId);
            UIKit.Text(had ? "The captioned media can't be loaded" : "Quran captions", "mc-empty-title", empty);
            UIKit.Text(had
                ? "It was deleted or is missing. Its captions stay saved. Select a media to continue."
                : "Pick the video or audio recitation you want to caption.",
                "mc-empty-text", empty);
            var pick = UIKit.Button("Select a media", _host.PickMedia, "primary", "swap");
            pick.name = "SelectMedia";
            empty.Add(pick);
        }

        private void RequestPeaks()
        {
            var kind = _host.ActiveMediaKind;
            if (kind != MediaKind.Audio && kind != MediaKind.Video) return;
            string path = _host.ActiveMediaPath;
            var asset = _host.Document.FindMedia(_clip.mediaAssetId);
            if (string.IsNullOrEmpty(path) || asset == null) return;
            var timeline = _timeline;
            double sourceIn = _map.SourceIn;
            TimelineThumbnails.RequestPeaks(_host.Runner, path, asset.durationSeconds,
                peaks =>
                {
                    timeline.SetPeaks(peaks, sourceIn);
                    _peaks = peaks;
                    _tap?.SetPeaks(peaks);
                }, video: kind == MediaKind.Video);
        }

        private TimelineThumbnails.Peaks _peaks;

        /// <summary>Opens where the work goes on: after the last tap, or at the last caption's end (else the media's start).</summary>
        private void StartPosition()
        {
            double resume = _map.SourceIn;
            if (_tapping) resume = _tap.ResumeAt;
            else foreach (var c in _session.Captions) if (c.end > resume) resume = c.end;
            _host.SeekTo(_map.ToTimeline(_map.ClampMedia(resume)));
        }

        // ---------------------------------------------------------------- the two states of the Captions tab
        private void MakeTap()
        {
            if (_tap != null) return;
            if (_take == null)
            {
                _take = new TapTake { mediaId = _clip.id };
                _host.Document.tapTakes.Add(_take);
            }
            _tap = new TapPanel(new TapPanel.Screen
            {
                Host = _host, Timeline = _timeline, Floor = _map.SourceIn, Ceiling = _map.SourceOut, Now = MediaNow, Play = PlayPressed,
                Seek = media => SeekMedia(media, keepPlaying: false), Changed = () => { if (_tap != null) SyncTimeline(); },
                Toast = Toast, PickSurah = (current, picked) => ShowSurahPicker("Choose a surah", picked, current), Add = AddTapped
            }, _take);
            _editor.Insert(_editor.IndexOf(_groups.Root), _tap.Root);
            if (_peaks != null) _tap.SetPeaks(_peaks);
        }

        private void ShowWords(bool on)
        {
            if (_host.Playing) _host.TogglePlay();
            _timeline.EndInteraction();
            _timeline.Select(null);
            if (on) MakeTap();
            else _tap?.Closed();
            _tapping = on;
            if (_take != null) _take.open = on;
            SetTab(_tab);
            RefreshAll();
            if (on) _tap.FindOnce();
        }

        /// <summary>The user moved the clock by hand: the next tap belongs to another stretch of the recitation.</summary>
        private void UserMoved() { if (_tapping) _tap.Seeked(MediaNow()); }

        private void SeekMedia(double media, bool keepPlaying)
        {
            bool playing = _host.Playing;
            _timeline.EndInteraction();
            _host.SeekTo(_map.ToTimeline(_map.ClampMedia(media)));
            UserMoved();
            if (playing && keepPlaying && !_host.Playing) _host.TogglePlay();
        }

        private List<ManualCaption> InClip() => _session.Captions.FindAll(c => c.end > _session.Floor && c.start < _session.Ceiling);

        /// <summary>The tapped segments become this media's captions (one undo step). Captions that did not come from them are asked about first.</summary>
        private void AddTapped(List<ManualCaption> captions)
        {
            var now = InClip();
            void Go()
            {
                ShowWords(false);
                _session.ReplaceAll(captions);
                _take.added = CaptionGrouping.Fingerprint(InClip());
                _groupSize = _take.group;
                AfterEdit();
                Toast(captions.Count == 1 ? "1 caption added" : captions.Count + " captions added", false);
            }
            if (now.Count == 0 || CaptionGrouping.Fingerprint(now) == _take.added) { Go(); return; }
            var modal = new UIKit.Modal(RootOf(), "Replace the captions?");
            UIKit.Text(now.Count == 1 ? "The caption on this media will be replaced." : "The " + now.Count + " captions on this media will be replaced.",
                "body muted modal-description", modal.Content);
            modal.Actions.Add(UIKit.Button("Cancel", modal.Close, "secondary"));
            var replace = UIKit.Button("Replace", () => { modal.Close(); Go(); }, "primary");
            replace.name = "TapReplace";
            modal.Actions.Add(replace);
        }

        private int _groupSize = -1;
        private List<ManualCaption> _groupBase;    // what a drag of the size bar started from

        private void Regroup(int size, bool first)
        {
            if (first || _groupBase == null) _groupBase = _session.Captions;
            bool ours = _take != null && CaptionGrouping.Fingerprint(InClip()) == _take.added;
            _groupSize = size;
            _timeline.Select(null);
            _session.Rearrange(CaptionGrouping.Regroup(TapPanel.Words, _groupBase, size), first);
            if (ours) { _take.group = size; _take.added = CaptionGrouping.Fingerprint(InClip()); }
            AfterEdit();
        }

        private void GroupResize(string id, int by)
        {
            var made = CaptionGrouping.Resize(TapPanel.Words, _session.Captions, id, by, Math.Max(CaptionGrouping.FullAyah, _groupSize));
            double start = _session.Find(id)?.start ?? 0.0;
            _session.Rearrange(made, true);
            _timeline.SetCaptions(_session.Captions, c => _script.Runs(c), ScriptChoice, null, TranslationRowSource(), c => _script.Units(c));
            _timeline.Select(_session.Captions.Find(c => Math.Abs(c.start - start) < 1e-6)?.id);
            AfterEdit();
        }

        private void GroupPicked(ManualCaption c)
        {
            _timeline.Select(c.id);
            SeekMedia(c.start + 0.01, keepPlaying: false);
            if (!_host.Playing) _host.TogglePlay();
        }

        private void HistoryMoved()
        {
            _groupSize = CaptionGrouping.SizeOf(TapPanel.Words, _session.Captions);
            if (_take != null && _groupSize >= 0) _take.group = _groupSize; // adding again gives what is on the screen
            AfterEdit();
        }

        private void RefreshGroups()
        {
            string id = _timeline.SelectedId;
            var captions = _session.Captions;
            captions.Sort((a, b) => a.start.CompareTo(b.start));
            _groups.Refresh(captions, _map.SourceIn, id, id == null ? (false, false) : CaptionGrouping.Room(TapPanel.Words, captions, id), _groupSize >= 0);
        }

        private double MediaNow() => _map.ClampMedia(_map.ToMedia(_host.TimelineTime));

        private void Result(CaptionActionResult r)
        {
            if (!string.IsNullOrEmpty(r.Message)) Toast(r.Message, r.Warn);
            if (r.Ok) AfterEdit();
            else RefreshAll();
        }

        /// <summary>The caption the Style tab's "This caption" means: the one selected on the caption timeline, else the one under the playhead.</summary>
        private ManualCaption CurrentCaption()
        {
            if (_session == null) return null;
            var selected = _timeline?.SelectedId != null ? _session.Find(_timeline.SelectedId) : null;
            if (selected != null && selected.kind != ManualCaptionKind.Silence) return selected;
            var active = ShownAt(MediaNow(), _host.Playing);
            return active != null && active.kind != ManualCaptionKind.Silence ? active : null;
        }

        private bool _tabsReady;

        private void SetTab(Tab tab)
        {
            if (_styleMode && _tabsReady) _scope = PanelScope;
            _tab = tab;
            _tabsReady = true;
            bool on = _styleMode;
            if (on) PanelScope = _scope;
            if (tab != Tab.Overlay) _overlayPanel.Closed();
            if (tab == Tab.Transition) _transitionPanel.Opened();
            if (tab == Tab.Words) _wordPanel.Opened();
            _style.Root.style.display = tab == Tab.Style ? DisplayStyle.Flex : DisplayStyle.None;
            _overlayPanel.Root.style.display = tab == Tab.Overlay ? DisplayStyle.Flex : DisplayStyle.None;
            _transitionPanel.Root.style.display = tab == Tab.Transition ? DisplayStyle.Flex : DisplayStyle.None;
            _wordPanel.Root.style.display = tab == Tab.Words ? DisplayStyle.Flex : DisplayStyle.None;
            _templatePanel.Root.style.display = tab == Tab.Templates ? DisplayStyle.Flex : DisplayStyle.None;
            if (_tap != null) _tap.Root.style.display = !on && _tapping ? DisplayStyle.Flex : DisplayStyle.None;
            if (on) _tap?.Closed();
            _groups.Root.style.display = !on && !_tapping ? DisplayStyle.Flex : DisplayStyle.None;
            _ai.style.display = _back3.style.display = on ? DisplayStyle.None : DisplayStyle.Flex;
            _styleUndo.style.display = on ? DisplayStyle.Flex : DisplayStyle.None;
            _styleRedo.style.display = on ? DisplayStyle.Flex : DisplayStyle.None;
            _modeCaptions.EnableInClassList("st-seg-on", tab == Tab.Captions);
            _modeStyle.EnableInClassList("st-seg-on", tab == Tab.Style);
            _modeOverlay.EnableInClassList("st-seg-on", tab == Tab.Overlay);
            _modeTransition.EnableInClassList("st-seg-on", tab == Tab.Transition);
            _modeWords.EnableInClassList("st-seg-on", tab == Tab.Words);
            _modeTemplates.EnableInClassList("st-seg-on", tab == Tab.Templates);
            ApplyLayout();
            if (_toast != null) RefreshAll(); // built: the timeline may show other blocks now
        }

        private void AfterEdit()
        {
            _host.Edited();
            RefreshAll();
        }

        private void Toast(string message, bool warn)
        {
            _toast.text = message;
            _toast.style.display = DisplayStyle.Flex;
            _toast.EnableInClassList("mc-toast-warn", warn);
            _toastHide?.Pause();
            _toastHide = _toast.schedule.Execute(() => _toast.style.display = DisplayStyle.None);
            _toastHide.ExecuteLater(2000);
        }

        private VisualElement RootOf()
        {
            VisualElement v = Root;
            while (v.parent != null && !v.ClassListContains("editor")) v = v.parent;
            return v;
        }

        /// <summary>True once a media is picked (the ⋯ menu has something to offer).</summary>
        public bool HasMedia => _session != null;
        /// <summary>The ⋯ menu only has the audio background left.</summary>
        public bool HasMenu => _session != null && _host.ActiveMediaKind == MediaKind.Audio;

        /// <summary>The ⋯ menu: rarely used settings, kept off the main panel.</summary>
        public void ShowMoreMenu()
        {
            if (!HasMenu) return;
            var modal = new UIKit.Modal(RootOf(), "Caption options");
            MenuRow(modal, "MenuBackground", "image", "Background", "Behind the captions: black, colour, image or video",
                () => { modal.Close(); _host.ShowBackground(); });
        }

        private static void MenuRow(UIKit.Modal modal, string name, string icon, string title, string sub, Action action)
        {
            var row = UIKit.Element(name, "mc-list-row mc-menu-row", modal.Content);
            var glyph = UIKit.Icon(icon);
            glyph.AddToClassList("mc-menu-icon");
            row.Add(glyph);
            var names = UIKit.Element("Names", "mc-list-names", row);
            UIKit.Text(title, "mc-list-name", names);
            UIKit.Text(sub, "mc-list-sub", names);
            OnTap(row, action);
        }

        // ---------------------------------------------------------------- pickers
        /// <summary>A scrollable list whose rows react to a tap, not to a scroll that started on them.</summary>
        private static void OnTap(VisualElement row, Action action)
        {
            Vector2 down = Vector2.zero;
            row.RegisterCallback<PointerDownEvent>(e => down = e.position);
            row.RegisterCallback<PointerUpEvent>(e =>
            {
                if (((Vector2)e.position - down).magnitude > 10f) return;
                action();
            });
        }

        /// <summary>Captions this media has inside the clip's trimmed range.</summary>
        public int CaptionCount => _session == null ? 0 : InClip().Count;

        /// <summary>The finder and the aligner share one speech engine: the aligner was asked for.</summary>
        public void StopFinding() => _tap?.StopFinding();

        /// <summary>The aligner's words become this media's captions; false when they hold none.</summary>
        public bool ApplyAi(IList<AiWord> words, int wordsPerCaption)
        {
            if (_session == null) return false;
            // The waveform on the caption timeline is also what says where the reciter is silent.
            List<(double start, double end)> silences = null;
            if (TimelineThumbnails.TryGetPeaks(_host.ActiveMediaPath, out var peaks) && peaks.Seconds > 0)
                silences = SpeechGaps.Find(peaks.Values, peaks.Values.Length / peaks.Seconds, _map.SourceIn, _map.SourceOut);
            Debug.Log("[AyahDbg] ai captions: " + (silences == null ? "no waveform, silences unknown" : silences.Count + " silences"));
            var captions = AiCaptions.Build(words, _map.SourceIn, _map.SourceOut, wordsPerCaption, silences);
            if (captions.Count == 0) return false;
            _timeline.EndInteraction();
            if (_tapping) ShowWords(false);
            _session.ReplaceAll(captions);
            _groupSize = CaptionGrouping.SizeOf(TapPanel.Words, _session.Captions);
            AfterEdit();
            _host.SeekTo(_map.ToTimeline(_map.ClampMedia(captions[0].start)));
            Toast(captions.Count == 1 ? "1 caption added" : captions.Count + " captions added", false);
            return true;
        }

        public void ShowSurahPicker(string title, Action<int> picked, int currentSurah = 0)
        {
            var modal = new UIKit.Modal(RootOf(), title);
            VisualElement current = null;
            var rows = new List<(VisualElement row, string key)>();
            foreach (var surah in QuranText.Repository.Surahs)
            {
                int number = surah.number;
                var row = UIKit.Element("Surah_" + number, "mc-list-row", modal.Content);
                if (number == currentSurah) { row.AddToClassList("mc-list-current"); current = row; }
                UIKit.Text(number.ToString(), "mc-list-num", row);
                var names = UIKit.Element("Names", "mc-list-names", row);
                UIKit.Text(surah.transliteration, "mc-list-name", names);
                UIKit.Text(surah.nameEnglish + " - " + surah.ayahCount + " ayahs", "mc-list-sub", names);
                rows.Add((row, number + " " + SearchKey(surah.transliteration) + " " + SearchKey(surah.nameEnglish)
                    + " " + SearchKey(surah.nameArabic)));
                OnTap(row, () =>
                {
                    modal.Close();
                    picked(number);
                });
            }
            // Search sits above the list (outside the scroll) and filters it live.
            var search = new TextField { name = "SurahSearch" };
            search.AddToClassList("mc-search");
            search.textEdition.placeholder = "Search surah: name or number";
            search.textEdition.hidePlaceholderOnFocus = true;
            search.RegisterValueChangedCallback(e =>
            {
                string q = SearchKey(e.newValue); // Arabic marks and punctuation drop out too
                foreach (var (row, key) in rows)
                    row.style.display = q.Length == 0 || key.Contains(q) ? DisplayStyle.Flex : DisplayStyle.None;
            });
            var scroll = modal.Content.GetFirstAncestorOfType<ScrollView>();
            if (scroll?.parent != null) scroll.parent.Insert(scroll.parent.IndexOf(scroll), search);
            else modal.Content.Insert(0, search);
            ScrollToRow(modal, current);
        }

        /// <summary>Lower-case letters and digits only: "Al-Baqarah" and "al baqarah" both match "albaqarah".</summary>
        private static string SearchKey(string text)
        {
            if (string.IsNullOrEmpty(text)) return string.Empty;
            var sb = new System.Text.StringBuilder(text.Length);
            foreach (char c in text) if (char.IsLetterOrDigit(c)) sb.Append(char.ToLowerInvariant(c));
            return sb.ToString();
        }

        private static void ScrollToRow(UIKit.Modal modal, VisualElement row)
        {
            if (row == null) return;
            var scroll = modal.Content.GetFirstAncestorOfType<ScrollView>();
            scroll?.schedule.Execute(() => scroll.ScrollTo(row)).StartingIn(30);
        }

        /// <summary>Script / font choice for every caption of the project, each previewed in its own font.</summary>
        private void ShowScriptPicker()
        {
            var modal = new UIKit.Modal(RootOf(), "Quran script");
            VisualElement current = null;
            foreach (CaptionScript choice in QuranText.PickableScripts)
            {
                var script = QuranText.Script(choice);
                var row = UIKit.Element("Script_" + choice, "mc-list-row mc-script-row", modal.Content);
                if (choice == ScriptChoice) { row.AddToClassList("mc-list-current"); current = row; }
                var names = UIKit.Element("Names", "mc-list-names", row);
                UIKit.Text(ScriptText.Title(choice), "mc-list-name", names);
                if (!script.Available)
                {
                    UIKit.Text(script.Problem, "mc-list-sub", names);
                    continue;
                }
                var sample = UIKit.Element("Sample", "mc-script-sample", row);
                QuranText.Fill(sample, script.Runs(new ManualCaption
                {
                    kind = ManualCaptionKind.Words, surah = 1, ayah = 1, startWord = 0, endWord = script.CanonicalCount(1, 1) - 1
                }), choice, 20f, "mc-script-sample-word");
                var picked = choice;
                OnTap(row, () =>
                {
                    modal.Close();
                    ApplyScript(picked);
                });
            }
            ScrollToRow(modal, current);
        }

        private void ApplyScript(CaptionScript choice)
        {
            if (choice == ScriptChoice) return;
            var script = QuranText.Script(choice);
            if (!script.Available)
            {
                _host.Notice("Script unavailable", script.Problem);
                return;
            }
            _host.Document.captionScript = (int)choice;
            _script = script;
            _session.SetLayout(script); // timing kept, words re-mapped through canonical positions
            _host.Edited();
            RefreshAll();
            _style.Refresh();
        }

        // ---------------------------------------------------------------- refresh
        public void RefreshAll()
        {
            if (_session == null) return;
            RefreshHistory();
            if (_styleMode && _stripUsed != AnyCaption()) ApplyLayout(); // the first caption came, or the last one went
            SyncTimeline();
            if (!_tapping) RefreshGroups();
            Tick();
        }

        private static readonly List<(int from, int to)> NoUnits = new List<(int from, int to)>();

        /// <summary>The caption timeline: the tapped segments while tapping, else the captions.</summary>
        private void SyncTimeline()
        {
            if (_tapping && !_styleMode)
                _timeline.SetCaptions(_tap.Blocks, c => _script.Runs(c), ScriptChoice, null, TranslationRowSource(), _ => NoUnits);
            else
                _timeline.SetCaptions(_session.Captions, c => _script.Runs(c), ScriptChoice, _session.FreshId, TranslationRowSource(), c => _script.Units(c));
        }

        private int _trRowVersion = -1;

        /// <summary>The caption timeline's translation row: null while no translation is chosen.</summary>
        private Func<ManualCaption, string> TranslationRowSource()
        {
            int id = CaptionStyles.Look(_host.Document).translationId;
            return id > 0 ? (Func<ManualCaption, string>)(c => QuranText.TranslationFor(c, id)) : null;
        }

        private double _lastTickMedia = double.NaN;

        /// <summary>Cheap per-frame sync: readouts, playhead, ghost, overlay.</summary>
        public void Tick()
        {
            _timeline?.FrameTick(); // fling / auto-scroll / watchdog advance once per rendered frame
            if (_session == null || _clip == null) return;
            // A grip or progress drag whose finger is gone (Up lost) ends instead of sticking.
            if (_progressPointer != -1 && !_host.FingerDown(_progressPointer)) EndProgress();
            if (_stripPointer != -1 && !_host.FingerDown(_stripPointer)) EndStripGrip();
            if (_styleMode) _timeline.SetMarks(PanelScope == StyleScope.AllCaptions, CurrentCaption()?.id);
            if (_trRowVersion != CaptionStyles.Version)
            {
                _trRowVersion = CaptionStyles.Version;
                SyncTimeline();
            }
            var live = _host.ActiveClip;
            if (live == null || live.id != _clip.id) return;
            _map = new CaptionClipMap(live);
            _timeline.SetRange(_map.SourceIn, _map.Length); // no-op unless the clip changed (undo, trim)
            _session.Floor = _map.SourceIn;
            _session.Ceiling = _map.SourceOut;
            double media = MediaNow();
            // Diagnostic (device): a jump of the clock that no finger and no playback caused.
            if (!double.IsNaN(_lastTickMedia) && !_timeline.Interacting && !_host.Playing && Math.Abs(media - _lastTickMedia) > 1.0)
                Debug.Log($"[AyahDbg] caption clock jumped {_lastTickMedia:0.000} -> {media:0.000} (no gesture, not playing)");
            _lastTickMedia = media;
            _timeline.SetTime(media - _map.SourceIn);
            bool playing = _host.Playing;
            if (playing && _timeline.Interacting && !_timeline.FingerDown) _timeline.EndInteraction(); // a fling never fights playback
            // The decoder's last frame sits EndGuard (0.15 s) before the end: stop there and park the
            // playhead on the true clip end, so the last caption can close the recitation.
            double now = _map.ToMedia(_host.TimelineTime);
            if (playing && now >= _map.SourceOut - 0.18)
            {
                _host.TogglePlay(); // caption mode plays only the chosen media: stop at its end
                _host.ParkAt(_map.ToTimeline(_map.SourceOut));
                playing = false;
            }
            else if (!playing && _wasPlaying && now >= _map.SourceOut - 0.2)
                _host.ParkAt(_map.ToTimeline(_map.SourceOut)); // the transport stopped itself at the end
            _wasPlaying = playing;
            SetPlay(playing);
            UpdateProgress(media);
            double? growing = _tapping && !_styleMode ? _tap.Tick(media, playing) : null;
            _timeline.SetGhost(growing.HasValue, (growing ?? 0.0) - _map.SourceIn);
            if (!_tapping && !_styleMode) _groups.Tick(media, playing);
            UpdateOverlay(media, playing);
            if (_tab == Tab.Style) _style.Tick();
            else if (_tab == Tab.Overlay) _overlayPanel.Tick();
            else if (_tab == Tab.Transition) _transitionPanel.Tick();
            else if (_tab == Tab.Words) _wordPanel.Tick();
            else if (_tab == Tab.Templates) _templatePanel.Tick();
        }

        private static string SpeedText(double speed) => speed.ToString("0.##", System.Globalization.CultureInfo.InvariantCulture) + "x";

        private void ShowSpeedPicker()
        {
            var modal = new UIKit.Modal(RootOf(), "Playback speed");
            foreach (double speed in Speeds)
            {
                double picked = speed;
                var row = UIKit.Element("Speed_" + SpeedText(speed), "mc-list-row", modal.Content);
                if (Math.Abs(speed - _host.Speed) < 1e-6) row.AddToClassList("mc-list-current");
                UIKit.Text(SpeedText(speed) + (speed == 1.0 ? "  (normal)" : string.Empty), "mc-list-name", row);
                OnTap(row, () =>
                {
                    modal.Close();
                    _host.SetSpeed(picked);
                    _speedLabel.text = SpeedText(_host.Speed);
                });
            }
        }

        private void DeletePressed()
        {
            string id = _timeline.SelectedId;
            Result(id != null ? _session.DeleteById(id) : _session.DeleteAt(MediaNow()));
        }

        /// <summary>Play at the clip's end starts again from the clip's start (not the project's).</summary>
        private void PlayPressed()
        {
            _timeline.EndInteraction(); // play always follows the transport clock
            if (!_host.Playing && _map.ToMedia(_host.TimelineTime) >= _map.SourceOut - 0.25)
                SeekMedia(_map.SourceIn, keepPlaying: false);
            _host.TogglePlay();
        }

        private void SetPlay(bool playing)
        {
            if (_playShown == playing && _play.childCount > 0) return;
            _playShown = playing;
            _play.Clear();
            _play.Add(UIKit.Icon(playing ? "pause" : "play"));
            _play.tooltip = playing ? "Pause" : "Play";
        }

        private void UpdateOverlay(double media, bool playing)
        {
            // While tapping, the segment being recited; else the captions (the taps too as long as there are none, so they can be styled).
            var shown = _tapping && (!_styleMode || !AnyCaption()) ? _tap.ShownAt(media) : ShownAt(media, playing);
            _feeder.Update(_host.Document, ScriptChoice, shown, null, null, editable: true);
        }

        /// <summary>
        /// The caption under the playhead; paused exactly on a caption's end with nothing after it (where
        /// adding one leaves the playhead), that caption.
        /// </summary>
        private ManualCaption ShownAt(double media, bool playing)
        {
            var active = CaptionChain.ActiveAt(_session.Captions, media);
            if (active != null || playing) return active;
            foreach (var c in _session.Captions)
                if (Math.Abs(c.end - media) < 0.02) return c;
            return null;
        }

        /// <summary>Undo point for an edit the host makes right after (a caption moved on the video).</summary>
        public void MarkUndoPoint()
        {
            if (_session == null) return;
            _session.MarkUndoPoint();
            RefreshHistory();
        }

        public void RefreshHistory()
        {
            if (_session == null) return;
            _undo.SetEnabled(_session.CanUndo);
            _redo.SetEnabled(_session.CanRedo);
            _styleUndo?.SetEnabled(_session.CanUndo);
            _styleRedo?.SetEnabled(_session.CanRedo);
        }

        public bool Scrubbing => _scrubbing;
        public void Dispose()
        {
            _tap?.StopFinding();
            EndProgress();
            _overlayPanel?.Closed();
            _feeder.Hide();
        }
    }
}
