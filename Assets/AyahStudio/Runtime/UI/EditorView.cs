using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Core;
using AyahStudio.Editor;
using AyahStudio.Media;
using AyahStudio.Projects;

namespace AyahStudio.UI
{
    public sealed partial class EditorView : IDisposable
    {
        public VisualElement Root { get; }
        private readonly AppRoot _app;
        private ProjectDocument _document;
        private readonly EditorState _state = new EditorState();
        private readonly UndoRedoStack _history = new UndoRedoStack();
        private readonly Dictionary<ToolType, Button> _tools = new Dictionary<ToolType, Button>();
        private readonly VisualElement _workspace;
        private readonly VisualElement _header;
        private readonly VisualElement _toolbar;
        private readonly VisualElement _previewPane;
        private readonly VisualElement _previewViewport;
        private readonly VisualElement _previewCanvas;
        private readonly OverlayProcessor _overlayGpu = new OverlayProcessor(); // GPU picture overlays (glow...)
        private readonly VisualElement _divider;
        private readonly VisualElement _sectionPane;
        private readonly VisualElement _timeline;
        private readonly VisualElement _timelineRulerRow;
        private readonly VisualElement _addMedia;
        private readonly ScrollView _laneScroll;
        // The static-timeline content and its parts are created in BuildStaticTimeline (inside the
        // constructor), so they cannot be readonly: a readonly field may only be assigned by an
        // initializer or directly in the constructor body.
        private VisualElement _laneContent;
        private VisualElement _rulerTrack;
        private VisualElement _videoLane;
        // Fixed primary track: the ruler + media row, pinned to the top of the lane viewport while
        // the sub-layers scroll vertically beneath it (top follows scrollOffset.y).
        private VisualElement _stickyHeader;
        // Sub-layers (audio, captions; later text/overlays/effects): one row per layerIndex.
        private VisualElement _layerArea;
        private readonly List<VisualElement> _layerRows = new List<VisualElement>();
        private VisualElement _playhead;
        private readonly Label _timeBadge;
        private readonly Label _saveStatus;
        private readonly Label _splitReadout;
        private readonly Button _undo;
        private readonly Button _redo;
        private Button _playToggle;
        private Button _addCaption;
        private VisualElement _previewPlaceholder;
        private Image _previewFrame;
        private TimelinePlayer _player;
        private IMediaFilePicker _picker;
        private bool _importBusy;
        private bool _importRunning;
        // Ruler labels: an empty timeline shows one quiet "0:00" placeholder instead of labels, and
        // the timestamp labels themselves are virtualised - only the ones inside the current
        // window exist, and they are re-placed on the existing elements while the timeline
        // scrolls. Rebuilding labels per scroll frame was both wasteful and the source of the
        // stray "0"/"1" characters on an empty timeline.
        private Label _rulerPlaceholder;
        private readonly List<Label> _rulerLabels = new List<Label>();
        private float _rulerWindowStart = float.NaN;
        private float _rulerWindowEnd = float.NaN;
        private IVisualElementScheduledItem _repaint;
        private IVisualElementScheduledItem _mediaWarning;
        private int _pointerId = -1;
        private float _startPointerY;
        private float _startSectionHeight;
        private float _dragHeight;
        private float _laneViewportWidth;

        // ---- Static timeline (static content, moving + draggable playhead) -------------
        // The clock lives in _state.playback (PlaybackState) and is NEVER derived from a scroll
        // offset. The lane content is static; only the playhead moves across it. These fields
        // belong exclusively to the new path and are removed together with the old one.
        private VisualElement _rulerHit;                // the ruler track: a tap glides that moment under the playhead
        private bool _pinching;
        // Item 15: was the transport playing when the app went to the background?
        private bool _resumeAfterFocus;
        private readonly HashSet<int> _touches = new HashSet<int>();
        private int _pinchPointerA = -1;
        private int _pinchPointerB = -1;
        private float _pinchStartDistance;
        private float _pinchStartPps;
        // The moment under the centre playhead when a pinch began: zoom keeps THAT moment fixed.
        private double _pinchTime;
        // Left edge of the lane viewport relative to the timeline band (the VIDEO/AUDIO gutter).
        private float _laneViewportLeft;
        private bool _dirty;
        private float _saveCooldown;
        private const float DividerHeight = 44f;
        /// <summary>Captions screen: a slimmer grip between the preview and the caption timeline.</summary>
        private const float CaptionDividerHeight = 26f;
        private Button _homeBack, _captionBack, _captionMore;
        private Label _captionTitle;
        private VisualElement _identity;
        private float _safeBottom;
        private bool CaptionScreen => _state.openPanel == ToolType.Captions;
        // Option A: preview fills the whole area and the video is letterboxed inside it.
        // Flip to false to restore the old "canvas shrinks to the exact media ratio" behaviour.
        // Deliberately `static readonly`, not `const`: with a const the compiler folds the
        // branch and reports the other path as unreachable code.
        private static readonly bool PreviewFill;

        static EditorView()
        {
            // Set to false to restore the previous "canvas shrinks to the media ratio" preview.
            PreviewFill = true;
        }

        public EditorView(AppRoot app, ProjectDocument document)
        {
            _app = app;
            _document = document;
            CaptionWordEffects.AdoptOldTransitions(document);
            TimelineLayout.LayoutVideo(_document.videoClips);

            var playerHost = new GameObject("AyahStudio TimelinePlayer");
            playerHost.transform.SetParent(_app.transform, false);
            _player = playerHost.AddComponent<TimelinePlayer>();
            _player.SetProject(_document, _app.Repository);
            _player.Blocked += OnPlaybackBlocked;
            _player.Changed += OnTransportChanged;
            _picker = MediaPickers.CreateForCurrentPlatform();

            Root = UIKit.Element("EditorView", "screen editor");

            var header = UIKit.Element("EditorHeader", "editor-header", Root);
            _header = header;
            _homeBack = UIKit.IconButton("Back to projects", "back", _app.ShowHome);
            header.Add(_homeBack);
            // Captions screen header: back closes the captions screen, title, options (⋯).
            _captionBack = UIKit.IconButton("Back to timeline", "back", CloseSection);
            _captionBack.name = "McClose";
            header.Add(_captionBack);
            _captionTitle = UIKit.Text("Add captions", "caption-head-title", header);
            var identity = UIKit.Element("ProjectIdentity", "project-identity", header);
            _identity = identity;
            UIKit.Text(_document.metadata.name, "editor-project-name", identity).tooltip = _document.metadata.name;
            _saveStatus = UIKit.Text("Saved on this device", "save-status", identity);
            // Export is a compact labelled button pinned to the top-right corner: icon over the
            // word "Export", so it reads clearly instead of being an unlabelled square.
            var export = UIKit.Button("Export", ShowExportSheet, "icon-button", "export");
            export.name = "Export";
            export.AddToClassList("export-icon");
            _captionMore = UIKit.IconButton("Caption options", "more", () => _captionView?.ShowMoreMenu());
            _captionMore.name = "McMore";
            _captionMore.AddToClassList("caption-head-more");
            header.Add(_captionMore);
            header.Add(export);

            _workspace = UIKit.Element("EditorWorkspace", "editor-workspace", Root);
            _previewPane = UIKit.Element("PreviewPane", "preview-pane", _workspace);
            _previewViewport = UIKit.Element("PreviewViewport", "preview-viewport", _previewPane);
            _previewCanvas = UIKit.Element("PreviewCanvas", "preview-canvas", _previewViewport);
            _previewPlaceholder = UIKit.Element("PreviewEmpty", "preview-empty", _previewCanvas);
            var previewIcon = UIKit.Element("PreviewIcon", "preview-empty-icon", _previewPlaceholder);
            previewIcon.Add(UIKit.Icon("media"));
            _previewFrame = new Image { name = "PreviewFrame" };
            _previewFrame.AddToClassList("preview-frame");
            _previewFrame.pickingMode = PickingMode.Ignore;
            _previewCanvas.Add(_previewFrame);
            InitCaptions();
            _previewViewport.RegisterCallback<GeometryChangedEvent>(OnPreviewGeometryChanged);
            _previewCanvas.RegisterCallback<PointerDownEvent>(OnPreviewTapped);
            _openedAt = Time.realtimeSinceStartup;

            _divider = UIKit.Element("SectionDivider", "section-divider", _workspace);
            _divider.focusable = true;
            _divider.tabIndex = 0;
            _divider.tooltip = "Drag up to enlarge the section, down to enlarge the preview. Arrow keys also resize.";
            UIKit.Element("GrabHandle", "grab-handle", _divider).pickingMode = PickingMode.Ignore;
            _splitReadout = UIKit.Text("50 / 50", "split-readout", _divider);
            _divider.RegisterCallback<PointerDownEvent>(OnPointerDown);
            _divider.RegisterCallback<PointerMoveEvent>(OnPointerMove);
            _divider.RegisterCallback<PointerUpEvent>(OnPointerUp);
            _divider.RegisterCallback<PointerCancelEvent>(OnPointerCancel);
            _divider.RegisterCallback<PointerCaptureOutEvent>(OnPointerCaptureOut);
            _divider.RegisterCallback<KeyDownEvent>(OnDividerKeyDown);
            _divider.RegisterCallback<DetachFromPanelEvent>(OnDetach);
            _sectionPane = UIKit.Element("SectionPane", "section-pane", _workspace);

            // Timeline: one play toggle, an adaptive ruler, time-proportional lanes and a
            // draggable playhead. Fixed heights keep it from spilling over the section bar.
            _timeline = UIKit.Element("Timeline", "timeline", _workspace);
            var rulerRow = UIKit.Element("TimelineRulerRow", "timeline-ruler-row", _timeline);
            _timelineRulerRow = rulerRow;
            // Time indicator first (where the play button used to sit), play toggle to its right.
            _timeBadge = UIKit.Text("0:00", "timeline-time", rulerRow);
            _timeBadge.name = "TimelineTime";
            _timeBadge.style.display = DisplayStyle.None;
            // With no media there is nothing to measure, so the ruler shows this single quiet
            // 0:00 instead of a row of timestamps. It is replaced the moment media exists.
            _rulerPlaceholder = UIKit.Text("0:00", "ruler-tick ruler-placeholder", rulerRow);
            _playToggle = UIKit.IconButton("Play", "play", OnPlayTogglePressed);
            _playToggle.name = "Transport_Play";
            _playToggle.AddToClassList("play-toggle");
            rulerRow.Add(_playToggle);
            // Undo/redo live on the timeline now (they act on timeline edits) and stay
            // compact so more transport controls can join them later.
            _undo = UIKit.IconButton("Undo", "undo", DoUndo);
            _undo.name = "Undo";
            _undo.AddToClassList("timeline-action");
            rulerRow.Add(_undo);
            _redo = UIKit.IconButton("Redo", "redo", DoRedo);
            _redo.name = "Redo";
            _redo.AddToClassList("timeline-action");
            rulerRow.Add(_redo);

            // Two axes: horizontal = time (scrubbing), vertical = sub-layers. An axis lock per touch
            // keeps a vertical swipe from ever scrubbing (OnManualPan / OnLaneVerticalScroll).
            _laneScroll = UIKit.Scroll("LanesScroll", "lane-scroll", ScrollViewMode.Horizontal);
            _timeline.Add(_laneScroll);

            // The playhead, the ruler and the lanes are ALL children of the scrolling content: the
            // content is static and the head travels across it (item 1/4). BuildStaticTimeline
            // adds the playhead first, so it always paints above the clips, and wires the ruler as
            // the only seek surface (item 7).
            BuildStaticTimeline();

            // No lane labels any more: the reference keeps the left side of the timeline clean.
            // One fixed "+" adds media of any kind (video, image or audio) and, like the playhead,
            // is a child of the band rather than of the scroller, so it never moves while the
            // timeline slides behind it.
            var addMedia = UIKit.IconButton("Add media to the timeline", "plus", BeginAddMedia);
            addMedia.name = "Import_Media";
            addMedia.AddToClassList("lane-add");
            _addMedia = addMedia;
            _timeline.Add(addMedia);

            // Panning is a pure view operation now: the scroller's own drag moves the view and this
            // notification only tracks the offset (item 12). It never pauses, never seeks and never
            // derives a time.
            _laneScroll.RegisterCallback<GeometryChangedEvent>(OnLaneGeometryChanged);
            _laneScroll.horizontalScroller.valueChanged += OnManualPan;
            // Drags and the vertical layer scroll are driven from the root, trickle phase: it sees every
            // event of a pointer whoever has captured it (see the drag controller).
            Root.RegisterCallback<PointerDownEvent>(OnRootPointerDown, TrickleDown.TrickleDown);
            Root.RegisterCallback<PointerMoveEvent>(OnRootPointerMove, TrickleDown.TrickleDown);
            Root.RegisterCallback<PointerUpEvent>(OnRootPointerUp, TrickleDown.TrickleDown);
            Root.RegisterCallback<PointerCancelEvent>(OnRootPointerCancel, TrickleDown.TrickleDown);
            // Pan tracking lives on the scroll view itself: once the ScrollView captures a drag, the
            // lane children lose their pointer, but the scroll view still receives the release.
            Playback.TimeMoved += OnPlaybackTimeMoved;
            Playback.ScrubbingChanged += OnScrubbingChanged;

            var toolbar = UIKit.Scroll("EditingTools", "editing-toolbar", ScrollViewMode.Horizontal);
            _toolbar = toolbar;
            Root.Add(toolbar);
            // Clip tools: shown at the left of the toolbar only while a clip is selected (video or
            // audio). "<" deselects. Unavailable edits stay tappable and explain why they refuse.
            AddClipTool(toolbar, "Back", "back", DeselectClip);
            AddClipTool(toolbar, "Split", "split", DoSplit);
            AddClipTool(toolbar, "Duplicate", "duplicate", DoDuplicate);
            AddClipTool(toolbar, "Volume", "volume", ShowClipVolume);
            AddClipTool(toolbar, "Transition", "split", ShowClipTransition);
            AddClipTool(toolbar, "Delete", "trash", DoDelete);
            foreach (var tool in SectionGate.All)
            {
                var selectedTool = tool;
                var button = UIKit.Button(ToolPanelView.Title(tool), () => ToggleTool(selectedTool),
                    "tool-button", ToolPanelView.IconName(tool));
                button.name = "Tool_" + tool;
                toolbar.Add(button);
                _tools.Add(tool, button);
            }
            _workspace.RegisterCallback<GeometryChangedEvent>(OnWorkspaceGeometryChanged);
            Root.RegisterCallback<DetachFromPanelEvent>(OnDetach);
            UpdateReadouts();
            UpdateUndoRedo();
            // Open at 0:00 every time: the content is static, so the view starts at the leading
            // margin and the playhead is placed from the clock (never from a saved scroll offset).
            ResetTransportToStart();
            RefreshToolbar();
            RebuildSection();
            _repaint = Root.schedule.Execute(() =>
            {
                if (_player != null) _previewFrame.image = PreviewTexture();
                _previewCanvas.MarkDirtyRepaint();
            }).Every(33);
            _repaint.Pause();
            _mediaWarning?.Pause();
            _mediaWarning = Root.schedule.Execute(WarnMissingMedia).StartingIn(200);
        }

        /// <summary>
        /// Inset the editor's content rows by the device safe area without drawing a frame.
        /// Every band (header, preview, timeline, tool bar) keeps a full-width background that
        /// reaches the bezel; only its children move in, so the screen stays edge to edge.
        /// Ordered (left, top, right, bottom).
        /// </summary>
        public void ApplySafeInsets(Vector4 insets)
        {
            float left = insets.x;
            float top = insets.y;
            float right = insets.z;
            float bottom = insets.w;

            // The header fills the status-bar band, so its top inset adds to the base padding.
            _header.style.paddingLeft = left;
            _header.style.paddingRight = right;
            _header.style.paddingTop = top + HeaderPaddingTop;

            _workspace.style.paddingLeft = left;
            _workspace.style.paddingRight = right;

            // Keep the drag readout clear of a notch/rounded corner on devices that report one.
            _splitReadout.style.right = 18f + right;

            // The timeline handles its own side insets: the ruler row is padded and the lane
            // gutters / green "+" column already live in reserved margins, so nothing is clipped.
            // The timeline keeps its fixed height; the nav-bar inset is absorbed by the tool bar
            // below it instead, so the lanes never shrink. max(), not +, so the row keeps the
            // stylesheet's own base gutter (.timeline-ruler-row already pads 12px) instead of
            // eating into the ruler / lane space on a plain rectangular screen.
            _timelineRulerRow.style.paddingLeft = Mathf.Max(left, TimelineRowMinInset);
            _timelineRulerRow.style.paddingRight = Mathf.Max(right, TimelineRowMinInset);

            // The green "+" column is absolutely positioned against the timeline's right edge,
            // so it needs the inset explicitly or it sits under a rounded corner.
            float addRight = Mathf.Max(right, 0f) + LaneAddBaseRight;
            _addMedia.style.right = addRight;

            _toolbar.style.paddingLeft = left;
            _toolbar.style.paddingRight = right;
            _toolbar.style.paddingBottom = bottom;
            _safeBottom = bottom;
            ApplyCaptionChrome();
        }

        /// <summary>
        /// The captions screen is its own page: caption header (back, "Add captions", ⋯, Export), no tool bar,
        /// a slim divider. Everything else returns when it closes.
        /// </summary>
        private void ApplyCaptionChrome()
        {
            if (_captionBack == null) return;
            bool on = CaptionScreen;
            DisplayStyle Show(bool v) => v ? DisplayStyle.Flex : DisplayStyle.None;
            _homeBack.style.display = Show(!on);
            _identity.style.display = Show(!on);
            _captionBack.style.display = Show(on);
            _captionTitle.style.display = Show(on);
            _captionMore.style.display = Show(on && _captionView != null && _captionView.HasMenu);
            _toolbar.style.display = Show(!on);
            _workspace.style.paddingBottom = on ? _safeBottom : 0f; // the hidden tool bar used to absorb it
            _divider.EnableInClassList("section-divider-slim", on);
        }

        private const float HeaderPaddingTop = 4f;
        private const float TimelineRowMinInset = 12f;
        // Matches the stylesheet's `.lane-add { right: 2px }` plus a few px of slack, so the
        // 28px "+" square stays inside its right gutter under a device safe-area inset.
        private const float LaneAddBaseRight = 8f;

        // ==========================================================================================
        // STATIC TIMELINE: static content, moving and draggable playhead.
        // The lane content never moves to follow the head; the head moves across it and the user
        // pans freely. Time comes from PlaybackState only - nothing here reads a time out of the
        // scroll offset.
        // ==========================================================================================

