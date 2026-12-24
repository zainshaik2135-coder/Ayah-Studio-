using System;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Core;
using AyahStudio.Editor;
using AyahStudio.Media;
using AyahStudio.Projects;

namespace AyahStudio.UI
{
    /// <summary>
    /// Manual Quran captions inside the editor: pick one clip on the ORIGINAL timeline, confirm it,
    /// then caption it in the Captions section while the preview stays visible. The captions draw on
    /// the preview through <see cref="CaptionOverlay"/> (with a move/resize frame) whether or not the
    /// section is open.
    /// </summary>
    public sealed partial class EditorView : ICaptionHost
    {
        /// <summary>The captions section opens at 80% of the workspace (preview keeps the rest).</summary>

        private CaptionOverlay _captionOverlay;
        private CaptionOverlayFeeder _captionFeeder;
        private ManualCaptionView _captionView;
        private VisualElement _pickBanner;
        private bool _pickingCaptionMedia;
        private bool _captionScrubbing;
        private readonly CaptionBackdropVideo _backdropVideo = new CaptionBackdropVideo();
        private Texture2D _backdropStill;
        private string _backdropStillId;
        private bool _backdropShown;
        private Color _backdropColour;
        private Texture _backdropPicture;
        // Audio only with video effects on: the backdrop as a whole frame for the effects to be drawn on.
        private RenderTexture _backdropFrame;
        private Texture _rawBackdrop;
        private (Texture picture, Color colour, double time, int version, int edits, float scale) _backdropDrawn;

        private void InitCaptions()
        {
            _captionOverlay = new CaptionOverlay { FingerAlive = id => _fingers.Contains(id) };
            _captionFeeder = new CaptionOverlayFeeder(_captionOverlay);
            _playerDocument = _document;
            _previewCanvas.Add(_captionOverlay);
            _captionOverlay.style.position = Position.Absolute;
            _captionOverlay.style.left = 0; _captionOverlay.style.top = 0;
            _captionOverlay.style.right = 0; _captionOverlay.style.bottom = 0;
            _captionOverlay.SetAspect(_document.metadata.aspectRatio.WidthOverHeight());
            _captionOverlay.PlacementChanged += p => _captionFeeder.Sync(p);
            _captionOverlay.PlacementCommitted += (before, after) => CommitCaptionPlacement(after);
            _captionOverlay.ApplyAllPressed += ApplyCaptionPlacementToAll;
            _captionOverlay.ReplacePressed += BeginPickCaptionMedia;
            RefreshBackdrop();
        }

        /// <summary>The placement the last real move gave its caption (offered to all captions).</summary>
        private CaptionPlacement _movedPlacement;

        /// <summary>
        /// A real move/resize finished on the preview. The overlay edited a copy, so the document still
        /// holds the BEFORE state here: take the undo point first (caption history while the manual panel
        /// is open, else the editor's), then store it. A shown caption gets its own placement and the
        /// inline "same position for all captions?" choice; the pending selection sets the default.
        /// </summary>
        private void CommitCaptionPlacement(CaptionPlacement after)
        {
            MarkCaptionUndoPoint();
            var caption = _captionFeeder.ShownCaption;
            if (caption != null && _document.manualCaptions != null && _document.manualCaptions.Contains(caption))
            {
                CaptionPlacements.SetOwn(caption, after);
                _movedPlacement = after.Clone();
                _captionOverlay.ShowApplyAll();
            }
            else _document.captionPlacement = after.Clone();
            _captionFeeder.Sync(after);
            _captionView?.RefreshHistory();
            MarkDirty();
        }

        private void ApplyCaptionPlacementToAll()
        {
            if (_movedPlacement == null) return;
            MarkCaptionUndoPoint();
            CaptionPlacements.ApplyToAll(_document, _movedPlacement);
            _movedPlacement = null;
            _captionView?.RefreshHistory();
            MarkDirty();
        }

        private void MarkCaptionUndoPoint()
        {
            if (_captionView != null && _captionView.HasMedia) _captionView.MarkUndoPoint();
            else RecordUndo();
        }

        // ---------------------------------------------------------------- ICaptionHost
        CaptionOverlay ICaptionHost.Overlay => _captionOverlay;
        void ICaptionHost.ModeChanged() => ApplySplit();

        private readonly CaptionLayer _captionLayer = new CaptionLayer();

        Texture ICaptionHost.RawPicture => _backdropShown ? _rawBackdrop
            : _document.videoClips.Count > 0 ? _player?.Output : null;
        PanelSettings ICaptionHost.Panel => _app.Panel;