        /// <summary>The clock every new-path system reads. Nothing derives time from scrolling.</summary>
        private PlaybackState Playback => _state.playback;

        private float PixelsPerSecond => Playback.PixelsPerSecond;

        private double TimelineDuration => Playback.Duration;

        /// <summary>
        /// Content-space x for an ITEM inside a lane (clip nose, caption chip, ruler tick): half a
        /// viewport of padding plus t x pps. Absolutely positioned items ignore their parent's
        /// padding, so the padding is part of the position. This is exactly where the scroll offset
        /// t x pps brings the item under the fixed centre playhead. Re-placed on every resize.
        /// </summary>
        private float ClipX(double seconds) =>
            TimelineViewport.PaddingFor(ViewportWidth) + TimelineViewport.ContentX(seconds, PixelsPerSecond);

        /// <summary>The scroll offset that puts a moment under the playhead. The ONLY time -&gt; offset mapping.</summary>
        private float OffsetForTime(double seconds) =>
            TimelineViewport.OffsetForTime(seconds, PixelsPerSecond, TimelineDuration);

        /// <summary>The moment under the centre playhead at a scroll offset. The exact inverse.</summary>
        private double TimeForOffset(float offset) =>
            TimelineViewport.TimeForOffset(offset, PixelsPerSecond, TimelineDuration);

        /// <summary>
        /// Content width = duration x pixels-per-second + a full viewport (half on each side, so 0:00
        /// and the end can both reach the centre playhead). Called on load, on every clip add /
        /// remove / trim (undo-redo), on every zoom change and on every resize. The padding follows
        /// the viewport, the scroll offset does not (offset = time x pps), so a resize never moves
        /// the time.
        /// </summary>
        private void UpdateContentWidth()
        {
            if (_laneContent == null) return;
            // Every item x includes the half-viewport padding, so a resize re-places the ticks too.
            _rulerWindowStart = float.NaN;
            float width = TimelineViewport.ContentWidth(TimelineDuration, PixelsPerSecond, ViewportWidth);
            if (_stripActive) width = Mathf.Max(width, _stripNeededWidth); // keep the whole strip reachable
            _laneContent.style.width = width;
            ApplyTimelineLayout();
            UpdatePlayheadPosition();
            EnsurePlayheadVisible();
        }

        /// <summary>Width of the lane content as currently laid out.</summary>
        private float LaneContentWidth => _laneContent.resolvedStyle.width;

        /// <summary>
        /// Re-applies ruler ticks, clip blocks and caption chips in place - no Clear() / rebuild.
        /// This is what makes pinch zoom cheap enough to run on every pointer move.
        /// </summary>
        private void ApplyTimelineLayout()
        {
            UpdateRulerLabels();
            // The compact reorder strip owns the media geometry while it is open.
            if (!_stripActive)
                foreach (var block in _staticClipBlocks)
                    if (block.Value != null && block.Value.parent != null) ApplyClipGeometry(block.Value, block.Key);
            // Sub-items share ClipX / pps with the media track, so zoom and scroll keep them in sync.
            foreach (var item in SubLayers.Items(_document))
                if (_subItemBlocks.TryGetValue(item.Id, out var block) && block.parent != null)
                    ApplySubItemGeometry(block, item);
        }

        private void ApplySubItemGeometry(VisualElement element, SubItem item)
        {
            float width = Math.Max(2f, (float)(item.Duration * PixelsPerSecond));
            element.style.left = ClipX(item.Start);
            element.style.width = width;
            ApplyChrome(element, width, SubItemLabel(item));
        }

        private void ApplyClipGeometry(VisualElement block, TimelineClip clip)
        {
            if (clip == null) return;
            // The nose uses ClipX (the lane is inset by half a viewport) so the first clip sits
            // under the centre playhead at offset 0. The width is the clip's REAL length: the old 28px
            // minimum drew a clip far wider than its duration, which left a second gap between
            // the clip and whatever followed it.
            float width = Math.Max(1f, (float)(clip.Duration * PixelsPerSecond));
            block.style.left = ClipX(clip.timelineStart);
            block.style.width = width;
            ApplyChrome(block, width, BlockLabel(clip));
        }

        private const float BlockPaddingX = 16f;   // .clip-timed padding 0 8px
        private const float BlockIconWidth = 19f;  // 13px icon + 6px gap
        private const float BlockCharWidth = 6.5f;

        /// <summary>
        /// Icon and label of a block at its current width: the icon hides first, then the text, so a
        /// label is never drawn cut off (plan: Timeline Responsiveness). Cheap enough for every pinch move.
        /// </summary>
        private static void ApplyChrome(VisualElement block, float width, string text)
        {
            var label = block.Q<Label>(className: "button-label");
            var icon = block.Q(className: "line-icon");
            float inner = width - BlockPaddingX;
            // Estimated, not measured: a block is sized before its styles resolve (fresh rebuild), when
            // a measurement reads 0. 11px UI font averages under 6.5px per character.
            float textWidth = label != null && !string.IsNullOrEmpty(text) ? text.Length * BlockCharWidth : 0f;
            var fit = ClipChrome.Decide(inner, textWidth, icon != null ? BlockIconWidth : 0f);
            if (label != null)
            {
                label.text = fit.Text ? text : string.Empty;
                label.style.display = fit.Text ? DisplayStyle.Flex : DisplayStyle.None;
            }
            if (icon != null) icon.style.display = fit.Icon ? DisplayStyle.Flex : DisplayStyle.None;
        }

        private string BlockLabel(TimelineClip clip) =>
            _missingClipIds.Contains(clip.id) ? "Missing media" : ClipLabel(clip);

        private string SubItemLabel(SubItem item)
        {
            if (item.Kind == SubItemKind.Audio)
            {
                var clip = ClipEditing.Find(_document, item.Id, out _);
                return clip != null ? BlockLabel(clip) : string.Empty;
            }
            var caption = SubLayers.FindCaption(_document, item.Id);
            return caption != null ? $"Surah {caption.surah}, {caption.startAyah}-{caption.endAyah}" : string.Empty;
        }

        /// <summary>Clips whose source file is gone: drawn in the missing state, without trim grips.</summary>
        private readonly HashSet<string> _missingClipIds = new HashSet<string>();

        /// <summary>
        /// The playhead is FIXED at the centre of the viewport, so there is nothing to place: only
        /// the time readout follows the clock. The timeline moves under the head (DrivePlaybackScroll
        /// while playing, OnManualPan while the user scrolls).
        /// </summary>
        private void UpdatePlayheadPosition() => UpdateTimeBadge();

        /// <summary>Time readout: always the master clock, live during a drag.</summary>
        private void UpdateTimeBadge()
        {
            if (_timeBadge == null) return;
            _timeBadge.text = TimeFormat.Clock(Playback.CurrentTime);
            _timeBadge.style.display = Playback.IsPlaying || Playback.IsScrubbing ||
                Playback.CurrentTime > 0 ? DisplayStyle.Flex : DisplayStyle.None;
        }

        /// <summary>True while a finger (or the keyboard) owns the playhead.</summary>
        private bool Scrubbing => Playback.IsScrubbing;

        // ---- Scroll scrub: the playhead is FIXED at the centre and the TIMELINE moves ----------
        // While the user holds or flings the timeline, the time under the centre playhead is read
        // from the scroll offset (ApplyScrollTime). While playing, the offset is DRIVEN from the clock
        // instead (DrivePlaybackScroll). The two never run at once: a touch pauses first
        // (BeginScroll), so nothing fights the finger. Every scroll write the editor makes itself is
        // wrapped in _programmaticScrolls, so OnManualPan can tell the user from the editor.

        private bool _scrollScrubbing;
        private readonly HashSet<int> _scrollPointers = new HashSet<int>();
        private int _programmaticScrolls;
        private float _lastScrollOffset;
        private float _scrollSettleSeconds;
        private float _glideTargetOffset = float.NaN;
        private float _rulerTapDownX = float.NaN;
        private const float ScrollSettleSeconds = 0.15f;
        private const float TapSlopPixels = 8f;
        private const float GlideRatePerSecond = 8f;
        private readonly TimelineFling _mainFling = new TimelineFling(); // scroll offset px
        private bool _fingerOnLanes;

        /// <summary>
        /// A finger touched the timeline: pause at once (either direction, whether or not the finger
        /// will move), mark the state as scrubbing (which mutes/pauses audio) and stop driving the
        /// scroll from the clock.
        /// </summary>
        private void BeginScroll()
        {
            if (_scrollScrubbing || _pinching) return;
            _scrollScrubbing = true;
            _scrollSettleSeconds = 0f;
            _lastScrollOffset = _laneScroll.scrollOffset.x;
            _glideTargetOffset = float.NaN;
            if (_player != null)
            {
                _player.SetScrubbing(true);
                if (_player.Playing) _player.Pause();
            }
            Playback.SetPlaying(false);
            Playback.BeginScrub();
            RefreshPlayToggle();
        }

        /// <summary>
        /// The time under the centre playhead follows the scroll offset, and the picture follows it as
        /// a still frame (SeekAndPreview). The lanes coalesce seeks - the newest target wins and one is
        /// in flight at a time - so a fast scroll never backs seeks up.
        /// </summary>
        private void ApplyScrollTime(float offset)
        {
            Playback.ScrubTo(TimeForOffset(offset));
            _player?.SeekAndPreview(Playback.CurrentTime);
            UpdateTimeBadge();
        }

        /// <summary>
        /// The scroller moved. Our own writes are flagged and ignored. A user scroll (finger, or the
        /// fling after it) drives the time; anything else - a fling leaking past a programmatic write
        /// during playback, a layout re-clamp - only records the offset.
        /// </summary>
        private void OnManualPan(float value)
        {
            if (float.IsNaN(value) || _programmaticScrolls > 0) return;
            // A HIDDEN timeline (a section is open) collapses to zero width and its ScrollView re-clamps
            // the offset to 0 at the next layout pass, outside any programmatic write. Taken as a user
            // scroll, that moved the time to 0:00 (device bug 2026-12-04: the caption timeline jumped to
            // the clip start on every scroll until the project was reopened). Never a gesture.
            if (MainTimelineHidden) return;
            // Axis lock: a vertical swipe (or an item drag) must never move time. While the axis is
            // still undecided the scrub runs; if the swipe then turns out vertical, OnScrollPointerMove
            // puts the offset AND the time back where the touch began.
            if (_axisLock == ScrollAxisLock.Vertical || _dragKind != DragKind.None)
            {
                HoldScrollX();
                return;
            }
            _state.timelineScroll = value;
            if (!_scrollScrubbing || _pinching) return;
            ApplyScrollTime(value);
        }

        // ---- Two-axis scrolling: horizontal = time, vertical = sub-layers --------------------

        // The ScrollView is horizontal only (time). Vertical movement of the sub-layers is ours: the
        // media track (ruler + video row) is a fixed header, and the layer area under it is shifted
        // with `top` by _layerScrollY, driven from OnRootPointerMove.
        private enum ScrollAxisLock { None, Horizontal, Vertical }

        private ScrollAxisLock _axisLock;
        private int _axisPointer = -1;
        private Vector2 _axisDown;
        private float _axisLastY;
        private float _axisHoldX;
        private const float AxisDecidePixels = 8f;

        /// <summary>Height of one thumbnail tile inside a media clip (the 56 px lane minus its borders).</summary>
        private const float ClipThumbHeight = 52f;
        private const float MediaHeaderHeight = 90f; // 26 ruler + 56 media lane + 8 gap (see .timeline-sticky)
        private const float LayerRowPitch = 48f;     // 44 row + 4 gap (see .sub-layer-row)
        private float _layerScrollY;
        private float _layerVelocity;

        /// <summary>Puts the timeline back on the offset it had when the gesture began (programmatic).</summary>
        private void HoldScrollX()
        {
            if (Math.Abs(_laneScroll.scrollOffset.x - _axisHoldX) < 0.01f) return;
            _programmaticScrolls++;
            try
            {
                Vector2 current = _laneScroll.scrollOffset;
                _laneScroll.scrollOffset = new Vector2(_axisHoldX, current.y);
                var scroller = _laneScroll.horizontalScroller;
                if (scroller != null && Math.Abs(scroller.value - _axisHoldX) > 0.01f) scroller.value = _axisHoldX;
            }
            finally
            {
                _programmaticScrolls--;
            }
        }

        /// <summary>How far the layer area can scroll: all rows minus the space under the media header.</summary>
        private float MaxLayerScroll()
        {
            // While a sub-item is dragged the layers scroll without limit: pulling down past the last
            // row keeps opening empty space, and the drop there creates a new layer. Once the drag ends
            // the next rebuild clamps back to the real row count.
            if (_dragKind == DragKind.Sub && _dragMoved) return float.MaxValue;
            float viewport = _laneScroll.resolvedStyle.height;
            if (float.IsNaN(viewport) || viewport <= 0f) return float.MaxValue; // not laid out yet
            return Mathf.Max(0f, _layerRows.Count * LayerRowPitch - (viewport - MediaHeaderHeight));
        }

        private void SetLayerScroll(float y)
        {
            _layerScrollY = Mathf.Clamp(y, 0f, MaxLayerScroll());
            if (_layerArea != null) _layerArea.style.top = -_layerScrollY;
        }

        private void ScrollLayersBy(float dy) => SetLayerScroll(_layerScrollY + dy);

        /// <summary>Fling: keeps the layers gliding after a vertical swipe ends.</summary>
        private void UpdateLayerInertia(float deltaTime)
        {
            if (_axisLock == ScrollAxisLock.Vertical && _scrollPointers.Count > 0) return; // the finger drives it
            if (Mathf.Abs(_layerVelocity) < 15f) { _layerVelocity = 0f; return; }
            float before = _layerScrollY;
            ScrollLayersBy(_layerVelocity * deltaTime);
            if (Mathf.Approximately(before, _layerScrollY)) _layerVelocity = 0f;
            _layerVelocity *= Mathf.Exp(-5f * deltaTime);
        }

        /// <summary>
        /// Leaves the scroll scrub: land the picture on the FINAL time with one seek and STAY PAUSED.
        /// A scrub never auto-resumes. Both clocks end on the transport's clamped time, so the next
        /// Play is a pure resume, and the scroll is snapped onto that exact time.
        /// </summary>
        private void EndScroll()
        {
            if (!_scrollScrubbing) return;
            _scrollScrubbing = false;
            _mainFling.Stop();
            _fingerOnLanes = false;
            _glideTargetOffset = float.NaN;
            _scrollSettleSeconds = 0f;
            double finalTime = Playback.CurrentTime;
            Playback.EndScrub();
            if (_player != null)
            {
                _player.EndScrubAndSeek(finalTime);
                if (Math.Abs(_player.CurrentTime - Playback.CurrentTime) > PlaybackState.Epsilon)
                    Playback.Seek(_player.CurrentTime);
            }
            Playback.SetPlaying(false);
            RefreshPlayToggle();
            DriveScroll(OffsetForTime(Playback.CurrentTime));
            UpdateTimeBadge();
        }

        /// <summary>
        /// Per frame while a scroll scrub is open: with no finger down, a ruler-tap glide moves the
        /// view to its target, and once the offset has been still for a moment (the fling is over) the
        /// scrub ends.
        /// </summary>
        private void UpdateScrollScrub(float deltaTime)
        {
            if (!_scrollScrubbing) return;
            if (MainTimelineHidden)
            {
                // The section's own timeline owns time now: close the main scrub where it is.
                _scrollPointers.Clear();
                EndScroll();
                return;
            }
            float offset = _laneScroll.scrollOffset.x;
            float now = Time.realtimeSinceStartup;
            if (_pinching || _scrollPointers.Count > 0)
            {
                // Finger on the lanes: record its path for the glide (a vertical swipe holds x still).
                if (!_pinching && _axisLock != ScrollAxisLock.Vertical) _mainFling.AddSample(now, offset);
                if (!_fingerOnLanes) _mainFling.Stop();
                _fingerOnLanes = !_pinching;
                _scrollSettleSeconds = 0f;
                _lastScrollOffset = offset;
                _glideTargetOffset = float.NaN;
                return;
            }
            if (_fingerOnLanes)
            {
                _fingerOnLanes = false;
                if (_axisLock != ScrollAxisLock.Vertical) _mainFling.TryStart(now);
                else _mainFling.ClearSamples();
            }
            if (_mainFling.Active)
            {
                // The glide moves the view AND the time through the same scrub path as the finger.
                float wanted = offset + _mainFling.Step(deltaTime);
                DriveScroll(wanted);
                float landed = _laneScroll.scrollOffset.x;
                ApplyScrollTime(landed);
                if (Math.Abs(landed - wanted) > 0.5f) _mainFling.Stop(); // reached an end of the project
                _lastScrollOffset = landed;
                _scrollSettleSeconds = 0f;
                return;
            }
            if (!float.IsNaN(_glideTargetOffset))
            {
                float diff = _glideTargetOffset - offset;
                float next = Math.Abs(diff) <= 0.5f
                    ? _glideTargetOffset
                    : offset + diff * (1f - Mathf.Exp(-GlideRatePerSecond * deltaTime));
                DriveScroll(next);
                ApplyScrollTime(next);
                if (next == _glideTargetOffset) _glideTargetOffset = float.NaN;
                _lastScrollOffset = _laneScroll.scrollOffset.x;
                _scrollSettleSeconds = 0f;
                return;
            }
            if (Math.Abs(offset - _lastScrollOffset) >= 0.5f)
            {
                _lastScrollOffset = offset;
                _scrollSettleSeconds = 0f;
                return;
            }
            _scrollSettleSeconds += deltaTime;
            if (_scrollSettleSeconds >= ScrollSettleSeconds) EndScroll();
        }

        private void OnScrollPointerDown(PointerDownEvent evt)
        {
            if (evt.button != 0) return;
            if (_scrollPointers.Count == 0 || evt.pointerId == _axisPointer)
            {
                // A new touch decides its own axis; an earlier fling's lock ends here.
                _axisLock = ScrollAxisLock.None;
                _axisPointer = evt.pointerId;
                _axisDown = evt.position;
                _axisLastY = evt.position.y;
                _axisHoldX = _laneScroll.scrollOffset.x;
                _layerVelocity = 0f;
            }
            _scrollPointers.Add(evt.pointerId);
            if (!_pinching) BeginScroll();
        }

        private void OnScrollPointerUp(PointerUpEvent evt) => _scrollPointers.Remove(evt.pointerId);

        private void OnScrollPointerCancel(PointerCancelEvent evt) => _scrollPointers.Remove(evt.pointerId);

        /// <summary>
        /// Keyboard scrub (accessibility + desktop testing): one instant at a time, through the SAME
        /// begin / time-from-offset / end path as a finger.
        /// </summary>
        private void BeginKeyboardScrub()
        {
            KeyboardScrubTo(Playback.CurrentTime);
        }

        /// <summary>
        /// Item 15: the app is going to the background (shade opened, app switched, screen locked).
        /// Remember whether it was playing, pause both lanes and clear the play flag. The clock is
        /// NOT moved: the user must come back to the same frame.
        /// </summary>
        public void OnAppPause()
        {
            _resumeAfterFocus = Playback.IsPlaying || (_player != null && _player.Playing);
            if (Scrubbing)
            {
                // A drag cannot survive a focus change: finish it at the current position first.
                EndScroll();
                _resumeAfterFocus = false;
            }
            PausePlayback();
            _player?.SuspendForBackground();
            Playback.SetPlaying(false);
            RefreshPlayToggle();
        }

        /// <summary>
        /// Item 15: focus is back. Re-seek both lanes to the stored time and wait for the picture to
        /// be ready before resuming - and only resume if it was playing before. A pause that
        /// happened while we were away is never overridden.
        /// </summary>
        public void OnAppResume()
        {
            if (_player == null) return;
            _player.PrepareForForeground();
            double time = Playback.CurrentTime;
            Playback.SetPlaying(false);
            if (_player.Playing) _player.Pause();
            _player.Seek(time);
            if (_resumeAfterFocus)
            {
                _resumeAfterFocus = false;
                PlayFrom(time);
            }
            else
            {
                RefreshPlayToggle();
                UpdatePlayheadPosition();
            }
        }
        /// <summary>
        /// The master clock moved: redraw the head. The transport advances its own clock by the same
        /// delta, so forwarding this movement a second time is what made playback race the decoder.
        /// </summary>
        private void OnPlaybackTimeMoved(double movement)
        {
            UpdatePlayheadPosition();
        }
        // ==========================================================================================
        // TIMELINE DOM. The lanes are inset by half a viewport and the playhead is a FIXED overlay at
        // the centre of the viewport, outside the scroller. Scrolling the timeline IS scrubbing
        // (time = offset / pps); a tap on the ruler glides that moment under the playhead, and a
        // tap on a clip only selects it.
        // ==========================================================================================

        /// <summary>Width of the fixed playhead column (the grip is as wide as the column).</summary>
        private const float PlayheadWidth = 14f;

        private readonly Dictionary<TimelineClip, VisualElement> _staticClipBlocks =
            new Dictionary<TimelineClip, VisualElement>();
        // Sub-layer item blocks, by item id.
        private readonly Dictionary<string, VisualElement> _subItemBlocks = new Dictionary<string, VisualElement>();

        private void BuildStaticTimeline()
        {
            // The measure/layout path (UpdateContentWidth, UpdateRulerLabels) works on a hidden lane
            // content and updates every part in place.
            _laneScroll.horizontalScrollerVisibility = ScrollerVisibility.Hidden;
            _laneScroll.contentContainer.AddToClassList("timeline-content");
            // The scroll offset IS the time: no elastic overscroll, or a bounce past either end would
            // read as a time outside the project.
            _laneScroll.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
            // No built-in inertia (it glided ~20 s per flick): the glide is ours (_mainFling, the same
            // physics as the caption timeline), driven in UpdateScrollScrub through the scrub path.
            _laneScroll.scrollDecelerationRate = 0f;
            EnablePinchFloor(_laneScroll);
            // The scroll view itself sees every finger on the timeline - in the TRICKLE phase, so no
            // child can swallow it, also after the scroller captures a drag - and owns "pause on
            // touch" and "finger up".
            _laneScroll.RegisterCallback<PointerDownEvent>(OnScrollPointerDown, TrickleDown.TrickleDown);
            _laneScroll.RegisterCallback<PointerUpEvent>(OnScrollPointerUp, TrickleDown.TrickleDown);
            _laneScroll.RegisterCallback<PointerCancelEvent>(OnScrollPointerCancel, TrickleDown.TrickleDown);

            var content = _laneContent;
            if (_laneContent == null)
            {
                content = UIKit.Element("LaneContent", "lane-content");
                _laneScroll.Add(content);
                _laneContent = content;
            }

            // Sub-layers first, the sticky media header LAST: USS has no z-index, so the header paints
            // (and hit-tests) above any layer row that scrolls up underneath it.
            _layerArea = UIKit.Element("LayerArea", "layer-area", content);
            EnablePinchFloor(_layerArea);
            _stickyHeader = UIKit.Element("MediaTrackHeader", "timeline-sticky", content);

            // The ruler spot in the lane content. Scrolling it scrubs like any other part of the
            // timeline; a TAP on it glides that moment under the centre playhead.
            _rulerTrack = UIKit.Element("RulerTrack", "ruler-track", _stickyHeader);
            _rulerHit = _rulerTrack;
            _rulerTrack.RegisterCallback<PointerDownEvent>(OnRulerPointerDown);
            _rulerTrack.RegisterCallback<PointerUpEvent>(OnRulerPointerUp);
            _rulerTrack.RegisterCallback<KeyDownEvent>(OnScrubKeyDown);
            _rulerTrack.focusable = true;

            _videoLane = UIKit.Element("VideoLane", "lane-track video-lane", _stickyHeader);
            // Clips, sub-items and ticks are placed with ClipX: half a viewport + time x pps, so the
            // scroll offset time x pps brings that moment under the fixed centre playhead.
            EnablePinchFloor(_videoLane);

            // The playhead is a SIBLING OVERLAY of the scroll view, added after it, so it paints above
            // every track, clip and ruler tick and never scrolls with them. UI Toolkit has no
            // z-index: siblings paint in child order, so "added later" is what puts it on top.
            BuildPlayhead(_timeline);
        }

        /// <summary>
        /// The fixed centre playhead: grip, stem and hairline. It ignores pointers entirely, so every
        /// touch reaches the timeline underneath - scrolling the timeline is the only way to scrub.
        /// </summary>
        private void BuildPlayhead(VisualElement band)
        {
            _playhead = UIKit.Element("Playhead", "playhead", band);
            _playhead.pickingMode = PickingMode.Ignore;
            UIKit.Element("PlayheadGrip", "playhead-grip", _playhead).pickingMode = PickingMode.Ignore;
            UIKit.Element("PlayheadStem", "playhead-stem", _playhead).pickingMode = PickingMode.Ignore;
            UIKit.Element("PlayheadLine", "playhead-line", _playhead).pickingMode = PickingMode.Ignore;
        }

        /// <summary>
        /// Centres the playhead on the lane viewport (a rect in the timeline band's frame) and starts
        /// it at the top of the lanes, just under the ruler row.
        /// </summary>
        private void PlacePlayhead(Rect viewport)
        {
            if (_playhead == null) return;
            if (float.IsNaN(viewport.x) || float.IsNaN(viewport.width) || !(viewport.width > 0f)) return;
            _playhead.style.left = viewport.x + viewport.width * 0.5f - PlayheadWidth * 0.5f;
            if (!float.IsNaN(viewport.y)) _playhead.style.top = viewport.y;
        }

        /// <summary>
        /// Binds the lane area to the pinch listeners. ScrollView only starts panning with two
        /// pointers, so a second finger must be seen here, BEFORE the ScrollView decides: the
        /// manipulator is disabled for the gesture and both pointers are re-dispatched below.
        /// </summary>
        private void EnablePinchFloor(VisualElement target)
        {
            if (target == null) return;
            target.RegisterCallback<PointerDownEvent>(OnLanePointerDown);
            target.RegisterCallback<PointerMoveEvent>(OnLanePointerMove);
            target.RegisterCallback<PointerUpEvent>(OnLanePointerUp);
            target.RegisterCallback<PointerCancelEvent>(OnLanePointerCancel);
            target.RegisterCallback<PointerCaptureOutEvent>(OnLanePointerCaptureOut);
        }

        /// <summary>
        /// Keyboard seek (accessibility + desktop): Left/Right on the ruler moves one frame-ish step
        /// through the SAME scroll scrub as a finger, so audio and picture are re-anchored identically.
        /// </summary>
        private void OnScrubKeyDown(KeyDownEvent evt)
        {
            if (_player == null || _pinching) return;
            double step = evt.shiftKey ? 1d : 1d / 30d;
            double target;
            switch (evt.keyCode)
            {
                case KeyCode.LeftArrow: target = Playback.CurrentTime - step; break;
                case KeyCode.RightArrow: target = Playback.CurrentTime + step; break;
                case KeyCode.Home: target = 0d; break;
                case KeyCode.End: target = Playback.Duration; break;
                default: return;
            }
            evt.StopPropagation();
            KeyboardScrubTo(target);
        }

        /// <summary>One discrete scrub for a keyboard seek (no pointer involved).</summary>
        private void KeyboardScrubTo(double seconds)
        {
            if (_scrollScrubbing) return;
            BeginScroll();
            float offset = OffsetForTime(Math.Clamp(seconds, 0d, Playback.Duration));
            DriveScroll(offset);
            ApplyScrollTime(offset);
            EndScroll();
        }

        // ---- Ruler tap: glide the tapped moment under the playhead -------------------------------

        private void OnRulerPointerDown(PointerDownEvent evt)
        {
            if (evt.button != 0 || _pinching) return;
            _rulerTapDownX = ViewportX(evt.position);
        }

        private void OnRulerPointerUp(PointerUpEvent evt)
        {
            if (float.IsNaN(_rulerTapDownX)) return;
            float x = ViewportX(evt.position);
            bool tap = Math.Abs(x - _rulerTapDownX) <= TapSlopPixels;
            _rulerTapDownX = float.NaN;
            if (!tap || _pinching || !_scrollScrubbing || PixelsPerSecond <= 0f) return;
            // Pointer x in the viewport -> content x -> lane (item) x -> time -> the offset that
            // centres it. A drag is a scroll, never a tap, so it never reaches here.
            float itemX = _laneScroll.scrollOffset.x + x - TimelineViewport.PaddingFor(ViewportWidth);
            _glideTargetOffset = OffsetForTime(itemX / PixelsPerSecond);
        }

        // ---- Pinch floor (item 13) -------------------------------------------------------------

        private void OnLanePointerDown(PointerDownEvent evt)
        {
            if (evt.button != 0) return;
            _touches.IntersectWith(_fingers); // only fingers that are really down can start a pinch
            _touches.Add(evt.pointerId);
            _pointerPanelPositions[evt.pointerId] = evt.position;
            if (_pinching) return;
            // The ScrollView starts a two-pointer pan with the SECOND finger; this floor runs
            // before it and claims that finger for the pinch instead.
            if (_touches.Count < 2) return;
            if (_laneScroll.HasPointerCapture(evt.pointerId)) _laneScroll.ReleasePointer(evt.pointerId);
            evt.StopPropagation();
            SuppressScrollInertia();
            var ids = new List<int>(_touches);
            ids.Sort();
            _pinchPointerA = ids[0];
            _pinchPointerB = ids[1];
            BeginPinch();
        }

        private void OnLanePointerMove(PointerMoveEvent evt)
        {
            _pointerPanelPositions[evt.pointerId] = evt.position;
            if (!_pinching || (evt.pointerId != _pinchPointerA && evt.pointerId != _pinchPointerB)) return;
            evt.StopPropagation();
            UpdatePinch();
        }

        private void OnLanePointerUp(PointerUpEvent evt)
        {
            _touches.Remove(evt.pointerId);
            _pointerPanelPositions.Remove(evt.pointerId);
            if (!_pinching) return;
            if (evt.pointerId != _pinchPointerA && evt.pointerId != _pinchPointerB) return;
            if (_laneScroll.HasPointerCapture(evt.pointerId)) _laneScroll.ReleasePointer(evt.pointerId);
            EndPinch();
        }

        private void OnLanePointerCancel(PointerCancelEvent evt)
        {
            _touches.Remove(evt.pointerId);
            _pointerPanelPositions.Remove(evt.pointerId);
            if (_pinching && (evt.pointerId == _pinchPointerA || evt.pointerId == _pinchPointerB))
                EndPinch();
        }

        private void OnLanePointerCaptureOut(PointerCaptureOutEvent evt)
        {
            if (_pinching && (evt.pointerId == _pinchPointerA || evt.pointerId == _pinchPointerB))
                EndPinch();
            else _touches.Remove(evt.pointerId);
        }

        /// <summary>
        /// Stops a fling the moment a second finger starts a pinch: re-writing the offset under
        /// the finger cancels the inertia animation, exactly as the old settle did.
        /// </summary>
        private void SuppressScrollInertia()
        {
            SetLaneScroll(_laneScroll.scrollOffset.x);
        }

        /// <summary>
        /// An x inside the lane viewport for a pointer event. `eventScreenPosition` is in panel
        /// world space (what UIElements uses to hit-test), so converting it through world space
        /// puts it in the scroller's frame - the same frame the scroll offset uses.
        /// </summary>
        private float ViewportX(Vector2 eventScreenPosition)
        {
            if (_laneScroll == null) return eventScreenPosition.x;
            return _laneScroll.WorldToLocal(eventScreenPosition).x;
        }

        /// <summary>
        /// The lean per-frame scroll write: puts the timeline at an offset without touching anything
        /// else. Flagged programmatic, so OnManualPan ignores it, and a no-op when already there
        /// (ScrollView ignores an equal write anyway, and this skips the work).
        /// </summary>
        /// <summary>True while a section covers the main timeline (it is display:none and cannot be touched).</summary>
        private bool MainTimelineHidden => _timeline != null && _timeline.style.display == DisplayStyle.None;

        private void DriveScroll(float offset)
        {
            // Hidden: the collapsed ScrollView would clamp the write to 0 anyway. Re-synced on show.
            if (MainTimelineHidden) return;
            float content = TimelineViewport.ContentWidth(TimelineDuration, PixelsPerSecond, ViewportWidth);
            float clamped = TimelineViewport.ClampOffset(offset, content, ViewportWidth);
            if (Math.Abs(_laneScroll.scrollOffset.x - clamped) < 0.01f) return;
            _programmaticScrolls++;
            try
            {
                Vector2 current = _laneScroll.scrollOffset;
                _laneScroll.scrollOffset = new Vector2(clamped, current.y);
            }
            finally
            {
                _programmaticScrolls--;
            }
            _state.timelineScroll = clamped;
        }

        /// <summary>
        /// Playback mode: the timeline glides under the fixed playhead because the scroll offset is
        /// DRIVEN from the clock every frame (the clock is the transport's own, see
        /// FollowTransportClock). Off while a finger or a fling owns the view, or while pinching.
        /// </summary>
        private void DrivePlaybackScroll()
        {
            if (!Playback.IsPlaying || _scrollScrubbing || _pinching) return;
            DriveScroll(OffsetForTime(Playback.CurrentTime));
        }

        /// <summary>Cancels a glide that is still running (Play pressed, a new touch, a pinch).</summary>
        private void KillFling()
        {
            _mainFling.Stop();
            _mainFling.ClearSamples();
        }

        /// <summary>
        /// Brings the SCROLL to the clock after a reload, a resize, an undo or a zoom. The head is
        /// fixed, so it is the timeline that moves. Skipped while a finger or a pinch owns the view.
        /// </summary>
        private void EnsurePlayheadVisible()
        {
            if (_scrollScrubbing || _pinching) return;
            SetLaneScroll(OffsetForTime(Playback.CurrentTime));
        }

        /// <summary>
        /// Writes the lane scroll offset so it always lands. ScrollView.scrollOffset IGNORES a value
        /// that equals the stored one, so the scroller's value is written too - the exact reason the
        /// old auto-follow could stall on a value it believed it already had.
        /// </summary>
        private void SetLaneScroll(float offset)
        {
            if (MainTimelineHidden) return; // re-synced by RebuildSection when the timeline shows again
            float content = TimelineViewport.ContentWidth(TimelineDuration, PixelsPerSecond, ViewportWidth);
            float clamped = TimelineViewport.ClampOffset(offset, content, ViewportWidth);
            _programmaticScrolls++;
            try
            {
                Vector2 current = _laneScroll.scrollOffset;
                _laneScroll.scrollOffset = new Vector2(clamped, current.y);
                var scroller = _laneScroll.horizontalScroller;
                if (scroller != null && Math.Abs(scroller.value - clamped) > 0.01f) scroller.value = clamped;
            }
            finally
            {
                _programmaticScrolls--;
            }
            _state.timelineScroll = clamped;
            // A content width that was just rewritten is not reflected in the scroller's range yet,
            // and ScrollView re-clamps its own offset once it is - silently undoing this write. The
            // re-apply runs after that layout pass, and only when the post-layout offset is a real
            // discrepancy inside the now-known range. A finger on the timeline always wins.
            _laneScroll.schedule.Execute(() =>
            {
                if (_scrollScrubbing || _pinching || MainTimelineHidden) return;
                float width = LaneContentWidth;
                float viewport = ViewportWidth;
                if (!(width > 0f) || !(viewport > 0f)) return; // range not measurable yet
                float wanted = TimelineViewport.ClampOffset(offset, width, viewport);
                if (Math.Abs(_laneScroll.scrollOffset.x - wanted) <= 0.5f) return;
                _programmaticScrolls++;
                try
                {
                    Vector2 again = _laneScroll.scrollOffset;
                    _laneScroll.scrollOffset = new Vector2(wanted, again.y);
                    var bar = _laneScroll.horizontalScroller;
                    if (bar != null && Math.Abs(bar.value - wanted) > 0.01f) bar.value = wanted;
                }
                finally
                {
                    _programmaticScrolls--;
                }
                _state.timelineScroll = wanted;
            });
        }

        // ---- Item 13: pinch zoom ---------------------------------------------------------------

        private void BeginPinch()
        {
            CancelDrag(); // a second finger turns the gesture into a zoom
            _pinching = true;
            _touches.Clear();
            Playback.SetPlaying(false);
            if (_player != null && _player.Playing) _player.Pause();
            EndScroll();
            RefreshPlayToggle();
            _player?.SetScrubbing(true);

            Vector2 a = PinchScreenPosition(_pinchPointerA);
            Vector2 b = PinchScreenPosition(_pinchPointerB);
            _pinchStartDistance = Mathf.Max(1f, TimelineViewport.TouchDistance(b.x - a.x, b.y - a.y));
            _pinchStartPps = PixelsPerSecond;
            _pinchTime = Playback.CurrentTime;
        }