        void ICaptionHost.PickColour(Action<string> picked) => _captionOverlay.ArmPick(uv =>
        {
            if (_captionLayer.TryPick(uv, out var c)) picked(CaptionStyleSchema.ToHex(c));
        });

        /// <summary>
        /// Text effects on the preview: the captions go through the export's caption layer (same layout, same
        /// glow, same composite), shown over the canvas while the preview's own letters hide. Not while exporting.
        /// </summary>
        private void TickGlow()
        {
            // The first video (or an undo) can change the canvas while the editor is open.
            _captionOverlay.SetAspect(_document.metadata.aspectRatio.WidthOverHeight());
            TickMotion();
            var look = TextLook.For(_document, _captionFeeder.ShownCaption);
            var canvas = _captionOverlay.Canvas;
            bool on = look.Any && !_exporting && _app.Panel != null && canvas.width >= 1f && canvas.height >= 1f
                && _captionOverlay.Showing && _captionLayer.Supported;
            if (!on)
            {
                _captionOverlay.SetGlow(null);
                _composed = null;
                _captionOverlay.HideText(false, false);
                // Panels are kept across captions, but not while exporting: hidden ones are painted every screen frame.
                if (_exporting || !TextLook.OnAnywhere(_document)) _captionLayer.Dispose();
                return;
            }
            float aspect = _document.metadata.aspectRatio.WidthOverHeight();
            // As many pixels as the canvas has on this screen (in eighths of the export's size, not changed under a finger:
            // a new size builds new panels). The glow looks the same at any size (CaptionLayer.GlowEdge).
            _document.metadata.aspectRatio.VideoDimensions(_exportEdge, out int w, out int h);
            if (_glowEighths == 0 || _fingers.Count == 0)
                _glowEighths = Mathf.Clamp(Mathf.CeilToInt(canvas.width * _captionOverlay.scaledPixelsPerPoint / w * 8f - 0.05f), 3, 8);
            w = Mathf.RoundToInt(w * _glowEighths / 8f);
            h = Mathf.RoundToInt(h * _glowEighths / 8f);
            _captionLayer.Prepare(_app.Panel, w, h, canvas.size);
            _captionLayer.KeepPreviewText();
            _captionLayer.EffectScale = _effectScale;
            _captionLayer.Mirror(_captionOverlay, _captionFeeder.ShownCaption, aspect, look);
            Texture behind = _backdropShown ? _backdropPicture : _previewFrame.image;
            var rect = new Vector4(0f, 0f, 1f, 1f);
            if (_backdropShown && behind != null && behind.height > 0)
            {
                float fit = (float)behind.width / behind.height / aspect;
                float bw = Mathf.Min(1f, fit), bh = Mathf.Min(1f, 1f / fit);
                rect = new Vector4((1f - bw) * 0.5f, (1f - bh) * 0.5f, bw, bh);
            }
            var back = _backdropShown ? _backdropColour : Color.black;
            _captionOverlay.HideText(true, true);
            // The same text over the same picture: the composite of the last frame still stands.
            var composite = _captionLayer.Composite;
            bool drawnBefore = _composed == composite && composite != null && composite.IsCreated() && _captionLayer.Still;
            var key = (behind, _backdropShown ? _backdropSerial : PictureUnder, rect, back, look.Moves ? Playback.CurrentTime : 0.0, _edits, _effectScale);
            if (drawnBefore && ReferenceEquals(look, _composedLook) && key.Equals(_composedAt)) return;
            _composed = composite; _composedLook = look; _composedAt = key;
            _captionLayer.Compose(look, behind, rect, back, null, Playback.CurrentTime);
            _captionOverlay.SetGlow(composite);
        }

        private int PictureUnder => _pictureSerial + (_player != null && ReferenceEquals(_previewFrame.image, _player.Output) ? _player.PictureSerial : 0);
        private int _glowEighths, _backdropSerial;
        private RenderTexture _composed;
        private TextLook _composedLook;
        private (Texture behind, int serial, Vector4 rect, Color back, double time, int edits, float scale) _composedAt;

        // ---------------------------------------------------------------- transitions
        private CaptionMotion _previewMotion, _exportMotion;
        private readonly System.Collections.Generic.List<double> _wordStarts = new System.Collections.Generic.List<double>();
        private readonly System.Collections.Generic.List<double> _translationStarts = new System.Collections.Generic.List<double>();
        private string _tokensKey;
        private string[] _tokens;
        private int[] _tokenWords;
        private float _demoStart = -1f; // an effect just picked plays once on the paused preview
        private CaptionPart _demoPart;

        void ICaptionHost.ShowMotion(CaptionPart part)
        {
            _demoStart = Time.realtimeSinceStartup;
            _demoPart = part;
        }