        private void UpdatePinch()
        {
            if (!_pinching) return;
            Vector2 a = PinchScreenPosition(_pinchPointerA);
            Vector2 b = PinchScreenPosition(_pinchPointerB);
            float distance = Mathf.Max(1f, TimelineViewport.TouchDistance(b.x - a.x, b.y - a.y));

            // Zoom is absolute against the START of the gesture (not incremental), so a rounding
            // error can never accumulate across frames.
            float ratio = distance / _pinchStartDistance;
            Playback.SetPixelsPerSecond(TimelineViewport.ZoomedPixelsPerSecond(_pinchStartPps, ratio));

            // Re-layout first, then realign the offset: the moment under the CENTRE playhead when the
            // pinch began stays under it (offset = time x the new scale).
            UpdateContentWidthForZoom();
            SetLaneScroll(OffsetForTime(_pinchTime));
        }

        /// <summary>Sizes the content for the current zoom and re-places ruler/clips. No scroll write.</summary>
        private float UpdateContentWidthForZoom()
        {
            float width = TimelineViewport.ContentWidth(TimelineDuration, PixelsPerSecond, ViewportWidth);
            _laneContent.style.width = width;
            ApplyTimelineLayout();
            return width;
        }

        private void EndPinch()
        {
            if (!_pinching) return;
            _pinching = false;
            _player?.SetScrubbing(false);
            if (_player != null) _player.Seek(Playback.CurrentTime);
            _pinchPointerA = -1;
            _pinchPointerB = -1;
            _touches.Clear();
            _scrollPointers.Clear();
            EnsurePlayheadVisible();
        }

        private readonly Dictionary<int, Vector2> _pointerPanelPositions = new Dictionary<int, Vector2>();

        /// <summary>Where a tracked pointer currently is, in lane-viewport space.</summary>
        private Vector2 PinchScreenPosition(int pointerId)
        {
            if (!_pointerPanelPositions.TryGetValue(pointerId, out var panel)) return Vector2.zero;
            return _laneScroll.WorldToLocal(panel);
        }

        // ---- Item 14: ruler rendering -----------------------------------------------------------

        private const float StaticRulerSlackPixels = 128f;

        /// <summary>
        /// Draws the ruler for the window on screen. Idempotent and pooled: the SAME labels are
        /// re-placed as the timeline scrolls, and nothing is touched while the window has not moved.
        /// Positions come from ClipX, so ticks and clips can never disagree.
        /// </summary>
        private float _rulerWindowPps = float.NaN, _rulerWindowViewport = float.NaN;

        private void UpdateRulerLabels()
        {
            if (_rulerTrack == null) return;
            bool hasMedia = TimelineDuration > 1e-6;
            if (_rulerPlaceholder != null)
                _rulerPlaceholder.style.display = hasMedia ? DisplayStyle.None : DisplayStyle.Flex;

            if (!hasMedia)
            {
                ClearRulerLabels();
                _rulerWindowStart = float.NaN;
                _rulerWindowEnd = float.NaN;
                return;
            }

            float viewport = ViewportWidth;
            if (viewport <= 0f || float.IsNaN(viewport)) return;

            float offset = _laneScroll.scrollOffset.x;
            if (float.IsNaN(offset) || float.IsInfinity(offset)) return;
            // Labels sit in CONTENT space, so scrolling does not move them: the built window is kept
            // while the view stays well inside it (rebuilt per frame it cost a list, strings and style
            // writes on every scrolled frame). A zoom or resize resets the window (_rulerWindowStart NaN).
            if (_rulerLabels.Count > 0 && !float.IsNaN(_rulerWindowStart) &&
                offset >= _rulerWindowStart + StaticRulerSlackPixels * 0.25f &&
                offset + viewport <= _rulerWindowEnd - StaticRulerSlackPixels * 0.25f &&
                Mathf.Approximately(_rulerWindowPps, PixelsPerSecond) && Mathf.Approximately(_rulerWindowViewport, viewport))
                return;
            float from = offset - StaticRulerSlackPixels;
            float to = offset + viewport + StaticRulerSlackPixels;
            _rulerWindowPps = PixelsPerSecond;
            _rulerWindowViewport = viewport;
            _rulerWindowStart = from;
            _rulerWindowEnd = to;

            // The window is in content space; lanes are inset by half a viewport, so subtract that
            // padding before turning an x into a time.
            float pad = TimelineViewport.PaddingFor(viewport);
            List<double> ticks = TimelineRuler.TicksInRange(
                Math.Max(0d, (from - pad) / PixelsPerSecond), Math.Max(0d, (to - pad) / PixelsPerSecond),
                TimelineDuration, PixelsPerSecond);
            int shown = 0;
            for (int i = 0; i < ticks.Count; i++)
            {
                Label label = i < _rulerLabels.Count ? _rulerLabels[i] : AddRulerLabel();
                if (label == null) break;
                string text = TimeFormat.Clock(ticks[i]);
                if (label.text != text) label.text = text;
                // Same grid as the clips (lane inset by half a viewport) and the same instant
                // the fixed playhead reads at that scroll offset. The CSS `translate: -9px 0` centres the text on it.
                label.style.left = ClipX(ticks[i]);
                label.style.display = DisplayStyle.Flex;
                shown++;
            }
            for (int i = shown; i < _rulerLabels.Count; i++)
                _rulerLabels[i].style.display = DisplayStyle.None;
        }

        private Label AddRulerLabel()
        {
            if (_rulerLabels.Count >= TimelineRuler.MaxTicks) return null;
            var label = UIKit.Text(string.Empty, "ruler-tick", _rulerTrack);
            _rulerLabels.Add(label);
            return label;
        }

        // ---- Content (static clips) -------------------------------------------------------------

        /// <summary>
        /// Rebuilds the clip blocks and caption chips from the document. Only the LANES are cleared:
        /// the playhead and the ruler are permanent children of the content and are never removed,
        /// so a rebuild can never steal a gesture from under the user's finger. Every block is
        /// placed through ClipX, and the content width is recomputed (item 3).
        /// </summary>
        private void RebuildTimelineContent()
        {
            if (_videoLane == null || _layerArea == null) return;
            EndDrag();
            _pressedBlock = null; // the blocks are rebuilt below
            TimelineLayout.LayoutVideo(_document.videoClips);
            Playback.SetDuration(TimelineLayout.ProjectDuration(_document));

            _videoLane.Clear();
            _layerArea.Clear();
            _layerRows.Clear();
            _staticClipBlocks.Clear();
            _subItemBlocks.Clear();
            _missingClipIds.Clear();
            foreach (var c in _document.videoClips)
                if (c != null && !MediaAvailable(c.mediaAssetId)) _missingClipIds.Add(c.id);
            foreach (var c in _document.audioClips)
                if (c != null && !MediaAvailable(c.mediaAssetId)) _missingClipIds.Add(c.id);

            // 1. Fixed primary media track: video + image clips, sequential and gapless.
            foreach (var clip in _document.videoClips)
            {
                if (clip == null) continue;
                var block = StaticClipBlock(clip, ClipLane.Video);
                _staticClipBlocks[clip] = block;
                _videoLane.Add(block);
            }

            var items = SubLayers.Items(_document);
            if (_document.videoClips.Count == 0 && items.Count == 0)
            {
                UIKit.Element("EmptyTrack", "empty-track", _videoLane);
            }

            // 2. Sub-layers: one row per layerIndex (unlimited). Every item always shows in its own row,
            //    so both its horizontal and its vertical position stay visible; selection only highlights.
            int layers = SubLayers.LayerCount(_document);
            for (int i = 0; i < layers; i++)
            {
                var row = UIKit.Element("SubLayer_" + i, "sub-layer-row", _layerArea);
                EnablePinchFloor(row);
                _layerRows.Add(row);
            }
            foreach (var item in items)
            {
                if (item.Layer < 0 || item.Layer >= _layerRows.Count) continue;
                var block = SubItemBlock(item);
                _subItemBlocks[item.Id] = block;
                _layerRows[item.Layer].Add(block);
            }

            RefreshSelectionClasses(); // selected block last, so its outside trim grips are on top
            UpdateContentWidth();
            RefreshPreviewPlaceholder();
            SetLayerScroll(_layerScrollY);
        }

        /// <summary>
        /// One media clip block (video / image). A tap selects; hold 500 ms to grab it, then drag
        /// sideways to reorder (see the drag controller below). Seeking belongs to the ruler.
        /// </summary>
        private VisualElement StaticClipBlock(TimelineClip clip, ClipLane lane)
        {
            bool missing = _missingClipIds.Contains(clip.id);
            var asset = _document.FindMedia(clip.mediaAssetId);
            string icon = missing ? "warning" : asset != null && asset.kind == MediaKind.Image ? "image" : "video";
            var block = UIKit.Button(string.Empty, null, "clip-timed media" + (missing ? " missing" : ""), icon);
            block.name = "Clip_" + clip.id;
            ApplyClipGeometry(block, clip);
            block.EnableInClassList("selected", clip.id == _state.selectedClipId);
            var id = clip.id;
            // Keyboard / navigation "submit" still selects through clicked.
            block.clicked += () => SelectClip(id, lane);
            // A Button's pointer manipulator captures the finger and swallows the pointer events, so
            // pointer activation is off and a touch tap is detected here instead.
            block.clickable.activators.Clear();
            // A selected clip drags at once; an unselected one after a short hold (which also selects it).
            WirePress(block, id, lane, DragKind.Media);
            EnablePinchFloor(block);
            if (!missing)
            {
                AttachClipVisual(block, clip);
                AddTrimGrips(block, id, lane);
            }
            return block;
        }

        /// <summary>
        /// Left / right trim handles. They show only on the selected item (USS) and start a trim drag;
        /// the press never reaches the block, so grabbing a grip can't start a reorder or a move.
        /// </summary>
        private void AddTrimGrips(VisualElement block, string id, ClipLane lane)
        {
            foreach (var edge in new[] { TrimEdge.Start, TrimEdge.End })
            {
                var grip = UIKit.Element("TrimGrip_" + edge,
                    "trim-grip " + (edge == TrimEdge.Start ? "trim-grip--start" : "trim-grip--end"), block);
                var handle = UIKit.Element("TrimGripHandle", "trim-grip-handle", grip);
                handle.pickingMode = PickingMode.Ignore;
                UIKit.Element("TrimGripBar", "trim-grip-bar", handle).pickingMode = PickingMode.Ignore;
                var gripEdge = edge;
                grip.RegisterCallback<PointerDownEvent>(e =>
                {
                    if (e.button != 0 || _dragKind != DragKind.None || _pinching) return;
                    if (_state.selectedClipId != id) return;
                    e.StopPropagation();
                    BeginTrim(block, id, lane, gripEdge, e.pointerId, e.position);
                });
                EnablePinchFloor(grip);
            }
        }

        /// <summary>
        /// Real picture / waveform behind a clip block, decoded from the project's own file. While it
        /// loads (or if it cannot be decoded) the plain block stays: nothing is faked.
        /// </summary>
        private void AttachClipVisual(VisualElement block, TimelineClip clip)
        {
            var asset = _document.FindMedia(clip.mediaAssetId);
            string path = asset == null ? null : _app.Repository.MediaPath(_document.metadata.id, asset);
            if (path == null) return;
            AttachCaptionStrip(block, clip);
            if (asset.kind == MediaKind.Audio)
            {
                var wave = new WaveformElement { name = "Waveform" };
                block.Insert(0, wave);
                TimelineThumbnails.RequestPeaks(_app, path, asset.durationSeconds,
                    peaks => wave.Set(peaks, clip.sourceIn, clip.Duration));
                return;
            }
            var thumb = new VisualElement { name = "Thumb", pickingMode = PickingMode.Ignore };
            thumb.AddToClassList("clip-thumb");
            block.Insert(0, thumb);
            bool image = asset.kind == MediaKind.Image;
            TimelineThumbnails.RequestThumb(_app, path, image, clip.sourceIn, tex =>
            {
                if (tex == null) return;
                float tileW = ClipThumbHeight * tex.width / Mathf.Max(1, tex.height);
                thumb.style.backgroundImage = new StyleBackground(tex);
                thumb.style.backgroundSize = new StyleBackgroundSize(new BackgroundSize(tileW, ClipThumbHeight));
                thumb.style.backgroundRepeat = new StyleBackgroundRepeat(new BackgroundRepeat(Repeat.Repeat, Repeat.NoRepeat));
                thumb.style.backgroundPositionX = new BackgroundPosition(BackgroundPositionKeyword.Left);
                block.AddToClassList("has-visual");
            });
        }

        /// <summary>
        /// Press handling shared by media clips and sub-layer items: a quick tap selects / deselects,
        /// only a still HOLD grabs (the drag controller then follows the finger). A touch never grabs
        /// at once, selected or not, so swiping across items always scrolls the timeline and never
        /// selects or moves them (user, device feedback). No "pressed" look on touch-down either: it
        /// lit items up while scrolling. The block never captures the pointer: the controller listens
        /// on the editor root, so it works whoever holds the capture.
        /// </summary>
        private void WirePress(VisualElement block, string id, ClipLane lane, DragKind kind)
        {
            int tapPointer = -1;
            Vector2 tapDown = default;
            float tapTime = 0f;
            block.RegisterCallback<PointerDownEvent>(e =>
            {
                if (e.button != 0 || _dragKind != DragKind.None || _pinching) return;
                if (IsInsideTrimGrip(e.target as VisualElement, block)) return; // the grip owns this touch
                float scrollAtDown = _laneScroll.scrollOffset.x;
                tapPointer = e.pointerId;
                tapDown = e.position;
                tapTime = Time.unscaledTime;
                int pointer = e.pointerId;
                Vector2 downPos = e.position;
                _rootPointerPositions[pointer] = downPos;
                block.schedule.Execute(() =>
                {
                    if (tapPointer != pointer || _pinching) return;
                    // Still a hold = the finger has not travelled. A real touch always jitters a few
                    // pixels (and nudges the timeline a little), so only a deliberate swipe cancels.
                    if (_axisLock == ScrollAxisLock.Vertical) return;
                    if (_rootPointerPositions.TryGetValue(pointer, out var now) &&
                        (now - downPos).magnitude > HoldTravelPixels) return;
                    if (Mathf.Abs(_laneScroll.scrollOffset.x - scrollAtDown) > HoldTravelPixels) return;
                    tapPointer = -1;
                    BeginDrag(kind, block, id, lane, pointer, downPos, true, scrollAtDown);
                }).StartingIn(LongPressMs);
            });
            block.RegisterCallback<PointerUpEvent>(e =>
            {
                if (e.pointerId != tapPointer) return;
                tapPointer = -1;
                if (((Vector2)e.position - tapDown).magnitude > TapSlopPixels || Time.unscaledTime - tapTime > 0.6f) return;
                SelectClip(id, lane);
            });
        }

        private static bool IsInsideTrimGrip(VisualElement target, VisualElement block)
        {
            for (var e = target; e != null && e != block; e = e.parent)
                if (e.ClassListContains("trim-grip")) return true;
            return false;
        }

        private VisualElement _pressedBlock;

        private void SetPressed(VisualElement block)
        {
            ClearPressed();
            _pressedBlock = block;
            block?.AddToClassList("pressed");
        }

        private void ClearPressed()
        {
            _pressedBlock?.RemoveFromClassList("pressed");
            _pressedBlock = null;
        }

        /// <summary>Width of the compact tile a media clip shrinks to while it is being dragged.</summary>
        private const float CompactDragWidth = 56f;

        /// <summary>The timeline moment under a pointer (lane space, half-viewport padding removed).</summary>
        private double TimeAtPointer(Vector2 worldPosition)
        {
            float x = _videoLane.WorldToLocal(worldPosition).x - TimelineViewport.PaddingFor(ViewportWidth);
            return PixelsPerSecond > 0f ? Math.Max(0.0, x / PixelsPerSecond) : 0.0;
        }

        /// <summary>
        /// Live media drag: the compact tile is centred under the finger and the OTHER clips slide to
        /// where they will sit after the drop (a gap the clip's real length opens at the drop index).
        /// Only the DOM moves; the document is untouched until the drop.
        /// </summary>
        private void PreviewClipDrag(VisualElement block, TimelineClip clip, Vector2 fingerWorld)
        {
            float fingerX = _videoLane.WorldToLocal(fingerWorld).x;
            block.style.left = fingerX - CompactDragWidth * 0.5f;
            block.style.width = CompactDragWidth;
            ApplyChrome(block, CompactDragWidth, string.Empty);

            int drop = ClipEditing.VideoDropIndex(_document, clip, TimeAtPointer(fingerWorld));
            double cursor = 0.0;
            int index = 0;
            foreach (var other in _document.videoClips)
            {
                if (other == null || other == clip) continue;
                if (index == drop) cursor += clip.Duration;
                if (_staticClipBlocks.TryGetValue(other, out var otherBlock))
                    otherBlock.style.left = ClipX(cursor);
                cursor += other.Duration;
                index++;
            }
        }

        // ---- Sub-layer items (audio, captions, later text / overlays / effects) -----------------

        private VisualElement SubItemBlock(SubItem item)
        {
            Button block;
            bool missing = item.Kind == SubItemKind.Audio && _missingClipIds.Contains(item.Id);
            if (item.Kind == SubItemKind.Audio)
            {
                block = UIKit.Button(string.Empty, null,
                    "clip-timed sub-item sub-item--audio" + (missing ? " missing" : ""), missing ? "warning" : "audio");
                block.name = "Clip_" + item.Id;
            }
            else
            {
                block = UIKit.Button(string.Empty, null, "caption-chip sub-item sub-item--caption", "captions");
                block.name = "Caption_" + item.Id;
            }
            ApplySubItemGeometry(block, item);
            block.EnableInClassList("selected", item.Id == _state.selectedClipId);
            var id = item.Id;
            var lane = item.Lane;
            block.clicked += () => SelectClip(id, lane);   // keyboard / navigation submit
            block.clickable.activators.Clear();            // pointer taps are detected in WirePress
            // Hold to grab (free in time, across layers); a swipe across the item scrolls the timeline.
            WirePress(block, id, lane, DragKind.Sub);
            EnablePinchFloor(block);
            if (item.Kind == SubItemKind.Audio && !missing)
            {
                var audioClip = ClipEditing.Find(_document, item.Id, out _);
                if (audioClip != null) AttachClipVisual(block, audioClip);
            }
            if (!missing) AddTrimGrips(block, id, lane);
            return block;
        }

        // ---- Drag controller ----------------------------------------------------------------------
        // ONE controller for media reorder and sub-item moves. It is fed by pointer events at the
        // editor ROOT (trickle phase). Touch pointers are implicitly captured by whatever the finger
        // first hit, and ScrollView grabs them again when it pans, so handlers on the dragged element
        // (and CapturePointer) never received the moves on a device. A root handler sees every event
        // of the pointer whoever holds the capture, and StopPropagation there keeps the ScrollView
        // from panning under the drag.