        /// <summary>Transitions and word by word effects run while the video plays; paused, the whole caption shows so it can be read, moved and styled.</summary>
        private void TickMotion()
        {
            var caption = _captionOverlay.Showing ? _captionFeeder.ShownCaption : null;
            bool playing = ((ICaptionHost)this).Playing;
            if (playing) _demoStart = -1f;
            if (caption == null || _exporting || (!playing && _demoStart < 0f)) { _captionOverlay.SetMotion(null); return; }
            var spec = CaptionTransitions.Resolve(_document, caption);
            var words = CaptionWordEffects.Resolve(_document, caption);
            double local;
            if (playing)
            {
                var clip = FindClip(caption.mediaId, out _);
                if (clip == null) { _captionOverlay.SetMotion(null); return; }
                local = new CaptionClipMap(clip).ToMedia(Playback.CurrentTime) - caption.start;
            }
            else
            {
                WordStarts(caption, words);
                var (from, to) = CaptionMotion.Demo(_demoPart, spec, words, caption.Duration, _wordStarts);
                local = from + Time.realtimeSinceStartup - _demoStart;
                if (local > to)
                {
                    _demoStart = -1f;
                    _captionOverlay.SetMotion(null);
                    return;
                }
            }
            _captionOverlay.SetMotion(Motion(ref _previewMotion, spec, words, caption, local));
        }

        /// <summary>Export: the pose of <paramref name="caption"/> at a project time (null = at rest).</summary>
        private CaptionMotion MotionAt(ManualCaption caption, double time)
        {
            var clip = caption == null ? null : FindClip(caption.mediaId, out _);
            if (clip == null) return null;
            return Motion(ref _exportMotion, CaptionTransitions.Resolve(_document, caption), CaptionWordEffects.Resolve(_document, caption), caption,
                new CaptionClipMap(clip).ToMedia(time) - caption.start);
        }

        private CaptionMotion Motion(ref CaptionMotion motion, TransitionSpec spec, WordSpec words, ManualCaption caption, double local)
        {
            if (!spec.Any && !words.Any) return null;
            WordStarts(caption, words);
            motion ??= new CaptionMotion();
            motion.Evaluate(spec, words, local, caption.Duration, _wordStarts, _translationStarts);
            return motion.AtRest ? null : motion;
        }

        /// <summary>When each word as the script draws it is recited, and each piece of the translation shows, from the caption's start.</summary>
        private void WordStarts(ManualCaption caption, WordSpec words)
        {
            _translationStarts.Clear();
            _wordStarts.Clear();
            var edges = CaptionWords.Edges(caption);
            foreach (var (from, _) in QuranText.Script(QuranText.Choice(_document.captionScript)).Units(caption))
                _wordStarts.Add(edges[from] - caption.start);
            if (!words.Any || !words.Translation) return;
            int id = CaptionStyles.Look(_document).translationId;
            string key = id + ":" + CaptionStyles.Version + ":" + caption.id + ":" + caption.surah + ":" + caption.ayah + ":" + caption.startWord + "-" + caption.endWord;
            if (key != _tokensKey)
            {
                _tokensKey = key;
                _tokens = CaptionWordEffects.Tokens(QuranText.TranslationFor(caption, id));
                _tokenWords = CaptionWordEffects.WordsOf(_tokens, QuranText.GlossesFor(caption, id), QuranText.MeaningsFor(caption, id));
            }
            CaptionWordEffects.TranslationStarts(_tokens, _tokenWords, edges, CaptionWords.Ends(caption, edges), _wordStarts, _translationStarts);
        }

        void ICaptionHost.Place(CaptionPlacement placement, bool allCaptions, bool undoPoint)
        {
            if (undoPoint) MarkCaptionUndoPoint();
            var caption = _captionFeeder.ShownCaption;
            if (allCaptions) CaptionPlacements.ApplyToAll(_document, placement);
            else if (caption != null && _document.manualCaptions != null && _document.manualCaptions.Contains(caption))
                CaptionPlacements.SetOwn(caption, placement);
            else _document.captionPlacement = placement.Clone();
            _captionFeeder.Sync(placement);
            _captionOverlay.HideApplyAll();
            _captionView?.RefreshHistory();
            MarkDirty();
        }

        ProjectDocument ICaptionHost.Document => _document;

        TimelineClip ICaptionHost.ActiveClip => ResolveActiveClip();
        MonoBehaviour ICaptionHost.Runner => _player;
        double ICaptionHost.TimelineTime => Playback.CurrentTime;
        bool ICaptionHost.Playing => Playback.IsPlaying || (_player != null && _player.Playing);