        private enum DragKind { None, Media, Sub, Trim }

        /// <summary>The live trim (DragKind.Trim). The document is edited live; its undo snapshot was taken at grab.</summary>
        private TrimSession _trim;

        private void BeginTrim(VisualElement block, string id, ClipLane lane, TrimEdge edge, int pointerId, Vector2 downWorld)
        {
            var session = ClipTrimming.Begin(_document, id, edge, MediaAvailable, out var refusal);
            if (session == null) { UIKit.Notice(Root, "Can't trim", refusal); return; }
            PausePlayback();
            RecordUndo(); // dropped again if the trim ends where it started
            _trim = session;
            _dragKind = DragKind.Trim;
            _dragPointer = pointerId;
            _dragDown = downWorld;
            _dragLastFinger = downWorld;
            _dragMoved = false;
            _dragFromLongPress = false;
            _dragPreSelected = true;
            _dragItemId = id;
            _dragLane = lane;
            _dragClip = null;
            _dragBlock = block;
            float scroll = _laneScroll.scrollOffset.x;
            _axisHoldX = scroll;
            _dragScrollX0 = scroll;
            ClearPressed();
            block.AddToClassList("trimming");
            Debug.Log($"[AyahDbg] trim begin id={id} edge={edge} range={session.MinDelta:0.00}..{session.MaxDelta:0.00}");
        }

        /// <summary>
        /// Live trim. The document is trimmed from the grab-time values each move. MAIN track: an end trim
        /// ripples live (later clips follow the edge); a start trim shows the gap it opens and the track
        /// closes up (snaps) on release. Sub-layer items never ripple: they stop at their neighbour.
        /// </summary>
        private void PreviewTrim(Vector2 fingerWorld)
        {
            if (_trim == null) return;
            double applied = ClipTrimming.Apply(_document, _trim, DragTimeDelta(fingerWorld));
            double duration = TimelineLayout.ProjectDuration(_document);
            if (duration > Playback.Duration)
            {
                // Grow only: shrinking mid-drag would clamp the scroll the finger is measured against.
                Playback.SetDuration(duration);
                float needed = TimelineViewport.ContentWidth(duration, PixelsPerSecond, ViewportWidth);
                if (float.IsNaN(_laneContent.resolvedStyle.width) || needed > _laneContent.resolvedStyle.width)
                    _laneContent.style.width = needed;
            }
            ApplyTimelineLayout();
            if (_trim.IsVideoLane && _trim.Edge == TrimEdge.Start)
            {
                // Hold the trimmed clip's left edge under the finger and the clips after it in place.
                bool after = false;
                foreach (var clip in _document.videoClips)
                {
                    if (clip == null) continue;
                    if (clip.id == _trim.Id) after = true;
                    if (after && _staticClipBlocks.TryGetValue(clip, out var b))
                        b.style.left = ClipX(clip.timelineStart + applied);
                }
            }
            var trimmed = ClipEditing.Find(_document, _trim.Id, out _);
            if (trimmed != null) _dragBlock?.Q<WaveformElement>()?.SetWindow(trimmed.sourceIn, trimmed.Duration);
        }

        private void FinishTrim(Vector2 fingerWorld)
        {
            var session = _trim;
            bool moved = _dragMoved;
            double delta = DragTimeDelta(fingerWorld);
            _trim = null; // committed or reverted below, not by EndDrag
            EndDrag();
            var result = moved ? ClipTrimming.Commit(_document, session, delta) : EditResult.Refused(null);
            Debug.Log($"[AyahDbg] trim end id={session?.Id} ok={result.Ok} applied={session?.Applied:0.00}");
            if (!result.Ok)
            {
                ClipTrimming.Apply(_document, session, 0.0);
                _history.DiscardLast();
                UpdateUndoRedo();
                RefreshTimeline();
                return;
            }
            ClipEditing.Find(_document, session.Id, out var lane);
            _state.Select(session.Id, session.IsCaption ? ClipLane.Caption : lane);
            double end = TimelineLayout.ProjectDuration(_document);
            if (Playback.CurrentTime > end) Playback.Seek(end);
            RefreshAfterEdit();
        }

        /// <summary>A trim that ends any other way (cancel, rebuild, pinch) puts the item back and drops its undo entry.</summary>
        private void AbortTrim()
        {
            if (_trim == null) return;
            ClipTrimming.Apply(_document, _trim, 0.0);
            _trim = null;
            _history.DiscardLast();
            UpdateUndoRedo();
            TimelineLayout.LayoutVideo(_document.videoClips);
        }

        private DragKind _dragKind;
        private int _dragPointer = -1;
        private Vector2 _dragDown;
        private Vector2 _dragLastFinger;
        private bool _dragMoved;
        private bool _dragFromLongPress;
        private string _dragItemId;
        private ClipLane _dragLane;
        private TimelineClip _dragClip;          // media drags
        private VisualElement _dragBlock;
        private VisualElement _dragGhost;        // sub-item drags: where the item will land
        private VisualElement _dragInsertMarker; // sub-item drags: "a new layer opens here"
        private double _dragStart;
        private int _dragLayer;

        private void BeginDrag(DragKind kind, VisualElement block, string id, ClipLane lane, int pointerId,
            Vector2 downWorld, bool fromLongPress, float scrollAtDown)
        {
            if (_dragKind != DragKind.None || block == null) return;
            TimelineClip mediaClip = null;
            double start = 0.0;
            int layer = 0;
            if (kind == DragKind.Sub)
            {
                if (!SubLayers.TryGet(_document, id, out var item)) return;
                start = item.Start;
                layer = item.Layer;
            }
            else
            {
                mediaClip = ClipEditing.Find(_document, id, out _);
                if (mediaClip == null) return;
            }
            _dragKind = kind;
            _dragPointer = pointerId;
            _dragDown = downWorld;
            _dragLastFinger = downWorld;
            _dragMoved = false;
            _dragFromLongPress = fromLongPress;
            _dragItemId = id;
            _dragLane = lane;
            _dragClip = mediaClip;
            _dragBlock = block;
            _dragStart = start;
            _dragLayer = layer;
            // The timeline must not drift under the drag: go back to where the touch began (a hold
            // lets a jittering finger nudge it a few pixels) and put the clock back with it.
            _axisHoldX = scrollAtDown;
            _dragScrollX0 = scrollAtDown;
            HoldScrollX();
            if (_scrollScrubbing && !_pinching) ApplyScrollTime(scrollAtDown);
            // Grabbing an item selects it, so the NEXT touch on it drags at once. No rebuild here: that
            // would destroy the block under the finger. The timeline is rebuilt when the drag ends.
            _dragPreSelected = _state.selectedClipId == id;
            if (!_dragPreSelected)
            {
                _state.Select(id, lane);
                RefreshSelectionClasses(); // exactly ONE item looks selected: the previous one is un-highlighted
                RefreshToolbar();
            }
            ClearPressed();
            block.AddToClassList("grabbed");
            // A hold-grab collapses the media track at once, so the grab is visibly registered.
            if (kind == DragKind.Media && fromLongPress) EnterMediaReorder();
            Debug.Log($"[AyahDbg] drag begin kind={kind} id={id} pointer={pointerId} long={fromLongPress}");
        }

        private bool _dragPreSelected;

        /// <summary>Sets the "selected" look on exactly the selected block (media or sub-item), no rebuild.</summary>
        private void RefreshSelectionClasses()
        {
            string selected = _state.selectedClipId;
            foreach (var pair in _staticClipBlocks)
            {
                bool on = pair.Key != null && pair.Key.id == selected;
                pair.Value?.EnableInClassList("selected", on);
                // Trim grips sit OUTSIDE the clip, over its neighbours: the selected block paints (and
                // hit-tests) last so its grips are on top. USS has no z-index; child order is the order.
                if (on && _dragKind != DragKind.Media) pair.Value?.BringToFront();
            }
            foreach (var pair in _subItemBlocks)
            {
                bool on = pair.Key == selected;
                pair.Value?.EnableInClassList("selected", on);
                if (on) pair.Value?.BringToFront();
            }
        }

        // ---- Compact media-reorder strip (CapCut style) ----------------------------------------------
        // While a media clip is dragged, EVERY media clip shrinks to a small equal tile and the tiles sit
        // together in the middle of the screen, so a clip can be dropped anywhere in the order with one
        // short move. Transient view only: the document is untouched until the drop.

        private bool _stripActive;
        private bool _stripOverflow;      // more tiles than fit the screen: the strip scrolls sideways
        private float _stripTile, _stripPitch, _stripLeft, _stripNeededWidth;
        private const float StripMargin = 16f;
        private const float StripGap = 2f;
        private const float StripMinTile = 28f;
        private const float StripMaxTile = 60f; // below 64 so the duration label stays hidden

        private void EnterMediaReorder()
        {
            int n = _document.videoClips.Count;
            float viewport = ViewportWidth;
            if (_stripActive || n < 2 || float.IsNaN(viewport) || viewport <= 0f) return;
            float usable = viewport - 2f * StripMargin;
            _stripTile = Mathf.Clamp(usable / n - StripGap, StripMinTile, StripMaxTile);
            _stripPitch = _stripTile + StripGap;
            float stripWidth = n * _stripPitch;
            _stripOverflow = stripWidth > usable;
            float offset = _laneScroll.scrollOffset.x;
            _stripLeft = _stripOverflow ? offset + StripMargin : offset + (viewport - stripWidth) * 0.5f;
            _stripNeededWidth = _stripLeft + stripWidth + StripMargin;
            _stripActive = true;
            _timeline.AddToClassList("media-reordering");
            float contentWidth = _laneContent.resolvedStyle.width;
            if (float.IsNaN(contentWidth) || contentWidth < _stripNeededWidth) _laneContent.style.width = _stripNeededWidth;
            PreviewMediaStrip(_dragLastFinger);
        }

        private void ExitMediaReorder()
        {
            if (!_stripActive) return;
            _stripActive = false;
            _timeline.RemoveFromClassList("media-reordering");
        }

        /// <summary>Slot the dragged tile would take: the strip slot under the finger.</summary>
        private int StripDropIndex(Vector2 fingerWorld)
        {
            int n = _document.videoClips.Count;
            float fingerX = _videoLane.WorldToLocal(fingerWorld).x;
            return Mathf.Clamp(Mathf.FloorToInt((fingerX - _stripLeft) / _stripPitch), 0, Mathf.Max(0, n - 1));
        }

        /// <summary>The dragged tile follows the finger; the others slide to leave a gap at the drop slot.</summary>
        private void PreviewMediaStrip(Vector2 fingerWorld)
        {
            float fingerX = _videoLane.WorldToLocal(fingerWorld).x;
            int drop = StripDropIndex(fingerWorld);
            int slot = 0;
            foreach (var clip in _document.videoClips)
            {
                if (clip == null || !_staticClipBlocks.TryGetValue(clip, out var block)) continue;
                ApplyChrome(block, _stripTile, string.Empty); // tiles show only the kind icon
                block.style.width = _stripTile;
                if (clip == _dragClip) { block.style.left = fingerX - _stripTile * 0.5f; continue; }
                if (slot == drop) slot++;
                block.style.left = _stripLeft + slot * _stripPitch;
                slot++;
            }
        }

        private float _dragScrollX0;

        /// <summary>Time the finger has dragged the item by: finger travel PLUS any edge auto-scroll.</summary>
        private double DragTimeDelta(Vector2 fingerWorld)
        {
            if (PixelsPerSecond <= 0f) return 0.0;
            float pixels = fingerWorld.x - _dragDown.x + (_laneScroll.scrollOffset.x - _dragScrollX0);
            return pixels / PixelsPerSecond;
        }

        /// <summary>Root, trickle phase: the dragged pointer moved.</summary>
        private void OnRootPointerMove(PointerMoveEvent evt)
        {
            _rootPointerPositions[evt.pointerId] = evt.position;
            if (_dragKind != DragKind.None)
            {
                if (evt.pointerId != _dragPointer) return;
                evt.StopPropagation(); // nothing below may pan the timeline during a drag
                UpdateDrag(evt.position);
                return;
            }
            if (_pinching || evt.pointerId != _axisPointer) return;

            if (_axisLock == ScrollAxisLock.None)
            {
                Vector2 delta = (Vector2)evt.position - _axisDown;
                if (delta.magnitude < AxisDecidePixels) return;
                if (Mathf.Abs(delta.x) >= Mathf.Abs(delta.y)) { _axisLock = ScrollAxisLock.Horizontal; return; }
                // Vertical: the early sideways pixels are undone (offset IS time), and from now on the
                // swipe scrolls the sub-layers only.
                _axisLock = ScrollAxisLock.Vertical;
                HoldScrollX();
                if (_scrollScrubbing) ApplyScrollTime(_axisHoldX);
                _axisLastY = _axisDown.y;
                _layerVelocity = 0f;
            }
            if (_axisLock != ScrollAxisLock.Vertical) return;
            evt.StopPropagation(); // the ScrollView never sees a vertical swipe
            float dy = evt.position.y - _axisLastY;
            _axisLastY = evt.position.y;
            ScrollLayersBy(-dy);
            float dt = Mathf.Max(0.001f, Time.unscaledDeltaTime);
            _layerVelocity = Mathf.Lerp(_layerVelocity, -dy / dt, 0.5f);
        }

        // ---- Finger bookkeeping: ONE place, the root --------------------------------------------
        // Element-level Up handlers were skipped whenever a drop rebuilt the timeline mid-dispatch or the
        // finger lifted outside the lane, which left stale pointer ids behind. Android hands every touch a
        // different pointer id, so the NEXT touch then looked like a second finger (phantom pinch,
        // blocked drag, stale axis lock). The root sees every Down / Up / Cancel, so it owns the truth.

        private readonly HashSet<int> _fingers = new HashSet<int>();

        /// <summary>Root, trickle phase: a finger touched down anywhere in the editor.</summary>
        private void OnRootPointerDown(PointerDownEvent evt)
        {
            if (evt.button != 0) return;
            if (_fingers.Count == 0 || _fingers.Contains(evt.pointerId))
            {
                // Nothing (or this very id) should be down: whatever is still tracked is stale (a lost Up).
                bool dragIsStale = _dragKind != DragKind.None && (_fingers.Count == 0 || evt.pointerId == _dragPointer);
                _touches.Clear();
                _scrollPointers.Clear();
                _pointerPanelPositions.Clear();
                _axisLock = ScrollAxisLock.None;
                _axisPointer = -1;
                if (_pinching) EndPinch();
                if (dragIsStale) CancelDrag();
                _fingers.Clear();
            }
            _fingers.Add(evt.pointerId);
            Debug.Log($"[AyahDbg] touch down id={evt.pointerId} fingers={_fingers.Count} pinching={_pinching} drag={_dragKind}");
        }

        private void ReleaseFinger(int pointerId)
        {
            _fingers.Remove(pointerId);
            _touches.Remove(pointerId);
            _scrollPointers.Remove(pointerId);
            _pointerPanelPositions.Remove(pointerId);
            _rootPointerPositions.Remove(pointerId);
            ClearPressed();
            if (_pinching && (pointerId == _pinchPointerA || pointerId == _pinchPointerB)) EndPinch();
        }

        /// <summary>Root, trickle phase: the finger lifted (not stopped: the ScrollView closes its own state).</summary>
        private void OnRootPointerUp(PointerUpEvent evt)
        {
            Debug.Log($"[AyahDbg] touch up id={evt.pointerId} fingers={_fingers.Count} drag={_dragKind}");
            ReleaseFinger(evt.pointerId);
            if (_dragKind != DragKind.None && evt.pointerId == _dragPointer) FinishDrag(evt.position);
            else RefreshSelectionClasses(); // safety net: never leave two items looking selected
        }

        private void OnRootPointerCancel(PointerCancelEvent evt)
        {
            Debug.Log($"[AyahDbg] touch cancel id={evt.pointerId} fingers={_fingers.Count} drag={_dragKind}");
            ReleaseFinger(evt.pointerId);
            if (_dragKind != DragKind.None && evt.pointerId == _dragPointer) CancelDrag();
        }

        /// <summary>A drag whose finger is gone (an Up we never saw) must not wedge the controller.</summary>
        private void WatchdogStaleDrag()
        {
            if (_dragKind != DragKind.None && !_fingers.Contains(_dragPointer)) CancelDrag();
        }

        private void UpdateDrag(Vector2 fingerWorld)
        {
            _dragLastFinger = fingerWorld;
            Vector2 delta = fingerWorld - _dragDown;
            if (!_dragMoved && delta.magnitude <= TapSlopPixels) return;
            if (!_dragMoved)
            {
                _dragMoved = true;
                PausePlayback();
                StartDragVisuals();
                Debug.Log($"[AyahDbg] drag moving kind={_dragKind} id={_dragItemId}");
            }
            HoldScrollX();

            if (_dragKind == DragKind.Trim) { PreviewTrim(fingerWorld); return; }
            if (_dragKind == DragKind.Media)
            {
                if (_stripActive) PreviewMediaStrip(fingerWorld);
                else PreviewClipDrag(_dragBlock, _dragClip, fingerWorld);
                return;
            }
            if (!SubLayers.TryGet(_document, _dragItemId, out var item)) return;
            double start = Math.Max(0.0, _dragStart + DragTimeDelta(fingerWorld));
            PlaceDragGhost(item, start, LayerAtPointer(fingerWorld));
        }

        private void StartDragVisuals()
        {
            if (_dragKind == DragKind.Trim) return;
            if (_dragKind == DragKind.Media)
            {
                // Shrink to a compact tile ONLY while actively dragging: easier to aim between
                // neighbours. Normal size comes back on drop / cancel (ApplyClipGeometry).
                _dragBlock.AddToClassList("dragging-compact");
                _dragBlock.BringToFront();
                EnterMediaReorder(); // no-op when the grab already collapsed the track, or < 2 clips
                return;
            }
            _dragBlock.AddToClassList("drag-source");
            _dragGhost = new VisualElement { name = "SubItemDragGhost", pickingMode = PickingMode.Ignore };
            foreach (var cls in _dragBlock.GetClasses()) _dragGhost.AddToClassList(cls);
            _dragGhost.RemoveFromClassList("drag-source");
            _dragGhost.AddToClassList("drag-ghost");
            _dragInsertMarker = UIKit.Element("LayerInsertMarker", "layer-insert-marker", _layerArea);
            _dragInsertMarker.pickingMode = PickingMode.Ignore;
            _layerArea.Add(_dragGhost);
        }