        string ICaptionHost.ActiveClipName
        {
            get
            {
                var clip = ResolveActiveClip();
                var asset = clip == null ? null : _document.FindMedia(clip.mediaAssetId);
                if (clip == null || asset == null) return "Captions";
                string kind = asset.kind == MediaKind.Audio ? "Audio" : asset.kind == MediaKind.Image ? "Image" : "Video";
                return kind + " " + TimeFormat.Clock(clip.Duration);
            }
        }

        MediaKind ICaptionHost.ActiveMediaKind
        {
            get
            {
                var clip = ResolveActiveClip();
                var asset = clip == null ? null : _document.FindMedia(clip.mediaAssetId);
                return asset != null ? asset.kind : MediaKind.Video;
            }
        }

        string ICaptionHost.ActiveMediaPath
        {
            get
            {
                var clip = ResolveActiveClip();
                var asset = clip == null ? null : _document.FindMedia(clip.mediaAssetId);
                return asset == null ? null : _app.Repository.MediaPath(_document.metadata.id, asset);
            }
        }

        /// <summary>The picked clip, only when it still exists and its source file is present.</summary>
        private TimelineClip ResolveActiveClip()
        {
            string id = _document.activeCaptionMediaId;
            if (string.IsNullOrEmpty(id)) return null;
            var clip = FindClip(id, out _);
            if (clip == null || !MediaAvailable(clip.mediaAssetId)) return null;
            return clip;
        }

        void ICaptionHost.BeginScrub()
        {
            if (_captionScrubbing || _player == null) return;
            // One scrub owns the clock: a main-timeline scrub still open (a lost Up, a fling) would
            // otherwise keep writing ITS offset into the time while the caption timeline moves it.
            if (_scrollScrubbing)
            {
                _scrollPointers.Clear();
                EndScroll();
            }
            _captionScrubbing = true;
            _player.SetScrubbing(true);
            if (_player.Playing) _player.Pause();
            Playback.SetPlaying(false);
            Playback.BeginScrub();
            RefreshPlayToggle();
        }

        void ICaptionHost.ScrubTo(double timeline)
        {
            if (!_captionScrubbing) ((ICaptionHost)this).BeginScrub();
            double t = Math.Max(0d, Math.Min(Playback.Duration, timeline));
            Playback.ScrubTo(t);
            _player?.SeekAndPreview(Playback.CurrentTime);
        }

        void ICaptionHost.EndScrub()
        {
            if (!_captionScrubbing) return;
            _captionScrubbing = false;
            double finalTime = Playback.CurrentTime;
            Playback.EndScrub();
            if (_player != null)
            {
                _player.EndScrubAndSeek(finalTime);
                // The decoder parks on its last frame (EndGuard before the end); the caption playhead
                // may still sit on the true end so the last caption can reach it.
                double held = finalTime - _player.CurrentTime;
                bool endGuard = held > 0 && held <= CaptionEndGuard;
                if (Math.Abs(held) > MaxAdoptedLanding)
                {
                    // The transport landed far from the finger (stopped/rewound, wrong document): the
                    // user's time wins, never a silent jump. Play re-seeks from it.
                    Debug.Log($"[AyahDbg] caption scrub release: transport at {_player.CurrentTime:0.000}, finger at {finalTime:0.000}; kept the finger's time");
                    _player.SeekAndPreview(finalTime);
                }
                else if (!endGuard && Math.Abs(held) > PlaybackState.Epsilon)
                    Playback.Seek(_player.CurrentTime);
            }
            Playback.SetPlaying(false);
            RefreshPlayToggle();
        }

        void ICaptionHost.SeekTo(double timeline)
        {
            var host = (ICaptionHost)this;
            host.BeginScrub();
            host.ScrubTo(timeline);
            host.EndScrub();
        }

        private const double CaptionEndGuard = 0.2;

        /// <summary>A transport landing further than this from the released time is never adopted.</summary>
        private const double MaxAdoptedLanding = 1.0;

        void ICaptionHost.ParkAt(double timeline)
        {
            if (_player != null && _player.Playing) return;
            Playback.Seek(Math.Max(0d, Math.Min(Playback.Duration, timeline)));
            UpdateTimeBadge();
        }

        void ICaptionHost.TogglePlay() => TogglePlayback();

        double ICaptionHost.Speed => _player != null ? _player.Rate : 1.0;
        void ICaptionHost.SetSpeed(double speed) => SetSpeedInternal(speed);
        private void SetSpeedInternal(double speed) => _player?.SetRate((float)speed);

        void ICaptionHost.Edited()
        {
            MarkDirty();
            RefreshBackdrop();
            RefreshTimeline(); // the caption strip on the media block follows every caption edit
        }

        // ---------------------------------------------------------------- captions on the main timeline
        /// <summary>
        /// The clip's manual captions as a thin strip inside its block. Segments are placed in percent of
        /// the clip (media time against the trimmed window), so they move with drags and reorders and
        /// scale with zoom and trim on their own. The holder clips captions outside the trimmed window.
        /// </summary>
        private void AttachCaptionStrip(VisualElement block, TimelineClip clip)
        {
            if (_document.manualCaptions == null || clip.Duration <= 0) return;
            var caps = CaptionChain.ForMedia(_document.manualCaptions, clip.id);
            if (caps.Count == 0) return;
            var choice = QuranText.Choice(_document.captionScript);
            var script = QuranText.Script(choice);
            var holder = UIKit.Element("CaptionStrip", "clip-caption-strip", block);
            holder.pickingMode = PickingMode.Ignore;
            double length = clip.Duration;
            foreach (var c in caps)
            {
                if (c.end <= clip.sourceIn || c.start >= clip.sourceOut) continue;
                var seg = UIKit.Element("StripCap_" + c.id, "clip-caption-seg" + (c.kind == ManualCaptionKind.Silence ? " clip-caption-silence" : ""), holder);
                seg.pickingMode = PickingMode.Ignore;
                seg.style.left = Length.Percent((float)((c.start - clip.sourceIn) / length * 100.0));
                seg.style.width = Length.Percent((float)((c.end - c.start) / length * 100.0));
                if (c.kind == ManualCaptionKind.Silence) continue;
                var words = UIKit.Element("Words", "clip-caption-words", seg);
                words.pickingMode = PickingMode.Ignore;
                QuranText.Fill(words, script.Runs(c), choice, 9f, "clip-caption-word");
            }
        }

        void ICaptionHost.PickMedia() => BeginPickCaptionMedia();
        void ICaptionHost.ShowBackground() => ShowBackdropSheet();
        bool ICaptionHost.FingerDown(int pointerId) => _fingers.Contains(pointerId);
        float ICaptionHost.StripHeight { get => _state.captionStripHeight; set => _state.captionStripHeight = value; }
        void ICaptionHost.Keep() => MarkDirty();
        void ICaptionHost.CloseSection() => CloseSection();
        void ICaptionHost.Notice(string title, string message) => UIKit.Notice(Root, title, message);

        // ---------------------------------------------------------------- solo playback
        private ProjectDocument _playerDocument;

        /// <summary>
        /// What the transport plays. While the captions section is open, ONLY the chosen media is
        /// heard: an audio pick plays that one audio clip (no video, no other audio); a video pick
        /// plays the video lane (its own sound) without any audio clips. Clips are shared, never
        /// copied, so edits stay live; the project document itself is never changed.
        /// </summary>
        private ProjectDocument PlayerDocument()
        {
            if (_state.openPanel != ToolType.Captions) return _document;
            var clip = ResolveActiveClip();
            var asset = clip == null ? null : _document.FindMedia(clip.mediaAssetId);
            if (asset == null) return _document;
            var solo = new ProjectDocument
            {
                schemaVersion = _document.schemaVersion,
                metadata = _document.metadata,
                media = _document.media,
                defaultCaptionStyle = _document.defaultCaptionStyle,
                audioClips = new System.Collections.Generic.List<TimelineClip>(),
                videoClips = new System.Collections.Generic.List<TimelineClip>()
            };
            if (asset.kind == MediaKind.Audio) solo.audioClips.Add(clip);
            else solo.videoClips.AddRange(_document.videoClips);
            return solo;
        }

        /// <summary>Hands the transport the right document after the section opens or closes.</summary>
        private void SyncPlayerDocument()
        {
            if (_player == null) return;
            // Speed is a caption-mode tool: anywhere else the preview plays at normal speed.
            if (_state.openPanel != ToolType.Captions) SetSpeedInternal(1.0);
            var next = PlayerDocument();
            if (ReferenceEquals(next, _playerDocument)) return;
            if (_player.Playing || Playback.IsPlaying) PausePlayback();
            _playerDocument = next;
            _player.RefreshDocument(_playerDocument);
            _player.SeekAndPreview(Playback.CurrentTime);
        }

        // ---------------------------------------------------------------- section
        /// <summary>
        /// Captions screen body: caption timeline (resizes with the preview, max 50%, can hide) above the fixed
        /// caption editor. No vertical page scroll (horizontal timeline drags must never move the page).
        /// </summary>
        private VisualElement BuildCaptionSection()
        {
            _captionView?.Dispose();
            _captionView = null;
            var section = UIKit.Element("CaptionsSection", "mc-section");
            // Header (back, title, ⋯, Export) is the editor header in captions mode: see ApplyCaptionChrome.
            _captionView = new ManualCaptionView(this, _captionFeeder);
            section.Add(_captionView.Root);
            return section;
        }