        /// <summary>Row under the finger: -1 above the first row, LayerCount below the last (= new layer).</summary>
        private int LayerAtPointer(Vector2 fingerWorld)
        {
            int count = _layerRows.Count;
            if (count == 0) return 0;
            float y = fingerWorld.y;
            if (y < _layerRows[0].worldBound.yMin - 6f) return -1;
            if (y > _layerRows[count - 1].worldBound.yMax + 6f) return count;
            int best = 0;
            float bestDistance = float.MaxValue;
            for (int i = 0; i < count; i++)
            {
                Rect r = _layerRows[i].worldBound;
                if (y >= r.yMin && y <= r.yMax) return i;
                float d = Mathf.Min(Mathf.Abs(y - r.yMin), Mathf.Abs(y - r.yMax));
                if (d < bestDistance) { bestDistance = d; best = i; }
            }
            return best;
        }

        /// <summary>
        /// Ghost on the target row at the new time. A new layer (above / below / because the drop
        /// would overlap something on that row) shows as an accent insert line.
        /// </summary>
        private void PlaceDragGhost(SubItem item, double start, int target)
        {
            if (_dragGhost == null) return;
            int count = _layerRows.Count;
            double end = start + item.Duration;
            bool newLayer = target < 0 || target >= count ||
                            SubLayers.Overlaps(_document, target, start, end, item.Id);
            float rowTop, rowHeight;
            if (count == 0) { rowTop = 0f; rowHeight = 44f; }
            else
            {
                var reference = _layerRows[Mathf.Clamp(target, 0, count - 1)].layout;
                rowHeight = reference.height;
                rowTop = target < 0 ? reference.yMin - reference.height * 0.5f
                       : target >= count ? reference.yMax + 4f
                       : reference.yMin;
            }
            if (newLayer && target >= 0 && target < count) rowTop -= rowHeight * 0.5f; // between rows
            _dragGhost.style.top = rowTop + 1f;
            _dragGhost.style.bottom = StyleKeyword.Auto;
            _dragGhost.style.height = Mathf.Max(8f, rowHeight - 2f);
            _dragGhost.style.left = ClipX(start);
            _dragGhost.style.width = Math.Max(2f, (float)(item.Duration * PixelsPerSecond));
            _dragGhost.EnableInClassList("drag-ghost--new-layer", newLayer);

            if (_dragInsertMarker != null)
            {
                _dragInsertMarker.style.display = newLayer ? DisplayStyle.Flex : DisplayStyle.None;
                float markerY = target < 0 ? (count > 0 ? _layerRows[0].layout.yMin - 2f : 0f)
                              : target >= count ? (count > 0 ? _layerRows[count - 1].layout.yMax + 1f : 0f)
                              : _layerRows[target].layout.yMin - 2f;
                _dragInsertMarker.style.top = markerY;
            }
        }

        /// <summary>
        /// A dragged item near an edge of the timeline scrolls the view, faster the closer to the edge:
        /// sideways for both kinds (the clock follows, offset IS time), and up / down for sub-layer items.
        /// While one is dragged the layer area gets one extra row of room, so it can scroll far enough
        /// to reach (and show) the empty slot where a NEW layer will open.
        /// </summary>
        private void AutoScrollEdges(Vector2 fingerWorld, float deltaTime)
        {
            Rect view = _laneScroll.worldBound;
            if (view.width <= 0f || view.height <= 0f) return;

            float fromLeft = fingerWorld.x - view.xMin;
            float fromRight = view.xMax - fingerWorld.x;
            float horizontal = 0f;
            if (fromLeft < EdgeScrollZonePixels) horizontal = -EdgeDepth(fromLeft);
            else if (fromRight < EdgeScrollZonePixels) horizontal = EdgeDepth(fromRight);
            // A media strip that fits the screen stays put: scrolling would slide it away from the finger.
            if (_stripActive && !_stripOverflow) horizontal = 0f;
            if (horizontal != 0f)
            {
                float speed = Mathf.Lerp(EdgeScrollMinSpeed, EdgeScrollMaxSpeed, Mathf.Abs(horizontal));
                DriveScroll(_laneScroll.scrollOffset.x + Mathf.Sign(horizontal) * speed * deltaTime);
                _axisHoldX = _laneScroll.scrollOffset.x;
                if (_scrollScrubbing && !_pinching) ApplyScrollTime(_axisHoldX);
            }

            if (_dragKind != DragKind.Sub) return;
            float headerBottom = _stickyHeader != null ? _stickyHeader.worldBound.yMax : view.yMin;
            float fromTop = fingerWorld.y - headerBottom;
            float fromBottom = view.yMax - fingerWorld.y;
            float vertical = 0f;
            if (fromTop < EdgeScrollZonePixels) vertical = -EdgeDepth(fromTop);
            else if (fromBottom < EdgeScrollZonePixels) vertical = EdgeDepth(fromBottom);
            if (vertical != 0f)
                ScrollLayersBy(Mathf.Sign(vertical) * Mathf.Lerp(EdgeScrollMinSpeed * 0.5f, EdgeScrollMaxSpeed * 0.5f,
                    Mathf.Abs(vertical)) * deltaTime);
        }

        private const float EdgeScrollZonePixels = 56f;
        private const float EdgeScrollMinSpeed = 140f;   // px/s at the zone's inner edge
        private const float EdgeScrollMaxSpeed = 900f;   // px/s at the screen edge

        /// <summary>0 at the inner edge of the zone, 1 at (or past) the screen edge.</summary>
        private static float EdgeDepth(float distanceToEdge) =>
            1f - Mathf.Clamp01(distanceToEdge / EdgeScrollZonePixels);

        /// <summary>Per frame while a drag is live: edge auto-scroll continues while the finger rests.</summary>
        private void UpdateDragFrame(float deltaTime)
        {
            if (_dragKind == DragKind.None || !_dragMoved) return;
            // Media drags need a frame step only when the strip scrolls; sub-item drags always (vertical too).
            if (_dragKind == DragKind.Media && !(_stripActive && _stripOverflow)) return;
            AutoScrollEdges(_dragLastFinger, deltaTime);
            UpdateDrag(_dragLastFinger);
        }

        private void FinishDrag(Vector2 fingerWorld)
        {
            if (_dragKind == DragKind.Trim) { FinishTrim(fingerWorld); return; }
            var kind = _dragKind;
            string id = _dragItemId;
            var lane = _dragLane;
            var clip = _dragClip;
            bool moved = _dragMoved;
            bool fromLongPress = _dragFromLongPress;
            bool preSelected = _dragPreSelected;
            Vector2 down = _dragDown;
            double originalStart = _dragStart;
            int startLayer = _dragLayer;
            double start = Math.Max(0.0, _dragStart + DragTimeDelta(fingerWorld));
            int target = moved && kind == DragKind.Sub ? LayerAtPointer(fingerWorld) : _dragLayer;
            // The media drop slot must be read while the strip (if any) is still laid out.
            int mediaIndex = -1;
            if (kind == DragKind.Media && moved && clip != null)
                mediaIndex = _stripActive ? StripDropIndex(fingerWorld)
                    : ClipEditing.VideoDropIndex(_document, clip, TimeAtPointer(fingerWorld));
            EndDrag();
            Debug.Log($"[AyahDbg] drag end kind={kind} id={id} moved={moved} start={start:0.00} layer={target}");

            if (!moved)
            {
                // Held without moving = the clip menu; a plain tap on the selected item deselects it.
                if (fromLongPress) { RefreshTimeline(); ShowClipPopover(id, lane, down); }
                else if (preSelected) SelectClip(id, lane);   // tapping the selected item deselects it
                else RefreshTimeline();                       // the touch itself selected it: just redraw
                return;
            }
            if (kind == DragKind.Media)
            {
                if (mediaIndex == _document.videoClips.IndexOf(clip)) { RefreshTimeline(); return; }
                // One undoable reorder; the lane re-packs with zero gaps.
                RunClipEdit("Can't reorder", () => ClipEditing.ReorderVideo(_document, id, mediaIndex));
                return;
            }
            if (Math.Abs(start - originalStart) < 0.001 && target == startLayer) { RefreshTimeline(); return; }

            // One undoable move. A no-op (e.g. a lone item onto a new row beside its own) is dropped
            // silently: no undo entry, no dirty project, no notice.
            PausePlayback();
            RecordUndo();
            var result = SubLayers.Move(_document, id, start, target);
            if (!result.Ok)
            {
                _history.DiscardLast();
                UpdateUndoRedo();
                RefreshTimeline();
                return;
            }
            _state.Select(id, lane);
            RefreshAfterEdit();
        }

        private void CancelDrag()
        {
            if (_dragKind == DragKind.None) return;
            EndDrag();
            RefreshTimeline();
        }

        /// <summary>Clears drag state, the ghost and the drag classes; blocks keep their document place.</summary>
        private void EndDrag()
        {
            AbortTrim();
            var block = _dragBlock;
            _dragGhost?.RemoveFromHierarchy();
            _dragInsertMarker?.RemoveFromHierarchy();
            _dragGhost = null;
            _dragInsertMarker = null;
            _dragBlock = null;
            _dragClip = null;
            _dragItemId = null;
            _dragPointer = -1;
            _dragMoved = false;
            _dragKind = DragKind.None;
            ExitMediaReorder();
            ClearPressed();
            if (block == null) return;
            block.RemoveFromClassList("grabbed");
            block.RemoveFromClassList("drag-source");
            block.RemoveFromClassList("dragging-compact");
            block.RemoveFromClassList("trimming");
        }

        private readonly List<Button> _clipTools = new List<Button>();

        private void AddClipTool(VisualElement toolbar, string label, string icon, Action action)
        {
            var button = UIKit.Button(label, action, "tool-button", icon);
            button.name = "ClipTool_" + label;
            toolbar.Add(button);
            _clipTools.Add(button);
        }

        private void DeselectClip()
        {
            if (_state.HasMediaSelected) SelectClip(_state.selectedClipId, _state.selectedLane);
        }

        // Short enough to feel instant, long enough that a normal tap (well under 250 ms) still selects.
        private const long LongPressMs = 300;
        private const float HoldTravelPixels = 10f; // a slow scroll must not turn into a grab
        private readonly Dictionary<int, Vector2> _rootPointerPositions = new Dictionary<int, Vector2>();
        private VisualElement _popover;

        private Button ClipActionButton(string label, string icon, Action action)
        {
            var button = UIKit.Button(label, action, "clip-action", icon);
            button.name = "ClipAction_" + label;
            return button;
        }

        private void CloseClipPopover()
        {
            _popover?.parent?.Remove(_popover);
            _popover = null;
        }

        /// <summary>Long-press menu: selects the clip, then offers split / duplicate / delete.</summary>
        private void ShowClipPopover(string clipId, ClipLane lane, Vector2 worldPosition)
        {
            CloseClipPopover();
            if (_state.selectedClipId != clipId) SelectClip(clipId, lane);

            var layer = UIKit.Element("ClipPopoverLayer", "clip-popover-backdrop", Root);
            layer.RegisterCallback<PointerDownEvent>(_ => { CloseClipPopover(); });
            var popover = UIKit.Element("ClipPopover", "clip-popover", layer);
            popover.RegisterCallback<PointerDownEvent>(e => e.StopPropagation());
            popover.Add(ClipActionButton("Split", "split", () => { CloseClipPopover(); DoSplit(); }));
            popover.Add(ClipActionButton("Duplicate", "duplicate", () => { CloseClipPopover(); DoDuplicate(); }));
            popover.Add(ClipActionButton("Delete", "trash", () => { CloseClipPopover(); DoDelete(); }));

            Vector2 local = Root.WorldToLocal(worldPosition);
            popover.style.left = Mathf.Clamp(local.x - 110f, 8f, Mathf.Max(8f, Root.resolvedStyle.width - 280f));
            popover.style.top = Mathf.Max(8f, local.y - 56f);
            _popover = layer;
        }

        private bool MediaAvailable(string mediaAssetId)
        {
            var asset = _document.FindMedia(mediaAssetId);
            return asset != null && _app.Repository.MediaExists(_document.metadata.id, asset);
        }

        private void DoSplit() => RunClipEdit("Can't split",
            () => ClipEditing.Split(_document, _state.selectedClipId, Playback.CurrentTime, MediaAvailable));

        private void DoDuplicate() => RunClipEdit("Can't duplicate",
            () => ClipEditing.Duplicate(_document, _state.selectedClipId, MediaAvailable));

        private void DoDelete() => RunClipEdit("Can't delete",
            () => ClipEditing.Delete(_document, _state.selectedClipId));

        /// <summary>
        /// One undoable edit. The snapshot is taken first and dropped again when the edit refuses, so
        /// a refusal never creates an undo entry or dirties the project.
        /// </summary>
        private void RunClipEdit(string refusalTitle, Func<EditResult> edit)
        {
            PausePlayback();
            RecordUndo();
            var result = edit();
            if (!result.Ok)
            {
                _history.DiscardLast();
                UpdateUndoRedo();
                UIKit.Notice(Root, refusalTitle, result.Reason);
                return;
            }

            if (result.SelectClipId == null) _state.ClearSelection();
            else
            {
                ClipEditing.Find(_document, result.SelectClipId, out var lane);
                _state.Select(result.SelectClipId, lane);
            }
            // A time past the new end (after a delete) is pulled back inside the project.
            double end = TimelineLayout.ProjectDuration(_document);
            if (Playback.CurrentTime > end) Playback.Seek(end);
            RefreshAfterEdit();
        }

        private void ToggleTool(ToolType tool)
        {
            // Gating is enforced here as well as visually, so a disabled-but-somehow-clicked
            // button still cannot open a locked section.
            var block = SectionGate.BlockReason(tool, _state, _document);
            if (block != SectionBlock.None)
            {
                UIKit.Notice(Root, ToolPanelView.Title(tool) + " is locked", SectionGate.Explain(block));
                return;
            }

            CancelResize();
            _state.TogglePanel(tool);
            RebuildSection();
        }

        /// <summary>Refreshes locked/unlocked appearance from the current gate inputs.</summary>
        private void RefreshToolbar()
        {
            // A selected clip owns the toolbar: only its own tools show, the sections come back on deselect.
            // A clip with a missing source keeps its tools tappable (the refusal explains why), but
            // the ones that need the file look unavailable. Delete always works.
            bool selectedMissing = _state.HasMediaSelected && _missingClipIds.Contains(_state.selectedClipId);
            foreach (var tool in _clipTools)
            {
                tool.style.display = _state.HasMediaSelected ? DisplayStyle.Flex : DisplayStyle.None;
                tool.EnableInClassList("unavailable", selectedMissing &&
                    (tool.name == "ClipTool_Split" || tool.name == "ClipTool_Duplicate"));
            }

            bool hasCaptions = _document.captions != null && _document.captions.Count > 0;
            foreach (var pair in _tools)
            {
                var block = SectionGate.BlockReason(pair.Key, _state.HasMediaSelected, hasCaptions);
                bool locked = block != SectionBlock.None;
                pair.Value.style.display = _state.HasMediaSelected ? DisplayStyle.None : DisplayStyle.Flex;
                pair.Value.SetEnabled(!locked);
                pair.Value.EnableInClassList("locked", locked);
                pair.Value.tooltip = locked
                    ? SectionGate.Explain(block)
                    : "Open " + ToolPanelView.Title(pair.Key);
            }

            if (_addCaption != null)
            {
                bool hasTarget = FindClip(_captionTargetId, out _) != null;
                _addCaption.SetEnabled(hasTarget);
                _addCaption.tooltip = hasTarget
                    ? "Adds one sample caption to the chosen clip."
                    : "Tap a clip above first.";
            }
        }

        /// <summary>
        /// Toggle selection for a clip. Selecting unlocks the Captions section; tapping the
        /// same clip again clears the selection and closes any open section.
        /// </summary>
        private void SelectClip(string clipId, ClipLane lane)
        {
            if (HandlePickTap(clipId, lane)) return;
            if (_state.selectedClipId == clipId)
                _state.ClearSelection();
            else
                _state.Select(clipId, lane);

            // A section that is no longer permitted must close rather than linger.
            if (_state.openPanel != ToolType.None &&
                !SectionGate.CanOpen(_state.openPanel, _state, _document))
            {
                CancelResize();
                _state.ClosePanel();
                RebuildSection();
            }

            RefreshTimeline();
            RefreshToolbar();
        }

        /// <summary>Rebuilds both lanes, the caption row and the ruler; the playhead is untouched.</summary>
        private void RefreshTimeline() => RebuildTimelineContent();

        // (The 20 000 px virtual canvas, the content->time conversions and the old shims lived here.
        //  OffsetForTime/TimeForOffset (offset = time x pps) is the only mapping now.)
        private void OnLaneGeometryChanged(GeometryChangedEvent evt)
        {
            // The scroller also raises this for transitional rects (NaN/0 before a layout pass that
            // follows a content rebuild). Writing those over the measured width made the whole
            // offset/clamp chain behave as if the viewport were empty, which is how the head ended
            // up parked a margin to the right of the clip it should be standing on.
            float width = evt.newRect.width;
            if (width > 0f && !float.IsNaN(width)) _laneViewportWidth = width;
            if (!float.IsNaN(evt.newRect.x)) _laneViewportLeft = Mathf.Max(0f, evt.newRect.x - _timeline.contentRect.x);
            // A resize changes the half-viewport padding and where the centre is: re-centre the
            // playhead, re-pad the lanes, re-place the ruler window. The scroll offset IS the time,
            // so the time under the playhead does not move.
            PlacePlayhead(evt.newRect);
            UpdateContentWidth();
            UpdateRulerLabels();
        }

        // Replaced by StaticClipBlock (all clips are placed with ClipX).

        private void ClearRulerLabels()
        {
            for (int i = 0; i < _rulerLabels.Count; i++)
            {
                _rulerLabels[i].RemoveFromHierarchy();
            }
            _rulerLabels.Clear();
        }

        /// <summary>Sets the play badge's visibility from the transport, without touching the text.</summary>
        private void SyncTimeBadgeVisibility()
        {
            if (_timeBadge == null || _player == null) return;
            _timeBadge.style.display = _player.State == TransportState.Stopped &&
                !Playback.IsPlaying && Playback.CurrentTime <= 0
                ? DisplayStyle.None : DisplayStyle.Flex;
            UpdateTimeBadge();
        }

        /// <summary>The transport echoes its state; the master clock keeps the real position.</summary>
        private void OnTransportChanged()
        {
            if (_player == null) return;
            if (!_player.Playing && Playback.IsPlaying)
            {
                // The transport stopped on its own (end of the project, blocked media): the master
                // clock follows it, it is never allowed to run on ahead of a stopped transport.
                Playback.SetPlaying(false);
            }
            SyncTimeBadgeVisibility();
            RefreshPlayToggle();
            _previewCanvas.MarkDirtyRepaint();
        }