        private void TickCaptions()
        {
            if (_captionOverlay == null) return;
            _captionOverlay.EndIfFingerGone();
            UpdateBackdrop();
            _captionOverlay.Elements.MediaPath ??= MediaFile;
            _captionOverlay.Elements.Show(_exporting ? null : _document, Playback.CurrentTime, _captionOverlay.Canvas);
            if (_state.openPanel == ToolType.Captions && _captionView != null)
            {
                _captionView.Tick();
                TickGlow();
                return;
            }
            // Section closed: every captioned clip under the playhead shows its caption on the preview
            // (the picked media first); it can be moved and resized right there (one undo step per gesture).
            _captionFeeder.Update(_document, QuranText.Choice(_document.captionScript),
                ActiveCaptionAt(Playback.CurrentTime), null, null, editable: true);
            TickGlow();
        }

        private ManualCaption ActiveCaptionAt(double time)
        {
            if (_document.manualCaptions == null || _document.manualCaptions.Count == 0) return null;
            var picked = ResolveActiveClip();
            var hit = CaptionUnder(picked, time);
            if (hit != null) return hit;
            foreach (var clip in _document.videoClips)
                if (clip != picked && (hit = CaptionUnder(clip, time)) != null) return hit;
            foreach (var clip in _document.audioClips)
                if (clip != picked && (hit = CaptionUnder(clip, time)) != null) return hit;
            return null;
        }

        private ManualCaption CaptionUnder(TimelineClip clip, double time)
        {
            if (clip == null || time < clip.timelineStart || time >= clip.TimelineEnd) return null;
            var map = new CaptionClipMap(clip);
            var caps = CaptionChain.ForMedia(_document.manualCaptions, clip.id);
            return caps.Count == 0 ? null : CaptionChain.ActiveAt(caps, map.ToMedia(time));
        }

        private void DisposeCaptions()
        {
            if (_aligning || _finding) AndroidAligner.Cancel();
            _captionView?.Dispose();
            _captionView = null;
            _captionLayer.Dispose();
            CancelPickCaptionMedia();
            _backdropVideo.Dispose();
            if (_backdropFrame != null) UnityEngine.Object.Destroy(_backdropFrame);
            _backdropFrame = null;
            if (_backdropStill != null) UnityEngine.Object.Destroy(_backdropStill);
            _backdropStill = null;
        }

        // ---------------------------------------------------------------- pick mode
        private void BeginPickCaptionMedia()
        {
            if (_document.videoClips.Count == 0 && _document.audioClips.Count == 0)
            {
                UIKit.Notice(Root, "No media yet", "Import a video or audio file first, then pick it for captions.");
                return;
            }
            _pickingCaptionMedia = true;
            CancelResize();
            _state.ClosePanel();
            _state.ClearSelection();
            RebuildSection();
            RefreshTimeline();
            RefreshToolbar();
            if (_pickBanner == null)
            {
                _pickBanner = UIKit.Element("PickBanner", "mc-pick-banner");
                UIKit.Text("Select the recitation to caption", "mc-pick-text", _pickBanner);
                var cancel = UIKit.Button("Cancel", CancelPickCaptionMedia, "mc-pick-cancel");
                _pickBanner.Add(cancel);
                _timeline.Add(_pickBanner);
            }
            _pickBanner.style.display = DisplayStyle.Flex;
        }

        private void CancelPickCaptionMedia()
        {
            if (!_pickingCaptionMedia && _pickBanner == null) return;
            _pickingCaptionMedia = false;
            if (_pickBanner != null) _pickBanner.style.display = DisplayStyle.None;
        }