        private void OnScrubbingChanged()
        {
            SyncTimeBadgeVisibility();
        }

        /// <summary>
        /// The video frame with the project's video effects drawn on it (the raw frame when none is on, while a backdrop
        /// covers it, or while the export needs the GPU).
        /// </summary>
        private Texture PreviewTexture() => _player?.Output == null ? null
            : _backdropShown || _exporting || !_overlayGpu.Active(_document) ? _player.Output : VideoWithEffects();

        // Effects cost most of a phone's GPU: worked out again only when the picture, the time (for those that move), the
        // project or the working size changed. Paused, the whole app has the GPU to itself.
        private RenderTexture VideoWithEffects()
        {
            var key = (_player.PictureSerial, _overlayGpu.Moves(_document) ? Playback.CurrentTime : 0.0, OverlayRules.Version, _edits, _effectScale);
            if (_videoDrawn != null && _videoDrawn.IsCreated() && key.Equals(_videoDrawnAt) && ReferenceEquals(_document, _videoDrawnOf)) return _videoDrawn;
            _videoDrawnAt = key;
            _videoDrawnOf = _document;
            _pictureSerial++;
            return _videoDrawn = _overlayGpu.Process(_player.Output, _document, Playback.CurrentTime, _effectScale);
        }

        private readonly PreviewQuality _quality = new PreviewQuality();
        private float _effectScale = 1f;
        private int _edits; // counts every change of the project
        private (int picture, double time, int version, int edits) _seen;
        private (int picture, double time, int version, int edits, float scale) _videoDrawnAt;
        private ProjectDocument _videoDrawnOf;
        private RenderTexture _videoDrawn;
        private int _pictureSerial; // changes with the picture under the captions

        /// <summary>Once per frame, before anything is drawn: how large the effects are worked out now.</summary>
        private void TickQuality()
        {
            if (_exporting) return;
            var now = (_player != null ? _player.PictureSerial : 0, Playback.CurrentTime, OverlayRules.Version, _edits);
            bool changed = !now.Equals(_seen);
            _seen = now;
            if (!_overlayGpu.Active(_document) && !TextLook.OnAnywhere(_document)) { _effectScale = 1f; if (_player != null) _player.PlayNote = null; return; }
            _effectScale = _quality.Frame(Time.unscaledDeltaTime, Time.realtimeSinceStartupAsDouble, changed, OverlayRules.Version);
            if (_player != null) _player.PlayNote = $", effects at {_quality.MovingScale * 100f:0}%";
        }

        private void RefreshPreviewPlaceholder()
        {
            bool hasVisual = _document.videoClips.Count > 0;
            _previewPlaceholder.style.display = hasVisual ? DisplayStyle.None : DisplayStyle.Flex;
            RefreshBackdrop();
            _previewFrame.image = PreviewTexture();
            _previewFrame.style.display = hasVisual && _player?.Output != null
                ? DisplayStyle.Flex : DisplayStyle.None;
            _previewCanvas.MarkDirtyRepaint();
        }

        private static string ClipLabel(TimelineClip clip) =>
            $"{clip.Duration:0.0}s";

        /// <summary>
        /// The external seek contract (main) and every hook the scrub/seek pipeline needs, kept in
        /// ONE place: later steps are pure additions to this block, never edits scattered through
        /// the old path.
        /// </summary>
        /// <summary>When this editor was built (the tap that opened the project is still landing then).</summary>
        private float _openedAt;
        private const float OpenTapGuardSeconds = 0.5f;

        private void OnPreviewTapped(PointerDownEvent evt)
        {
            // The preview is a play/pause surface (never a seek): tapping it must not move the
            // playhead. It also swallows the event so it can never reach a scrub surface.
            evt.StopPropagation();
            // The tap that OPENED the project (its emulated mouse twin on Android, a double tap) can
            // land on the fresh preview and started playback on open. Taps that early are not meant for it.
            if (Time.realtimeSinceStartup - _openedAt < OpenTapGuardSeconds) return;
            _captionOverlay?.Deselect(); // a tap outside the caption frame drops its handles
            // Style / Overlay tabs: the preview is for looking, never plays on tap (the play button does).
            if (_state.openPanel == ToolType.Captions && _captionView != null && !_captionView.PreviewTapPlays) return;
            if (_player == null) return;
            if (Playback.IsPlaying || _player.Playing) PausePlayback();
            else PlayFrom(Playback.CurrentTime);
        }

        /// <summary>
        /// Item 10: play. The clock is already on the frame the user sees (a scrub or a resume put
        /// it there), so this pauses nothing by hand: the transport re-anchors both lanes on its
        /// PLAY EDGE from exactly this time, keeps its prefetched neighbour, and only asks the
        /// clock to advance once the picture has really landed. At the end of the project it
        /// restarts from 0.
        /// </summary>
        private void PlayFrom(double fromSeconds)
        {
            if (_player == null) return;
            RefreshTimelineDurationFromPlayer();

            // A fling that is still running is cut short, and the scrub that owns it is closed first:
            // the time under the playhead is the time to play from, landed with one seek, so the
            // Play below is a pure resume.
            if (_scrollScrubbing)
            {
                KillFling();
                _scrollPointers.Clear();
                EndScroll();
                fromSeconds = Playback.CurrentTime;
            }

            double start = fromSeconds;
            // Play at (or within a hair of) the end restarts from the beginning. "A hair" is the
            // same window the transport keeps clear of the last frame - a head parked there used
            // to start a play edge past the final frame instead.
            if (Playback.IsAtEnd || start >= Playback.Duration - EndSnapSeconds) start = 0d;
            Playback.Seek(start);
            if (Playback.Duration <= 0)
            {
                _player.Play(start); // reports "add a clip first" through Blocked
                return;
            }

            if (Playback.IsScrubbing) Playback.EndScrub();
            if (_player.Scrubbing) _player.SetScrubbing(false);
            _player.Play(start);
            Playback.SetPlaying(true);
            UpdatePlayheadPosition();
            DrivePlaybackScroll();
            RefreshPlayToggle();
        }

        /// <summary>Item 10: pause both lanes. The current time stays exactly where it is.</summary>
        private void PausePlayback()
        {
            if (_player != null && _player.Playing) _player.Pause();
            Playback.SetPlaying(false);
            RefreshPlayToggle();
            UpdateTimeBadge();
        }

        private void TogglePlayback()
        {
            if (_player == null) return;
            if (Playback.IsPlaying || _player.Playing) PausePlayback();
            else PlayFrom(Playback.CurrentTime);
        }

        /// <summary>Singleton guard: the play glyph follows the transport, never a guess.</summary>
        private void RefreshPlayToggle()
        {
            if (_playToggle == null) return;
            bool playing = _player != null && _player.Playing;
            _playToggle.Clear();
            _playToggle.Add(UIKit.Icon(playing ? "pause" : "play"));
            _playToggle.tooltip = playing ? "Pause" : "Play";
            SyncPreviewRepaint(playing);
        }

        /// <summary>
        /// The preview frame is an IMGUI Image, so it only shows a NEW texture when it is
        /// repainted. It used to repaint only while the transport was playing, which froze every
        /// frame that arrived after a scrub, a seek or a pause - the picture looked broken exactly
        /// when the head had moved. With visual media present the image is refreshed at 30 Hz
        /// whether a frame arrives from playback, from a scrub preview or from a re-open.
        /// </summary>
        private void SyncPreviewRepaint(bool playing)
        {
            if (_repaint == null) return;
            bool hasVisual = _document != null && _document.videoClips != null &&
                             _document.videoClips.Count > 0;
            if (playing || hasVisual) _repaint.Resume();
            else _repaint.Pause();
        }

        /// <summary>
        /// Metadata can land after import: widen the measured range to the real video length the
        /// first time the transport knows it. The clock's own range is never shrunk here.
        /// </summary>
        private void RefreshTimelineDurationFromPlayer()
        {
            if (_player == null) return;
            double fromPlayer = _player.DocumentDuration;
            if (fromPlayer <= Playback.Duration + 0.001) return;
            Playback.SetDuration(fromPlayer);
            UpdateContentWidth();
        }

        /// <summary>The play button: the ONE transport entry point (item 10).</summary>
        private void OnPlayTogglePressed() => TogglePlayback();

        // (The scroll-driven seek, its coalescer and the separate TimelineSeconds clock lived here;
        //  panning is now a pure view operation and time lives only in PlaybackState.)
        private float ViewportWidth
        {
            get
            {
                // The layout engine's own resolved width is the frame `scrollOffset` is clamped in.
                // `layout`/`contentRect` stay NaN for a stretch of frames (and a stale cached value
                // would hide a resize), so this is the trustworthy measure - it is non-NaN as soon
                // as anything is drawn.
                float resolved = _laneScroll.resolvedStyle.width;
                if (!(resolved > 0f) || float.IsNaN(resolved))
                    resolved = _laneScroll.layout.width;
                if (!(resolved > 0f) || float.IsNaN(resolved))
                {
                    var viewport = _laneScroll.Q<VisualElement>("unity-content-viewport");
                    if (viewport != null) resolved = viewport.layout.width;
                }
                if (!(resolved > 0f) || float.IsNaN(resolved))
                    resolved = _laneContent != null ? _laneContent.layout.width : float.NaN;
                if (resolved > 0f && !float.IsNaN(resolved)) _laneViewportWidth = resolved;
                return _laneViewportWidth;
            }
        }

        // The fixed, centre-locked playhead, its scroll-snap and the "scrolling is the only way to
        // seek" handlers lived here. The playhead is now a child of the scrolling content and is
        // positioned by UpdatePlayheadPosition; time changes only by tick, scrub or explicit seek.

        private void OnPlaybackBlocked(string reason) =>
            UIKit.Notice(Root, "Playback stopped", reason);

        /// <summary>
        /// The single "+" adds any media. The lane is chosen from the picked file's kind, so one
        /// button covers video, images (video lane) and audio (audio lane).
        /// </summary>
        private void BeginAddMedia()
        {
            if (_importBusy) return;
            if (_picker == null || !_picker.IsSupported)
            {
                UIKit.Notice(Root, "Import unavailable",
                    "Choosing files isn't available on this platform yet. Windows import is live; the Android picker lands with the next media step.");
                return;
            }

            // Android devices expose very few hardware decoders; running the import
            // prober's second VideoPlayer while playback decodes starves the preview.
            _player?.Stop();

            _importBusy = true;
            _saveStatus.text = "Importing…";
            var filter = new PickFilter { AllowVideo = true, AllowImage = true, AllowAudio = true };
            _picker.Pick(filter,
                picked =>
                {
                    _importBusy = false; // the picker answered; cancel arrives as null
                    if (picked == null)
                    {
                        UpdateSaveStatus();
                        return;
                    }
                    if (_importRunning) return;
                    // Route by the real file kind: audio to the audio lane, everything else to
                    // the video lane. Unknown kinds are reported by the import service.
                    var kind = MediaImportPlanner.KindForExtension(picked.DisplayName);
                    ClipLane lane = kind == MediaKind.Audio ? ClipLane.Audio : ClipLane.Video;
                    _importRunning = true;
                    _player.StartCoroutine(MediaImportService.Import(
                        _player, _document, _app.Repository, picked, lane,
                        result => FinishImport(result, lane), progress => _saveStatus.text = progress));
                },
                error =>
                {
                    _importBusy = false;
                    UpdateSaveStatus();
                    UIKit.Notice(Root, "Import unavailable", error);
                });
        }

        private void BeginImport(ClipLane lane)
        {
            if (_importBusy) return;
            if (_picker == null || !_picker.IsSupported)
            {
                UIKit.Notice(Root, "Import unavailable",
                    "Choosing files isn't available on this platform yet. Windows import is live; the Android picker lands with the next media step.");
                return;
            }

            // Android devices expose very few hardware decoders; running the import
            // prober's second VideoPlayer while playback decodes starves the preview.
            _player?.Stop();

            _importBusy = true;
            _saveStatus.text = "Importing…";
            var filter = new PickFilter
            {
                AllowVideo = lane == ClipLane.Video,
                AllowImage = lane == ClipLane.Video,
                AllowAudio = lane == ClipLane.Audio
            };
            _picker.Pick(filter,
                picked =>
                {
                    _importBusy = false; // the picker answered; cancel arrives as null
                    if (picked == null)
                    {
                        UpdateSaveStatus();
                        return;
                    }
                    if (_importRunning) return;
                    _importRunning = true;
                    _player.StartCoroutine(MediaImportService.Import(
                        _player, _document, _app.Repository, picked, lane,
                        result => FinishImport(result, lane), progress => _saveStatus.text = progress));
                },
                error =>
                {
                    _importBusy = false;
                    UpdateSaveStatus();
                    UIKit.Notice(Root, "Import unavailable", error);
                });
        }

        private void FinishImport(ImportResult result, ClipLane lane)
        {
            _importBusy = false;
            _importRunning = false;
            if (result == null)
            {
                UpdateSaveStatus();
                return;
            }
            if (!result.Success)
            {
                UpdateSaveStatus();
                UIKit.Notice(Root, result.ErrorTitle, result.ErrorMessage);
                return;
            }

            RecordUndo();
            TimelineClip clip;
            try
            {
                clip = MediaImportPlanner.AppendClip(_document, result.Asset, lane);
            }
            catch (ArgumentException error)
            {
                UIKit.Notice(Root, "Import failed", error.Message);
                return;
            }

            ApplyAutoCanvas(result.Asset, lane);

            _state.Select(clip.id, lane);
            RefreshAfterEdit();
        }

        /// <summary>
        /// The canvas follows the user's media instead of a choice made at creation time:
        /// the FIRST video clip imported sets the project ratio from its real pixel size.
        /// A later clip of a different shape keeps the canvas and is letterboxed, and the
        /// user is told so - it is never silently cropped or stretched.
        /// </summary>
        private void ApplyAutoCanvas(MediaAsset asset, ClipLane lane)
        {
            if (asset == null || lane != ClipLane.Video || !asset.HasPixelSize) return;

            AspectRatio? detected = AspectRatioExtensions.Detect(asset.pixelWidth, asset.pixelHeight);
            if (detected == null) return;

            bool isFirstVideo = true;
            foreach (var other in _document.videoClips)
            {
                if (other == null || other.mediaAssetId == asset.id) continue;
                isFirstVideo = false;
                break;
            }

            if (isFirstVideo)
            {
                if (_document.metadata.aspectRatio != detected.Value)
                {
                    _document.metadata.aspectRatio = detected.Value;
                    _player?.ApplyDocumentCanvas();
                    MarkDirty();
                }
                return;
            }

            // Not the first clip: keep the established canvas, but say so plainly when this
            // clip's shape does not match it.
            AspectRatio canvas = _document.metadata.aspectRatio;
            if (canvas.Mismatches(asset.pixelWidth, asset.pixelHeight))
            {
                UIKit.Notice(Root, "Different shape",
                    $"This clip is {asset.pixelWidth}×{asset.pixelHeight}, but the project canvas is " +
                    $"{canvas.DisplayName()} from your first video. It will show with bars so the whole " +
                    "picture stays visible.");
            }
        }

        private void UpdateSaveStatus()
        {
            _saveStatus.text = _dirty ? "Unsaved changes" : "Saved on this device";
        }

        private void WarnMissingMedia()
        {
            int missing = 0;
            foreach (var asset in _document.media)
                if (asset != null && !_app.Repository.MediaExists(_document.metadata.id, asset)) missing++;
            if (missing == 0) return;
            UIKit.Notice(Root, "Missing media",
                $"{missing} media file{(missing == 1 ? "" : "s")} this project references " +
                "aren't in its storage folder. Affected clips won't play until the files are restored.");
        }

        /// <summary>
        /// Temporary Phase 1 test action. Creates one caption referencing Al-Fatihah 1:1 so the
        /// gate can be verified. Timing is manual until Phase 4/7 - nothing is inferred.
        /// </summary>
        private void AddTestCaption()
        {
            var target = FindClip(_captionTargetId, out _);
            if (target == null)
            {
                UIKit.Notice(Root, "Choose a clip first",
                    "Captions attach to a clip. Tap a video or audio clip above, then add a caption.");
                return;
            }

            // Place after the last caption already inside this clip, and never past the clip's end.
            double start = target.timelineStart;
            foreach (var existing in _document.captions)
                if (existing != null && existing.timelineEnd > start && existing.timelineStart < target.TimelineEnd)
                    start = existing.timelineEnd;
            double end = Math.Min(start + 2.0, target.TimelineEnd);
            if (end - start < 0.05)
            {
                UIKit.Notice(Root, "No room left", "This clip is already fully covered by captions.");
                return;
            }

            RecordUndo();
            _document.captions.Add(new CaptionSegment
            {
                id = Guid.NewGuid().ToString("N"),
                surah = 1,
                startAyah = 1,
                endAyah = 1,
                timelineStart = start,
                timelineEnd = end,
                // First sub-layer that is free over the caption's span, or a new one below the rest.
                layerIndex = SubLayers.FirstFreeLayer(_document, start, end)
            });

            RefreshAfterEdit();
        }

        private void CloseSection()
        {
            CancelResize();
            var previous = _state.openPanel;
            _state.ClosePanel();
            RebuildSection();
            if (_tools.TryGetValue(previous, out var button)) button.Focus();
        }

        private void RebuildSection()
        {
            bool opened = _state.openPanel != ToolType.None;
            _addCaption = null;
            _sectionPane.Clear();
            _sectionPane.style.display = opened ? DisplayStyle.Flex : DisplayStyle.None;
            // The divider always shows: with a section open it sizes the section, otherwise the timeline.
            _divider.style.display = DisplayStyle.Flex;
            if (opened && _scrollScrubbing)
            {
                _scrollPointers.Clear();
                EndScroll(); // lands the main scrub before its timeline disappears
            }
            bool wasHidden = MainTimelineHidden;
            _timeline.style.display = opened ? DisplayStyle.None : DisplayStyle.Flex;
            // Shown again: the scroll offset was frozen while hidden; bring it to the clock (time is truth).
            if (wasHidden && !opened) EnsurePlayheadVisible();
            foreach (var tool in _tools)
                tool.Value.EnableInClassList("selected", tool.Key == _state.openPanel);
            if (opened)
            {
                if (_state.openPanel == ToolType.Captions)
                    _sectionPane.Add(BuildCaptionSection());
                else
                    _sectionPane.Add(new ToolPanelView(_state.openPanel, CloseSection,
                        _state.openPanel == ToolType.Text ? BuildElementsBody : (Func<VisualElement>)null).Root);
                RefreshToolbar();
            }
            ApplyCaptionChrome();
            ApplySplit();
            SyncPlayerDocument();
        }

        /// <summary>
        /// Temporary test affordance inside the Captions section: places one caption so the
        /// Text and Templates sections can be exercised end to end before Phase 4 lands.
        /// </summary>
        private VisualElement BuildCaptionsBody()
        {
            var card = UIKit.Element("CaptionTestCard", "feature-status");
            UIKit.Text("Choose a clip", "feature-title", card);
            card.Add(BuildCaptionTargetPicker());
            _addCaption = UIKit.Button("Add caption", AddTestCaption, "primary", "captions");
            _addCaption.name = "AddCaption";
            card.Add(_addCaption);
            UIKit.Text("Sample caption only: real Quran caption tools are not finished yet.",
                "small muted centered", card);
            RefreshToolbar();
            return card;
        }

        // Transient picker state: never persisted, never undoable, never dirties the project.
        private string _captionTargetId;

        private TimelineClip FindClip(string id, out ClipLane lane)
        {
            lane = ClipLane.Video;
            if (string.IsNullOrEmpty(id)) return null;
            foreach (var c in _document.videoClips) if (c != null && c.id == id) return c;
            lane = ClipLane.Audio;
            foreach (var c in _document.audioClips) if (c != null && c.id == id) return c;
            return null;
        }

        /// <summary>Whole-project mini timeline (fit to width): one row per lane, tap a clip to target it.</summary>
        private VisualElement BuildCaptionTargetPicker()
        {
            var picker = UIKit.Element("CaptionTargetPicker", "caption-picker");
            double total = Math.Max(0.001, TimelineLayout.ProjectDuration(_document));
            if (_document.videoClips.Count == 0 && _document.audioClips.Count == 0)
            {
                UIKit.Text("No media yet. Import a video or audio file first.", "small muted centered", picker);
                return picker;
            }
            if (FindClip(_captionTargetId, out _) == null) _captionTargetId = null;
            AddPickerRow(picker, _document.videoClips, ClipLane.Video, total);
            AddPickerRow(picker, _document.audioClips, ClipLane.Audio, total);
            return picker;
        }

        private void AddPickerRow(VisualElement picker, List<TimelineClip> clips, ClipLane lane, double total)
        {
            if (clips.Count == 0) return;
            var row = UIKit.Element(lane + "PickerRow", "caption-picker-row", picker);
            foreach (var clip in clips)
            {
                if (clip == null) continue;
                var block = UIKit.Button(string.Empty, null, "clip-timed", lane == ClipLane.Video ? "media" : null);
                block.name = "CaptionTarget_" + clip.id;
                block.style.left = new Length((float)(clip.timelineStart / total * 100.0), LengthUnit.Percent);
                block.style.width = new Length((float)(clip.Duration / total * 100.0), LengthUnit.Percent);
                block.EnableInClassList("selected", clip.id == _captionTargetId);
                var id = clip.id;
                block.clicked += () =>
                {
                    _captionTargetId = id;
                    RebuildSection();
                };
                row.Add(block);
            }
        }

        private float AvailablePaneHeight =>
            Mathf.Max(0, _workspace.contentRect.height - (CaptionScreen ? CaptionDividerHeight : DividerHeight));

        private void ApplySplit()
        {
            if (_state.openPanel == ToolType.None)
            {
                // No section: the divider now separates the preview from the TIMELINE. The preview takes
                // the rest, the timeline keeps the height the user chose.
                float available = AvailablePaneHeight;
                if (available > 0 && !float.IsNaN(available))
                {
                    _state.timelineHeight = EditorSplitLayout.ClampTimelineHeight(_state.timelineHeight, available);
                    _timeline.style.height = _state.timelineHeight;
                    _splitReadout.text = $"{Mathf.RoundToInt((available - _state.timelineHeight) / available * 100f)} / " +
                        $"{Mathf.RoundToInt(_state.timelineHeight / available * 100f)}";
                }
                _previewPane.style.height = StyleKeyword.Auto;
                _previewPane.style.flexGrow = 1;
                _previewPane.style.flexBasis = 0;
                SetLayerScroll(_layerScrollY); // the visible layer height may have changed
                return;
            }
            _timeline.style.height = StyleKeyword.Auto;
            float height = AvailablePaneHeight;
            if (height <= 0 || float.IsNaN(height)) return;
            if (CaptionScreen)
            {
                // Preview and caption timeline share the space above the FIXED caption editor.
                var split = EditorSplitLayout.Captions(height, CaptionFraction);
                _previewPane.style.flexGrow = 0;
                _previewPane.style.flexBasis = StyleKeyword.Auto;
                _previewPane.style.height = split.Preview;
                _sectionPane.style.height = split.Timeline + split.Editor;
                _captionView?.SetLayout(split.Timeline, split.Editor);
                return;
            }
            _state.sectionFraction = EditorSplitLayout.ClampFraction(_state.sectionFraction, height);
            _previewPane.style.flexGrow = 0;
            _previewPane.style.flexBasis = StyleKeyword.Auto;
            _previewPane.style.height = height * (1f - _state.sectionFraction);
            _sectionPane.style.height = height * _state.sectionFraction;
            _splitReadout.text = $"{Mathf.RoundToInt((1f - _state.sectionFraction) * 100)} / {Mathf.RoundToInt(_state.sectionFraction * 100)}";
        }

        private void OnWorkspaceGeometryChanged(GeometryChangedEvent evt)
        {
            if (evt.newRect.size == evt.oldRect.size) return;
            CancelResize();
            ApplySplit();
        }

        private void OnPreviewGeometryChanged(GeometryChangedEvent evt)
        {
            // Fill mode (Option A): the canvas covers the whole preview area so the preview
            // reaches the device frame instead of floating in empty bands. The video keeps its
            // own shape inside the canvas via scale-to-fit, so nothing is cropped or stretched.
            if (PreviewFill)
            {
                float canvasWidth = _previewViewport.contentRect.width;
                float canvasHeight = _previewViewport.contentRect.height;
                if (canvasWidth > 0f && canvasHeight > 0f && !float.IsNaN(canvasWidth) && !float.IsNaN(canvasHeight))
                {
                    _previewCanvas.style.width = canvasWidth;
                    _previewCanvas.style.height = canvasHeight;
                }
                _previewCanvas.EnableInClassList("preview-small", canvasWidth < 250 || canvasHeight < 180);
                _previewCanvas.EnableInClassList("preview-tiny", canvasWidth < 130 || canvasHeight < 90);
                return;
            }

            Vector2 size = EditorSplitLayout.FitPreview(_previewViewport.contentRect.width,
                _previewViewport.contentRect.height, _document.metadata.aspectRatio.WidthOverHeight());
            _previewCanvas.style.width = size.x;
            _previewCanvas.style.height = size.y;
            _previewCanvas.EnableInClassList("preview-small", size.x < 250 || size.y < 180);
            _previewCanvas.EnableInClassList("preview-tiny", size.x < 130 || size.y < 90);
        }

        private void OnPointerDown(PointerDownEvent evt)
        {
            // A resize whose finger is gone (lost Up) must not block every later resize.
            if (_pointerId != -1 && !_fingers.Contains(_pointerId)) CancelResize();
            if (_pointerId != -1 || evt.button != 0) return;
            float height = AvailablePaneHeight;
            if (height <= 0) return;
            _pointerId = evt.pointerId;
            _resizingTimeline = _state.openPanel == ToolType.None;
            _startCaptionTimeline = EditorSplitLayout.Captions(height, CaptionFraction).Timeline;
            _dragHeight = height;
            _startPointerY = _workspace.WorldToLocal(new Vector2(evt.position.x, evt.position.y)).y;
            _startSectionHeight = height * _state.sectionFraction;
            _startTimelineHeight = _state.timelineHeight;
            _divider.CapturePointer(_pointerId);
            _divider.Focus();
            _divider.AddToClassList("dragging");
            evt.StopPropagation();
        }

        private void OnPointerMove(PointerMoveEvent evt)
        {
            if (_pointerId != evt.pointerId) return;
            float y = _workspace.WorldToLocal(new Vector2(evt.position.x, evt.position.y)).y;
            if (CaptionScreen)
                CaptionFraction = EditorSplitLayout.DragCaptionTimelineFraction(_startCaptionTimeline, y - _startPointerY, _dragHeight);
            else if (_resizingTimeline)
                _state.timelineHeight = EditorSplitLayout.DragTimelineHeight(_startTimelineHeight, y - _startPointerY, _dragHeight);
            else
                _state.sectionFraction = EditorSplitLayout.DragFraction(_startSectionHeight, y - _startPointerY, _dragHeight);
            ApplySplit();
            evt.StopPropagation();
        }

        private void OnPointerUp(PointerUpEvent evt)
        {
            if (evt.pointerId != _pointerId) return;
            CancelResize();
            evt.StopPropagation();
        }

        private void OnPointerCancel(PointerCancelEvent evt)
        {
            if (evt.pointerId == _pointerId) CancelResize();
        }

        private void OnPointerCaptureOut(PointerCaptureOutEvent evt)
        {
            if (evt.pointerId == _pointerId) CancelResize();
        }

        private void OnDetach(DetachFromPanelEvent evt) => CancelResize();

        private void OnDividerKeyDown(KeyDownEvent evt)
        {
            if (evt.keyCode != KeyCode.UpArrow && evt.keyCode != KeyCode.DownArrow) return;
            float height = AvailablePaneHeight;
            float delta = evt.keyCode == KeyCode.UpArrow ? -16f : 16f;
            if (CaptionScreen)
                CaptionFraction = EditorSplitLayout.DragCaptionTimelineFraction(
                    EditorSplitLayout.Captions(height, CaptionFraction).Timeline, delta, height);
            else if (_state.openPanel == ToolType.None)
                _state.timelineHeight = EditorSplitLayout.DragTimelineHeight(_state.timelineHeight, delta, height);
            else
                _state.sectionFraction = EditorSplitLayout.DragFraction(height * _state.sectionFraction, delta, height);
            ApplySplit();
            evt.StopPropagation();
        }

        /// <summary>
        /// The divider's position on the captions screen. Style/Overlay keep their own once dragged there,
        /// so enlarging the video while styling never moves the Captions tab's timeline.
        /// </summary>
        private float CaptionFraction
        {
            get => InStyleTab && _state.styleTimelineFraction >= 0f ? _state.styleTimelineFraction : _state.captionTimelineFraction;
            set
            {
                if (InStyleTab) _state.styleTimelineFraction = value;
                else _state.captionTimelineFraction = value;
            }
        }

        private bool InStyleTab => _captionView != null && _captionView.StyleMode;

        private bool _resizingTimeline;
        private float _startTimelineHeight, _startCaptionTimeline;

        public void CancelResize()
        {
            int pointer = _pointerId;
            _pointerId = -1;
            _resizingTimeline = false;
            _divider.RemoveFromClassList("dragging");
            if (pointer >= 0 && _divider.HasPointerCapture(pointer)) _divider.ReleasePointer(pointer);
        }

        private void UpdateReadouts()
        {
            UpdateTimeBadge();
        }

        private void UpdateUndoRedo()
        {
            _undo.SetEnabled(_history.CanUndo);
            _redo.SetEnabled(_history.CanRedo);
        }

        private void DoUndo()
        {
            var previous = _history.Undo(_document);
            if (previous == null) return;
            _document = previous;
            RefreshAfterEdit();
        }

        private void DoRedo()
        {
            var next = _history.Redo(_document);
            if (next == null) return;
            _document = next;
            RefreshAfterEdit();
        }

        private void RefreshAfterEdit()
        {
            TimelineLayout.LayoutVideo(_document.videoClips);
            _playerDocument = PlayerDocument();
            _player?.RefreshDocument(_playerDocument);
            UpdateReadouts();
            UpdateUndoRedo();
            RefreshTimeline();
            RefreshToolbar();
            if (_state.openPanel == ToolType.Captions) RebuildSection(); // the document may be a new object after undo
            ElementRules.Changed();
            if (_state.openPanel == ToolType.Text) FillElements();
            MarkDirty();
        }

        /// <summary>
        /// Opening a project starts at 0:00: the clock, the view and the seek pipeline are reset so
        /// the first frame is on screen and play works straight away. Saved scroll/zoom values are
        /// deliberately NOT restored - a stale offset would leave the timeline parked mid-video.
        /// The offset is clamped rather than written raw: for a short project MaxOffset is below the
        /// leading margin, and writing the margin would have the scroller snap once on entry.
        /// </summary>
        private void ResetTransportToStart()
        {
            Playback.Reset();
            RefreshTimeline();
            float start = TimelineViewport.ClampOffset(TimelineViewport.MinimumOffset,
                LaneContentWidth, ViewportWidth);
            _state.timelineScroll = start;
            SetLaneScroll(start);
            UpdatePlayheadPosition();
            UpdateTimeBadge();
        }

        public void RecordUndo()
        {
            _history.PushSnapshot(_document);
            UpdateUndoRedo();
        }

        public void MarkDirty()
        {
            _dirty = true;
            _edits++;
            _saveCooldown = 1f;
            _saveStatus.text = "Unsaved changes";
        }

        /// <summary>
        /// One frame of the editor. While playing, the playhead FOLLOWS the transport clock rather
        /// than ticking on its own: the transport deliberately holds its clock while a play edge,
        /// a clip open or a seek is landing (0.3-0.5 s on device), and a playhead that kept
        /// advancing through that hold ran ahead of the picture and never re-converged - the
        /// stutter/freeze seen when pressing Play after a scrub. One clock, one position.
        /// </summary>
        public void Tick(float deltaTime)
        {
            UpdateScrollScrub(deltaTime);
            WatchdogStaleDrag();
            if (_pointerId != -1 && !_fingers.Contains(_pointerId)) CancelResize(); // divider: finger gone
            UpdateDragFrame(deltaTime);
            UpdateLayerInertia(deltaTime);
            // Drive the media lanes from the editor's own frame as well: the transport's Update
            // cannot run once it is disabled or its object deactivated, and a leftover transport
            // source would then play sound with a frozen picture. The transport drives at most
            // once per frame, so this never double-steps its clock when Update has already run.
            _player?.DriverTick();
            FollowTransportClock();
            DrivePlaybackScroll();
            UpdatePlayheadPosition();
            UpdateRulerLabels();
            TickQuality();
            TickPageFonts();
            TickCaptions();

            if (!_dirty || _saveCooldown < 0) return;
            _saveCooldown -= deltaTime;
            if (_saveCooldown > 0) return;
            try { FlushSave(); }
            catch (Exception error)
            {
                _saveCooldown = -1f;
                _saveStatus.text = "Save failed — changes remain open";
                Debug.LogError($"[App] Save failed: {error.Message}");
            }
        }

        /// <summary>
        /// Copies the transport's position onto the master clock while the user is playing. When the
        /// transport has stopped on its own (end of project - Stop() rewinds its clock to 0 - or a
        /// missing file), the head is NOT rewound: it parks on the end if it was there, otherwise
        /// where it is, and the play flag drops.
        /// </summary>
        private void FollowTransportClock()
        {
            if (_player == null || !Playback.IsPlaying || Scrubbing) return;
            if (_player.State == TransportState.Stopped)
            {
                if (Playback.Duration - Playback.CurrentTime <= EndSnapSeconds)
                    Playback.Seek(Playback.Duration);
                Playback.SetPlaying(false);
                RefreshPlayToggle();
                return;
            }
            double transport = _player.CurrentTime;
            if (Math.Abs(transport - Playback.CurrentTime) > PlaybackState.Epsilon)
                Playback.Seek(transport);
        }

        /// <summary>How close to the end a self-stopped transport counts as "finished".</summary>
        private const double EndSnapSeconds = 0.25;

        public void FlushSave()
        {
            if (!_dirty) return;
            _app.SaveProject(_document);
            _dirty = false;
            _saveStatus.text = "Saved on this device";
        }

        public void Dispose()
        {
            CancelResize();
            DisposeCaptions();
            _overlayGpu.Dispose();
            EndScroll();
            Playback.TimeMoved -= OnPlaybackTimeMoved;
            Playback.ScrubbingChanged -= OnScrubbingChanged;
            _laneScroll.horizontalScroller.valueChanged -= OnManualPan;
            Root.UnregisterCallback<PointerDownEvent>(OnRootPointerDown, TrickleDown.TrickleDown);
            Root.UnregisterCallback<PointerMoveEvent>(OnRootPointerMove, TrickleDown.TrickleDown);
            Root.UnregisterCallback<PointerUpEvent>(OnRootPointerUp, TrickleDown.TrickleDown);
            Root.UnregisterCallback<PointerCancelEvent>(OnRootPointerCancel, TrickleDown.TrickleDown);
            _laneScroll.UnregisterCallback<PointerDownEvent>(OnScrollPointerDown, TrickleDown.TrickleDown);
            _laneScroll.UnregisterCallback<PointerUpEvent>(OnScrollPointerUp, TrickleDown.TrickleDown);
            _laneScroll.UnregisterCallback<PointerCancelEvent>(OnScrollPointerCancel, TrickleDown.TrickleDown);
            _repaint?.Pause();
            _mediaWarning?.Pause();
            if (_player != null)
            {
                _player.Blocked -= OnPlaybackBlocked;
                _player.Changed -= OnTransportChanged;
                UnityEngine.Object.Destroy(_player.gameObject);
                _player = null;
            }
            _workspace.UnregisterCallback<GeometryChangedEvent>(OnWorkspaceGeometryChanged);
            _previewViewport.UnregisterCallback<GeometryChangedEvent>(OnPreviewGeometryChanged);
            _previewCanvas.UnregisterCallback<PointerDownEvent>(OnPreviewTapped);
            _divider.UnregisterCallback<PointerDownEvent>(OnPointerDown);
            _divider.UnregisterCallback<PointerMoveEvent>(OnPointerMove);
            _divider.UnregisterCallback<PointerUpEvent>(OnPointerUp);
            _divider.UnregisterCallback<PointerCancelEvent>(OnPointerCancel);
            _divider.UnregisterCallback<PointerCaptureOutEvent>(OnPointerCaptureOut);
            _divider.UnregisterCallback<KeyDownEvent>(OnDividerKeyDown);
            _divider.UnregisterCallback<DetachFromPanelEvent>(OnDetach);
            Root.UnregisterCallback<DetachFromPanelEvent>(OnDetach);
            Root.RemoveFromHierarchy();
        }
    }
}