        /// <summary>Single-select: tapping another clip moves the choice. Returns true when handled.</summary>
        private bool HandlePickTap(string clipId, ClipLane lane)
        {
            if (!_pickingCaptionMedia) return false;
            if (lane == ClipLane.Caption) return true;
            var clip = FindClip(clipId, out _);
            if (clip == null) return true;
            if (!MediaAvailable(clip.mediaAssetId))
            {
                UIKit.Notice(Root, "Media missing", "That clip's source file is missing, so it can't be captioned.");
                return true;
            }
            var asset = _document.FindMedia(clip.mediaAssetId);
            if (asset != null && asset.kind == MediaKind.Image)
            {
                UIKit.Notice(Root, "Pick a recitation", "Captions are timed against video or audio, not a still image.");
                return true;
            }
            string name = ((ICaptionHost)this).ActiveClipName;
            string kind = asset != null && asset.kind == MediaKind.Audio ? "Audio" : "Video";
            var modal = new UIKit.Modal(Root, "Use this media?");
            UIKit.Text("Use " + kind + " " + TimeFormat.Clock(clip.Duration) + " for Quran captions?",
                "body muted modal-description", modal.Content);
            modal.Actions.Add(UIKit.Button("Cancel", modal.Close, "secondary"));
            string id = clip.id;
            modal.Actions.Add(UIKit.Button("Confirm", () =>
            {
                modal.Close();
                ConfirmCaptionMedia(id);
            }, "primary"));
            return true;
        }

        private void ConfirmCaptionMedia(string clipId)
        {
            _document.activeCaptionMediaId = clipId;
            CancelPickCaptionMedia();
            MarkDirty();
            // Open the captions section on the chosen media.
            _state.openPanel = ToolType.Captions;
            RebuildSection();
            RefreshTimeline();
            RefreshToolbar();
            RefreshBackdrop();
            _player?.SeekAndPreview(Playback.CurrentTime);
        }

        // ---------------------------------------------------------------- backdrop for audio-only
        /// <summary>
        /// Captioning AUDIO: the preview is black (or the colour / image / video the user chose) and
        /// only the recitation plays. The ⋯ menu's "Background" sets it. A video project keeps its own
        /// picture. Outside the captions section the backdrop shows only when there is no video lane.
        /// </summary>
        private bool AudioCaptioning(out TimelineClip clip)
        {
            clip = ResolveActiveClip();
            var asset = clip == null ? null : _document.FindMedia(clip.mediaAssetId);
            return asset != null && asset.kind == MediaKind.Audio;
        }

        private void RefreshBackdrop()
        {
            if (AudioCaptioning(out _) && _document.videoClips.Count == 0)
                _previewPlaceholder.style.display = DisplayStyle.None;
        }

        private void UpdateBackdrop()
        {
            bool sectionOpen = _state.openPanel == ToolType.Captions && _captionView != null;
            bool audio = AudioCaptioning(out var clip);
            bool show = audio && (sectionOpen || _document.videoClips.Count == 0);
            _captionOverlay.ShowReplace(sectionOpen && clip != null);
            if (!show)
            {
                if (_backdropShown) _captionOverlay.SetBackdrop(false, Color.black, null);
                _backdropPicture = null;
                _backdropShown = false;
                _backdropVideo.Drive(false, 0);
                return;
            }

            var b = _document.captionBackdrop ?? (_document.captionBackdrop = new CaptionBackdrop());
            Color colour = new Color32(b.colour.r, b.colour.g, b.colour.b, 255);
            Texture picture = null;
            string path = BackdropPath(b);
            if (b.kind == CaptionBackdropKind.Image && path != null)
            {
                if (_backdropStillId != b.mediaAssetId)
                {
                    if (_backdropStill != null) UnityEngine.Object.Destroy(_backdropStill);
                    _backdropStill = LoadStill(path);
                    _backdropStillId = b.mediaAssetId;
                }
                picture = _backdropStill;
                colour = Color.black;
            }
            if (b.kind == CaptionBackdropKind.Video && path != null)
            {
                _backdropVideo.Open(_app.transform, path);
                var map = new CaptionClipMap(clip);
                _backdropVideo.Drive(((ICaptionHost)this).Playing, map.ToMedia(Playback.CurrentTime) - map.SourceIn);
                picture = _backdropVideo.Texture;
                colour = Color.black;
                _captionOverlay.RepaintBackdrop();
            }
            else _backdropVideo.Dispose();
            _rawBackdrop = picture;
            if (picture is RenderTexture) _backdropSerial++; // a backdrop video: another frame at any time
            if (!_exporting && _overlayGpu.Active(_document)) picture = BackdropWithEffects(picture, colour);

            if (_backdropShown && colour == _backdropColour && picture == _backdropPicture) return;
            _backdropShown = true;
            _backdropColour = colour;
            _backdropPicture = picture;
            _captionOverlay.SetBackdrop(true, colour, picture);
        }

        private Texture BackdropWithEffects(Texture picture, Color colour)
        {
            _document.metadata.aspectRatio.ExportDimensions(TimelinePlayer.PreviewLongEdge, out int w, out int h);
            if (_backdropFrame == null || _backdropFrame.width != w || _backdropFrame.height != h)
            {
                if (_backdropFrame != null) UnityEngine.Object.Destroy(_backdropFrame);
                _backdropFrame = new RenderTexture(w, h, 0, RenderTextureFormat.ARGB32) { name = "BackdropFrame" };
                _backdropFrame.Create();
                _backdropDrawn = default;
            }
            var now = (picture, colour, _overlayGpu.Moves(_document) ? Playback.CurrentTime : 0.0, OverlayRules.Version, _edits, _effectScale);
            bool moving = picture is RenderTexture; // a backdrop video's next frame comes without any of these changing
            if (!moving && _backdropPicture != null && _backdropDrawn.Equals(now)) return _backdropPicture;
            _backdropDrawn = now;
            _backdropSerial++;
            _overlayGpu.Fit(picture, colour, _backdropFrame);
            _captionOverlay.RepaintBackdrop();
            return _overlayGpu.Process(_backdropFrame, _document, Playback.CurrentTime, _effectScale);
        }

        private string BackdropPath(CaptionBackdrop b)
        {
            if (b.kind != CaptionBackdropKind.Image && b.kind != CaptionBackdropKind.Video) return null;
            var asset = _document.FindMedia(b.mediaAssetId);
            return asset == null ? null : _app.Repository.MediaPath(_document.metadata.id, asset);
        }

        private static Texture2D LoadStill(string path)
        {
            try
            {
                var tex = new Texture2D(2, 2, TextureFormat.RGBA32, false);
                if (tex.LoadImage(System.IO.File.ReadAllBytes(path))) return tex;
                UnityEngine.Object.Destroy(tex);
            }
            catch (Exception error) { Debug.LogWarning("[AyahDbg] backdrop image failed: " + error.Message); }
            return null;
        }

        private static readonly Color32[] BackdropSwatches =
        {
            new Color32(0, 0, 0, 255), new Color32(25, 25, 29, 255), new Color32(71, 125, 102, 255),
            new Color32(28, 46, 71, 255), new Color32(84, 40, 52, 255), new Color32(90, 70, 40, 255),
            new Color32(238, 238, 240, 255)
        };

        /// <summary>The preview "+": keep black, pick a colour, or put an image or video behind the captions.</summary>
        private void ShowBackdropSheet()
        {
            var modal = new UIKit.Modal(Root, "Behind the captions");
            var row = UIKit.Element("SwatchRow", "mc-swatches", modal.Content);
            foreach (var c in BackdropSwatches)
            {
                var colour = c;
                var sw = new Button(() =>
                {
                    modal.Close();
                    SetBackdrop(CaptionBackdropKind.Colour, colour, null);
                }) { tooltip = "Colour" };
                sw.AddToClassList("mc-swatch");
                sw.style.backgroundColor = (Color)colour;
                row.Add(sw);
            }
            var actions = UIKit.Element("BackdropMedia", "mc-backdrop-actions", modal.Content);
            actions.Add(UIKit.Button("Image", () => { modal.Close(); PickBackdrop(false); }, "secondary", "image"));
            actions.Add(UIKit.Button("Video", () => { modal.Close(); PickBackdrop(true); }, "secondary", "video"));
            modal.Actions.Add(UIKit.Button("Done", modal.Close, "primary"));
        }

        private void SetBackdrop(CaptionBackdropKind kind, Color32 colour, string mediaAssetId)
        {
            RecordUndo();
            var b = _document.captionBackdrop ?? (_document.captionBackdrop = new CaptionBackdrop());
            b.kind = kind;
            b.colour = new Color32Serializable(colour.r, colour.g, colour.b);
            b.mediaAssetId = mediaAssetId;
            MarkDirty();
        }

        /// <summary>Copies a picture or video into the project for the backdrop. It never joins the timeline.</summary>
        private void PickBackdrop(bool video)
        {
            if (_importBusy) return;
            if (_picker == null || !_picker.IsSupported)
            {
                UIKit.Notice(Root, "Import unavailable", "Choosing files isn't available on this platform.");
                return;
            }
            if (_player != null && _player.Playing) PausePlayback();
            _importBusy = true;
            var filter = new PickFilter { AllowVideo = video, AllowImage = !video, AllowAudio = false };
            _picker.Pick(filter,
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
                            RecordUndo();
                            _document.media.Add(result.Asset);
                            var b = _document.captionBackdrop ?? (_document.captionBackdrop = new CaptionBackdrop());
                            b.kind = result.Asset.kind == MediaKind.Video ? CaptionBackdropKind.Video : CaptionBackdropKind.Image;
                            b.mediaAssetId = result.Asset.id;
                            MarkDirty();
                        }));
                },
                error =>
                {
                    _importBusy = false;
                    UIKit.Notice(Root, "Import unavailable", error);
                });
        }
    }
}
