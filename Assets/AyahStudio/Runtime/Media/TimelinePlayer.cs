using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.Video;
using AyahStudio.Core;
using AyahStudio.Editor;
using AyahStudio.Media.Playback;
using AyahStudio.Projects;

namespace AyahStudio.Media
{
    public enum TransportState { Stopped, Playing, Paused }

    /// <summary>
    /// Scheduled playback across both lanes. The transport clock is authoritative: every
    /// frame the active sources are resolved from the document and nudged to their expected
    /// source time. The clock holds while sources prepare, so clip-boundary seeks never
    /// cause drift. Export quality is unaffected - this texture is preview only.
    /// </summary>
    public sealed class TimelinePlayer : MonoBehaviour
    {
        public const int PreviewLongEdge = 1280;
        /// <summary>
        /// Item 9: how far a lane may drift from the master clock before it is re-seeked. 0.1 s is
        /// below the point where a sound/picture offset is visible or audible; the master clock
        /// itself is authoritative, so a lane is corrected TO it and never the other way round.
        /// </summary>
        /// <summary>
        /// Source time for the lane, held just inside the clip's decodable range.
        /// The tolerance MUST stay wider than <see cref="EndGuardSeconds"/>: the expected value is
        /// pinned at (sourceOut - EndGuard) for the last frames of a clip while the master clock
        /// keeps advancing, so a tighter window would keep re-seeking the lane to a target it can
        /// never leave - which stalls the decoder at every clip end.
        /// </summary>
        public const double ResyncToleranceSeconds = 0.25;


        /// <summary>
        /// How close to a clip's end the next clip starts being prefetched. Long enough
        /// for a decoder to spin up, short enough that no second decoder sits idle.
        /// </summary>
        private const double PrefetchLeadSeconds = 3.0;

        /// <summary>
        /// How far inside a clip's end a seek target is held back. A target on the very last
        /// frame is not reachable (the extractor stops at the final sync frame, whose
        /// presentation time is before it), so the native lane would retry that seek forever.
        /// </summary>
        private const double EndGuardSeconds = 0.15;

        private const int MaxAudioChannels = 4;

        public RenderTexture Output { get; private set; }

        /// <summary>Changes whenever another picture is drawn into <see cref="Output"/>: effects over a still one need no work.</summary>
        public int PictureSerial => _blits + (_lane?.PicturesDrawn ?? 0);
        private int _blits;
        private Texture _blitted; // what Output holds, when Blit drew it last (an image is asked for every frame)

        /// <summary>The view's word on this playback for last-play.txt (the size effects were drawn at).</summary>
        public string PlayNote { get; set; }
        public TransportState State { get; private set; } = TransportState.Stopped;
        public bool IsPlaying => State == TransportState.Playing;

        /// <summary>
        /// True while the transport may run both lanes. Scrubbing and pinching clear it: the clock
        /// is parked, the picture is only pulled for previews and the sound stays silent.
        /// </summary>
        public bool Playing => IsPlaying && !_scrubbing;

        /// <summary>True from a scrub/pinch grab until release. Audio stays muted throughout.</summary>
        public bool Scrubbing => _scrubbing;

        public double CurrentTime => _clock;
        public double Duration => _document == null ? 0 : TimelineLayout.ProjectDuration(_document);

        /// <summary>
        /// Project length straight from the document (never the oversized clock range): this is
        /// what the timeline measures its content from, so the scroll area matches the media.
        /// </summary>
        public double DocumentDuration => Duration;

        /// <summary>
        /// True when the picture lane has a frame at the position the transport asked for. The
        /// seek pipeline uses it to know when the next queued seek may be issued and when Play may
        /// start, so a seek can never pile up behind a decoder that is still working.
        /// </summary>
        public bool VideoReady => _videoReady;

        public event Action Changed;
        public event Action<string> Blocked;

        private ProjectDocument _document;
        private ProjectRepository _repository;
        private double _clock;
        private bool _missingReported;
        private bool _channelLimitReported;
        private bool _scrubbing;
        private bool _videoReady;
        // A clip that has just been opened must be anchored on its first frame (AnchorAfterOpen).
        private double _pendingOpenSeek = -1;
        // Source time handed to the lane on its last drive; the open-anchor hold compares to this.
        private double _currentSourceTime = -1;
        // Set when the clock is moved by a scrub or a resume. The clock holds (never advances
        // ahead of the picture) until the lane confirms it has landed at the new position, so a
        // scrub->play never races the decoder into a frozen or stuttering preview.
        private bool _resumeFromSeek;
        // True on a frame where the picture lane was re-anchored (open, promote, anchor seek), so
        // the transport clock is snapped onto the frame that actually landed instead of keeping
        // the prepare pause as a permanent offset between the head and the picture.
        private bool _reanchoredThisFrame;
        private Coroutine _driver;
        // Time.frameCount of the last DriveLanes() call (see the guard there).
        private int _lastDriveFrame = -1;
        // True once the lane has confirmed it is on the current position. Cleared by every clock
        // move (seek, scrub, play edge) so the next Drive receives an explicit seek for the very
        // position the user asked for, instead of relying on drift repair to walk towards it.
        private bool _laneAligned;

        private VideoPlayer _video;
        private AudioSource _videoAudio;
        private string _videoUrl;
        // Clip the picture lane is currently serving. Two clips of ONE file share a path, so the
        // path alone cannot tell a cut from normal playback (see SameFileCut).
        private string _videoClipId;
        private IVideoLaneBackend _lane;

        private Texture2D _imageTexture;
        private string _imageAssetId;
        private Texture2D _black;

        private sealed class AudioChannel
        {
            public AudioSource Source;
            public string ClipId;
            public double PendingSeek = -1;
            public int LoadGeneration;
            public bool Ready;
            public bool Failed;
            public float Waited; // seconds the clock has stood still for this sound
        }

        // The clock waits this long for a sound that is still loading; then it runs and the sound joins in.
        private const float AudioHoldSeconds = 2f;
        // Playing but the clock has not moved for this long: the picture lane is opened afresh.
        private const float StuckSeconds = 10f;
        private float _stuckSeconds;

        // Numbers of the running playback, for last-play.txt (read over USB when something stutters).
        private int _playFrames, _playHitches, _playReopens;
        private float _playSeconds, _playHeld, _playWorst, _playFrom, _playStartWait = -1f;

        private const float AudioLoadTimeoutSeconds = 60f;

        private readonly List<AudioChannel> _channels = new List<AudioChannel>();

        private void Awake()
        {
            _video = gameObject.AddComponent<VideoPlayer>();
            _video.playOnAwake = false;
            _video.isLooping = false;
            _video.renderMode = VideoRenderMode.RenderTexture;
            // Editor/Windows lane: fit the whole frame inside the canvas (never crop or stretch).
            _video.aspectRatio = VideoAspectRatio.FitInside;

            _videoAudio = gameObject.AddComponent<AudioSource>();
            _videoAudio.playOnAwake = false;
            _videoAudio.loop = false;
            _video.audioOutputMode = VideoAudioOutputMode.AudioSource;
            _video.SetTargetAudioSource(0, _videoAudio);

            _black = new Texture2D(2, 2);
            _black.SetPixel(0, 0, Color.black);
            _black.Apply();

            _lane = VideoLaneBackendFactory.Create(_video, _videoAudio);
        }

        public void SetProject(ProjectDocument document, ProjectRepository repository)
        {
            Stop();
            _document = document;
            _repository = repository;
            _missingReported = false;
            _channelLimitReported = false;
            EnsureOutput(document?.metadata != null
                ? document.metadata.aspectRatio
                : AspectRatio.Square1x1);
        }

        /// <summary>
        /// Adopts a replaced document (undo/redo) without stopping transport.
        /// </summary>
        public void RefreshDocument(ProjectDocument document)
        {
            if (document == null) return;
            _document = document;
            _missingReported = false;
            _channelLimitReported = false;
            ApplyDocumentCanvas();
        }

        /// <summary>
        /// Re-shapes the preview canvas to the ratio stored on the current document. Called
        /// after an import may have derived a new ratio from the first clip's pixel size.
        /// </summary>
        public void ApplyDocumentCanvas()
        {
            if (_document?.metadata == null) return;
            EnsureOutput(_document.metadata.aspectRatio);
        }

        public void Play(double fromSeconds)
        {
            if (_document == null) return;
            double duration = Duration;
            if (duration <= 0)
            {
                Blocked?.Invoke("Add at least one clip before playing.");
                return;
            }

            // A RESUME (the transport is already Paused on an open clip at this very position)
            // must not touch the decoder: closing it re-prepares the same file and throws away the
            // prefetched neighbour, which is what turned "play again after a scrub" into a stutter
            // and a late start. Only a fresh start / a different position re-opens.
            bool resume = State == TransportState.Paused &&
                          _videoUrl == CurrentVideoPath() &&
                          Math.Abs(fromSeconds - _clock) < PlaybackSync.VideoLandToleranceSeconds;

            // Never start past the last decodable frame: a play edge aimed at the project end asks
            // the decoder for a frame that does not exist, and it retried that seek forever.
            _clock = ClampToLastFrame(fromSeconds);
            ClearOpenAnchor();
            // A resume holds no alignment proof: Drive re-confirms the position before the clock
            // moves, so the lane is never asked to seek (or, in the editor player, to stop the
            // decoder) on every frame just because the transport was reopened.
            _laneAligned = true;
            if (!resume)
            {
                // Resume cleanly after a scrub. The lane MUST be idle before the play edge
                // re-anchors it: a seek issued to a lane that is still running (or still catching
                // up with the scrub's own seek) is exactly what this device swallows - which is
                // how "play after scrubbing" ended up not starting from the new playhead.
                PauseAllSources();
                if (_lane != null) _lane.ClearStandby();
            }
            // A play edge re-anchors the lane at this clock, so the resume hold is one frame; a
            // re-anchor while already playing has nothing to confirm, so it is not armed at all.
            _resumeFromSeek = !resume && State == TransportState.Playing;
            SetState(TransportState.Playing);
        }

        /// <summary>The media path the clip under the head needs right now, or null.</summary>
        private string CurrentVideoPath()
        {
            var slot = PlaybackSchedule.ResolveVideo(_document, _clock);
            if (!slot.HasMedia || slot.Kind != MediaKind.Video) return null;
            return ResolveMediaPath(slot.MediaAssetId);
        }

        public void Pause()
        {
            if (State != TransportState.Playing) return;
            SetState(TransportState.Paused);
        }

        /// <summary>
        /// Item 5/8: enter or leave the scrub state. While scrubbing the clock is parked, the
        /// picture lane only pulls still frames for the new Seek() targets and every audio channel
        /// is silenced - sound never runs while a finger drags the playhead. Re-anchoring the audio
        /// is the release's job (EndScrub -> Seek), which avoids fighting a MediaPlayer seek.
        /// </summary>
        public void SetScrubbing(bool scrubbing)
        {
            if (_scrubbing == scrubbing) return;
            _scrubbing = scrubbing;
            if (!scrubbing) return;
            _resumeFromSeek = false;
            SilenceAudio();
        }

        /// <summary>
        /// Item 5/7 release: leave the scrub state and land the transport on the final position in
        /// ONE step. Both lanes have been paused since the grab, so this is always a single seek on
        /// an idle lane - the one shape of seek every backend answers. Resuming (if the drag began
        /// while playing) is then a pure resume and never re-opens the same decoder.
        ///
        /// The scrubbing flag is cleared, but the clock that just moved is HELD for one frame and
        /// the seek reaches the lane in the SAME Drive() call as the pause edge: the decoder is
        /// stopped and told the new position at once, so no player can race the assignment by
        /// carrying on from the old one. The transport stays Paused, so the resume that follows is
        /// a pure resume at this exact position.
        /// </summary>
        public void EndScrubAndSeek(double seconds)
        {
            _scrubbing = false;
            double duration = Duration;
            // The release target is the frame under the finger: clamp to [0, duration] with no
            // end epsilon, so a tap at the very end lands exactly on the end (an off-by-one
            // millisecond there is a whole pixel at high zoom).
            double next = ClampToLastFrame(seconds);
            _clock = next;
            _laneAligned = false;
            ClearOpenAnchor();
            if (_lane != null) _lane.ClearStandby();
            // One confirmation frame inside the seek, then a pure resume needs none.
            _resumeFromSeek = true;
            SetState(_document == null || Duration <= 0 ? TransportState.Stopped : TransportState.Paused);
        }

        /// <summary>
        /// Item 9: a freshly opened clip is anchored on its FIRST frame. Opening and then driving
        /// the lane towards a position that is already a little further on is what the decoder
        /// swallows as "seek right after start"; one explicit seek at open lands both lanes on the
        /// master time instead of letting them drift into it.
        /// </summary>
        private void AnchorAfterOpen(double sourceSeconds)
        {
            _pendingOpenSeek = sourceSeconds;
        }

        /// <summary>
        /// Drops the open-anchor gate. It belongs to the position the clip was opened at; once the
        /// user moves the time it can never be satisfied, and DriveLanes would hold the clock
        /// forever while the decoder kept playing and was seeked back again and again (device bug
        /// 2026-11-27: after parking the head at the end, Play looped one second and the head never
        /// moved). Every user-caused clock move clears it; the lane re-confirms the new position.
        /// </summary>
        private void ClearOpenAnchor()
        {
            _pendingOpenSeek = -1;
        }

        /// <summary>
        /// A user-chosen time clamped to [0, last decodable frame]. The project end itself is
        /// outside every clip (ResolveVideo treats a clip's end as exclusive).
        /// </summary>
        private double ClampToLastFrame(double seconds)
        {
            double duration = Duration;
            if (duration <= 0) return 0;
            double next = Math.Clamp(seconds, 0, Math.Max(0, duration - EndGuardSeconds));
            return ClampToDecodable(next);
        }
        /// <summary>
        /// Item 9: the transport follows the editor's master clock. The clock hands over its frame
        /// delta and the transport applies exactly that, so the two can never drift apart and the
        /// transport never seeks itself backwards to a stale value.
        /// </summary>
        /// <summary>
        /// Playback speed (1 = normal; caption mode offers 0.5-2). The clock advances by real time x
        /// Rate, the video lane paces frames at Rate and audio channels play at Rate (AudioSource
        /// pitch: the sound's pitch follows the speed). Preview only: never affects export.
        /// </summary>
        public float Rate { get; private set; } = 1f;

        public void SetRate(float rate)
        {
            rate = Mathf.Clamp(rate, 0.25f, 2f);
            if (Mathf.Approximately(rate, Rate)) return;
            Rate = rate;
            _lane?.SetRate(rate);
            foreach (var channel in _channels) if (channel.Source != null) channel.Source.pitch = rate;
        }

        public void AdvanceClock(double deltaSeconds)
        {
            if (double.IsNaN(deltaSeconds) || double.IsInfinity(deltaSeconds) || deltaSeconds <= 0) return;
            double duration = Duration;
            _clock = duration <= 0 ? 0 : Math.Min(_clock + deltaSeconds, duration);
        }

        /// <summary>
        /// Item 15: the whole app lost focus / was paused (notification shade, app switch, screen
        /// lock). Both lanes are silenced immediately - nothing may keep running on its own - and the
        /// transport drops to Paused while KEEPING the clock, so the resume can re-seek to exactly
        /// the frame the user was on.
        /// </summary>
        public void SuspendForBackground()
        {
            Pause();
            _scrubbing = false;
            PauseAllSources();
            _resumeFromSeek = true;
            _videoReady = false;
            _pendingOpenSeek = -1;
        }

        /// <summary>
        /// Item 15: focus is back. The caller re-seeks (Seek + Play) so both lanes are re-anchored
        /// before anything plays - resuming without a seek is what leaves the sound on a stale
        /// position after the decoder was reclaimed in the background.
        /// </summary>
        public void PrepareForForeground()
        {
            _resumeFromSeek = true;
            _pendingOpenSeek = -1;
        }

        /// <summary>Pauses everything currently sounding, without touching the document.</summary>
        private void SilenceAudio()
        {
            foreach (var channel in _channels)
                if (channel.Source != null && channel.Source.isPlaying) channel.Source.Pause();
        }

        /// <summary>
        /// The seek pipeline gave up waiting for a landed frame. The target is recorded so the lane
        /// is not asked for it a second time in the same breath; the next drag position, play
        /// edge or drift repair carries on from here.
        /// </summary>
        public void NoteUnlandedSeek()
        {
            _videoReady = false;
            if (_lane != null) _lane.ClearSeekHold();
        }

        public void Stop()
        {
            _clock = 0;
            _laneAligned = false;
            SetState(TransportState.Stopped);
            // Update() stops syncing sources while Stopped, so silence them here or the
            // decoder and audio keep running - which starves the import prober on Android
            // and leaves sound playing over a "stopped" preview. The video lane is fully
            // released and re-prepares on the next Play.
            PauseAllSources();
        }

        private void PauseAllSources()
        {
            // Hard-release the video lane: a held decoder collides with anything else
            // that needs a codec slot, and clearing the source makes the next Play
            // re-open cleanly. The lane also silences the video's own audio.
            if (_lane != null) _lane.ClearStandby();
            if (_lane != null) _lane.Close();
            _videoUrl = null; _videoClipId = null;
            foreach (var channel in _channels)
                if (channel.Source != null && channel.Source.isPlaying) channel.Source.Pause();
        }

        private void OnApplicationPause(bool paused)
        {
            _blitted = null; // the GPU may have lost it meanwhile
            // Android reclaims codecs from backgrounded apps: give ours up here so the
            // foregrounded lane re-opens from a clean slate. Item 15: this is also the moment the
            // clock must STOP, with its position kept, so the resume can re-seek before playing.
            if (Application.platform != RuntimePlatform.Android) return;
            if (paused && State != TransportState.Stopped) SuspendForBackground();
        }

        private void OnApplicationFocus(bool focused)
        {
            // Desktop/Editor parity with the device: losing the window must not leave the lanes
            // running on their own either.
            if (focused || Application.platform == RuntimePlatform.Android) return;
            if (State != TransportState.Stopped) SuspendForBackground();
        }

        /// <summary>Moves the transport clock without changing play/pause state.</summary>
        public void Seek(double seconds)
        {
            // The transport clock belongs to PLAYBACK once it is running. A scroll notification
            // that arrives a frame late (e.g. the elastic settle right after Play was pressed)
            // must not drag the picture out from under the sound: while playing, only Play() and
            // the clip schedule may move the clock. A live finger drag is never a Seek() caller -
            // it goes through SeekAndPreview - so nothing the user does is dropped here.
            if (State == TransportState.Playing) return;
            if (_scrubbing) return;
            double duration = Duration;
            double next = duration <= 0 ? 0 : Math.Clamp(seconds, 0, Math.Max(0, duration - 0.001));
            // Keep the seek inside the decodable range of the clip under the head. Parking the
            // clock on the last sliver of a clip is what wedged the native lane's seek retry.
            next = ClampToDecodable(next);
            // Every scroll notification during an elastic/inertia tail used to re-seek the lane.
            // A target that is effectively the same position must not arm the hold flags: the
            // repeated holds were what left the audio lane mid-seek when Play was pressed.
            if (Math.Abs(next - _clock) < 0.001)
            {
                if (_lane != null) _lane.ClearStandby();
                Changed?.Invoke();
                return;
            }
            string before = CurrentVideoPath();
            _clock = next;
            _laneAligned = false;
            ClearOpenAnchor();
            // A prefetched neighbour is only thrown away when the seek leaves its clip: keeping it
            // makes the next Play start instantly, dropping it on every pause/seek is what made a
            // resume wait for a fresh decoder.
            if (_lane != null && CurrentVideoPath() != before) _lane.ClearStandby();
            _resumeFromSeek = true;
            Changed?.Invoke();
        }

        /// <summary>
        /// Item 8: seek without changing play/pause state. Always stores the newest target,
        /// whatever the state, so a scrub preview can move the picture while the transport is
        /// paused and a release always lands on the final position. Nothing is sent before the
        /// player is prepared: the lane holds the target until it is.
        ///
        /// Called on EVERY pointer move of a scrub, so it deliberately does not discard the
        /// prefetched neighbour and does not re-arm the open-anchor hold inside the same clip: a
        /// drag across one clip must not repeatedly rebuild the decoder.
        /// </summary>
        public void SeekAndPreview(double seconds)
        {
            // Held on the LAST decodable frame, never past it: the exact project end has no clip
            // under it, so a scrub parked there closed the decoder and every tiny finger move back
            // inside re-opened it (22 open/close cycles in 7 s on the STK, 2026-11-27).
            double next = ClampToLastFrame(seconds);
            if (Math.Abs(next - _clock) <= 0.0005) return;
            string before = CurrentVideoPath();
            _clock = next;
            _laneAligned = false;
            ClearOpenAnchor();
            if (_lane != null && CurrentVideoPath() != before) _lane.ClearStandby();
            // The preview follows the finger: no clock confirmation is needed while paused.
            _resumeFromSeek = false;
            Changed?.Invoke();
        }

        private void SetState(TransportState next)
        {
            if (State == next) return;
            if (next == TransportState.Playing || State == TransportState.Playing) PlaybackChanged(next == TransportState.Playing);
            State = next;
            Changed?.Invoke();
        }

        private void Update()
        {
            PickerPump.Drain();
            if (_document == null) return;
            // While stopped there is nothing to advance and a missing file must not
            // interrupt editing; the open-time notice covers it instead.
            if (State == TransportState.Stopped) return;
            DriveLanes();
        }

        /// <summary>
        /// Drives both lanes for one frame and advances the transport clock when - and only when -
        /// the picture has landed and the user is playing. Public so the editor's own frame tick
        /// can drive the lanes after a Stop() (a stopped transport used to leave its sources
        /// running on their own: sound kept going with no picture). Safe to call every frame:
        /// while Stopped it does nothing, and while a scrub owns the position it only pulls still
        /// frames.
        ///
        /// When a play edge or a drift repair re-anchors the picture, the clock is snapped onto
        /// the frame that actually landed. That removes the prepare pause from the position, so the
        /// playhead resumes exactly on the picture instead of stuttering behind it.
        /// </summary>
        public void DriverTick()
        {
            if (_document == null || State == TransportState.Stopped) return;
            DriveLanes();
        }

        /// <summary>
        /// Starts the per-frame lane driver when the transport cannot do it itself. `Update()` is
        /// owner-driven and stops running once this component is disabled or the object is
        /// deactivated; the editor then falls back to this coroutine so the picture and the clock
        /// keep advancing together instead of the sound running on alone.
        /// </summary>
        public void EnsureDriver()
        {
            if (_driver != null) return;
            _driver = StartCoroutine(DriveLoop());
        }

        private IEnumerator DriveLoop()
        {
            while (true)
            {
                PickerPump.Drain();
                DriverTick();
                yield return null;
            }
        }

        private void DriveLanes()
        {
            // At most ONE drive per rendered frame. Update() and the editor's DriverTick() both
            // reach here every frame; driving twice advanced the clock at 2x real time, ran the
            // lane's seek/cooldown timers at double speed and spent the one-frame resume hold in a
            // single frame - the picture's target outran the decoder and drift seeks stuttered it.
            if (_lastDriveFrame == Time.frameCount) return;
            _lastDriveFrame = Time.frameCount;

            WatchPlayback();
            double before = _clock;
            bool videoReady = SyncVideo(_clock);
            // Timeline audio may only run while the clock runs: while the picture is still landing
            // the clock is held, and audio started now races ahead of it and gets snapped back
            // (audible stutter in the first second after a fling + Play).
            bool ready = videoReady & SyncAudio(_clock, videoReady && !_resumeFromSeek);
            _videoReady = ready;
            // A frame where a clip was opened is NOT a re-anchor: the lane has not landed yet, so
            // adopting a "picture position" here would silently swallow this frame's clock advance
            // (the clock then never started on the very first play). Only a confirmed anchor counts.
            bool anchored = _reanchoredThisFrame && _pendingOpenSeek < 0;
            _reanchoredThisFrame = false;
            if (!Playing || !ready) return; // the clock holds while paused, preparing, or a file is missing

            // A clip that was just opened is HELD on its first frame until the anchor seek below
            // lands: letting the clock run here is exactly how a freshly opened clip started a few
            // frames late while the sound had already moved on.
            if (_pendingOpenSeek >= 0 && Math.Abs(_currentSourceTime - _pendingOpenSeek) > PlaybackSync.VideoLandToleranceSeconds)
                return;
            _pendingOpenSeek = -1;

            // After a play edge or a resume the clock must not advance until the lane has actually
            // re-opened and landed on the new position. Advancing on the very first ready frame is
            // what made playback freeze or stutter when Play was pressed right after a scrub. The
            // re-anchor correction below has already removed the prepare pause from the clock, so
            // this is a plain "go" - no time is lost or repeated.
            if (_resumeFromSeek)
            {
                _resumeFromSeek = false;
                return;
            }

            // Re-anchor: a lane that had to seek (a promoted boundary clip, a repair) reports the
            // position it actually produced. The clock advances by exactly one frame - never
            // jumping on a corrupt report - and stays locked to the picture: after a prepare pause
            // the picture is behind, and from here on every frame re-syncs it, so the playhead
            // resumes ON the picture instead of stuttering ahead of it. A picture that is holding
            // on the clip's last frame can never CAP the clock, so the project still finishes.
            if (anchored)
            {
                var laneSlot = PlaybackSchedule.ResolveVideo(_document, _clock);
                if (laneSlot.Kind == MediaKind.Video)
                {
                    double picture = TimelineToClock(laneSlot.ClipId, _currentSourceTime);
                    if (picture > before) _clock = Math.Max(before, Math.Min(picture, before + Time.unscaledDeltaTime * Rate));
                }
            }

            // Plain advance: the lane steers towards the clock at a steady rate, so a seek stutter
            // never gets "caught up" by jumping the head ahead of the picture.
            _clock += Time.unscaledDeltaTime * Rate;
            if (_clock >= Duration) Stop();
        }

        private double _watchedClock;

        /// <summary>Counts the running playback and gets it going again if its clock stands still for too long.</summary>
        private void WatchPlayback()
        {
            float dt = Time.unscaledDeltaTime;
            if (!Playing) { _stuckSeconds = 0f; _watchedClock = _clock; return; }
            bool moved = Math.Abs(_clock - _watchedClock) > 0.0001;
            _watchedClock = _clock;
            _playFrames++;
            _playSeconds += dt;
            if (dt > 0.1f) _playHitches++;
            _playWorst = Mathf.Max(_playWorst, dt);
            if (moved)
            {
                if (_playStartWait < 0f) _playStartWait = _playSeconds;
                _stuckSeconds = 0f;
                return;
            }
            _playHeld += dt;
            _stuckSeconds += dt;
            if (_stuckSeconds < StuckSeconds) return;
            _stuckSeconds = 0f;
            _playReopens++;
            Debug.LogWarning($"[AyahDbg] playback stuck at {_clock:0.00} (video ready {_videoReady}): opening the video again");
            if (_videoUrl == null) return;
            _lane.Close();
            _videoUrl = null; _videoClipId = null;
            ClearOpenAnchor();
        }

        private void PlaybackChanged(bool playing)
        {
            if (playing)
            {
                _playFrames = _playHitches = _playReopens = 0;
                _playSeconds = _playHeld = _playWorst = 0f;
                _playStartWait = -1f;
                _playFrom = (float)_clock;
                _watchedClock = _clock;
                return;
            }
            if (_playFrames == 0) return;
            string line = $"{DateTime.Now:HH:mm:ss} {_document?.metadata?.name}: from {_playFrom:0.0} s, {_playSeconds:0.0} s, " +
                $"{_playFrames / Mathf.Max(0.01f, _playSeconds):0} screens/s, started after {_playStartWait:0.00} s, waited {_playHeld:0.0} s, " +
                $"{_playHitches} hitches (worst {_playWorst * 1000f:0} ms), reopened {_playReopens}{PlayNote}";
            _playFrames = 0;
            Debug.Log("[AyahDbg] play: " + line);
            if (Application.platform != RuntimePlatform.Android) return;
            try
            {
                string path = Path.Combine(Application.persistentDataPath, "last-play.txt");
                var lines = File.Exists(path) ? new List<string>(File.ReadAllLines(path)) : new List<string>();
                lines.Add(line);
                if (lines.Count > 40) lines.RemoveRange(0, lines.Count - 40);
                File.WriteAllLines(path, lines);
            }
            catch (Exception) { }
        }

        private bool SyncVideo(double time)
        {
            var slot = PlaybackSchedule.ResolveVideo(_document, time);

            // Past the end there is nothing to warm. While an IMAGE shows, the standby is NOT cleared:
            // it is exactly the time to warm the next video (PrefetchUpcoming below), or the cut from
            // an image to a video opens a cold decoder and the clock stops until its first frame.
            if (!slot.HasMedia && _lane != null) _lane.ClearStandby();

            if (!slot.HasMedia)
            {
                if (_videoUrl != null) { _lane.Close(); _videoUrl = null; _videoClipId = null; }
                ReleaseImage();
                Blit(_black);
                return true;
            }

            if (slot.Kind == MediaKind.Image)
            {
                if (_videoUrl != null) { _lane.Close(); _videoUrl = null; _videoClipId = null; }
                bool shown = SyncImage(slot.MediaAssetId);
                PrefetchUpcoming(slot); // warm the next video / preload the next image while this one shows
                return shown;
            }

            // Image -> video: the canvas still holds the image. A video of another shape only covers
            // part of it, so wipe the canvas first (the native lane also clears behind letterboxed frames).
            bool wasImage = _imageAssetId != null;
            ReleaseImage();
            if (wasImage) ClearOutputBlack();
            _blitted = null; // the lane draws from here on
            string path = ResolveMediaPath(slot.MediaAssetId);
            if (path == null || FileUrl(path) == null) return ReportMissing();
            _reanchoredThisFrame = false;

            // Same file, different clip, and the source time jumps (a duplicate, or a split that was
            // trimmed/reordered): the running decoder cannot just carry on. Seeking it is what froze the
            // preview black on device (2026-11-29): the lane sat at end-of-file and the seek never produced
            // a frame. It is handled as a real boundary instead: primed standby, else a clean reopen.
            bool sameFileCut = _videoUrl == path && _videoClipId != null && _videoClipId != slot.ClipId &&
                               !IsContiguous(_videoClipId, slot.ClipId);
            _videoClipId = slot.ClipId;
            _lane.SetVolume(ClipGain(slot.ClipId));

            if (_videoUrl != path || sameFileCut)
            {
                // Clip boundary. If the next clip was prefetched it is already warm, so
                // promote it and keep the clock running instead of freezing while a new
                // decoder is built. Promoting MUST be a real no-pause swap; if it fails
                // we fall back to the original open-and-hold path below.
                // Gapless first: a standby primed on its first frame is swapped in already playing.
                if (_lane != null && Playing && _pendingOpenSeek < 0 &&
                    _lane.PromoteStandbyPlaying(path, DecodableSourceTime(slot)))
                {
                    _videoUrl = path;
                    _currentSourceTime = DecodableSourceTime(slot);
                    return _lane.Drive(Playing, _currentSourceTime);
                }

                if (_lane != null && _lane.HasStandby && _lane.PromoteStandby(path))
                {
                    _videoUrl = path;
                    AnchorAfterOpen(DecodableSourceTime(slot));
                    _currentSourceTime = DecodableSourceTime(slot);
                    _reanchoredThisFrame = true;
                    return _lane.Drive(Playing, _currentSourceTime);
                }

                _lane.Close();
                _videoUrl = path;
                _lane.Open(path);
                AnchorAfterOpen(DecodableSourceTime(slot));
                _currentSourceTime = DecodableSourceTime(slot);
                _reanchoredThisFrame = true;
                return false;
            }

            _currentSourceTime = DecodableSourceTime(slot);
            if (_pendingOpenSeek >= 0) _reanchoredThisFrame = true;
            // A position the user moved that the lane has not adopted yet is handed to the lane as
            // an explicit seek, so it lands even if the backend would otherwise let the player keep
            // running from where it was. Steering (drift repair) stays with Drive(). The check is
            // the lane's OWN position, so a clip switch inside this call cannot mask a stale frame.
            bool laneOnTarget = _laneAligned &&
                                Math.Abs(_lane.PositionSeconds - _currentSourceTime) <=
                                PlaybackSync.VideoLandToleranceSeconds;
            if (!laneOnTarget) _lane.Seek(_currentSourceTime);
            bool ready = _lane.Drive(Playing, _currentSourceTime);
            _laneAligned = ready || Math.Abs(_lane.PositionSeconds - _currentSourceTime) <=
                PlaybackSync.VideoLandToleranceSeconds;
            if (ready) _missingReported = false;
            PrefetchUpcoming(slot);
            return ready;
        }

        /// <summary>
        /// True when <paramref name="nextId"/> continues <paramref name="prevId"/> in the same source
        /// (its sourceIn is where the previous clip's sourceOut ends), so the decoder runs straight on.
        /// </summary>
        private bool IsContiguous(string prevId, string nextId)
        {
            var prev = FindClip(prevId);
            var next = FindClip(nextId);
            if (prev == null || next == null) return false;
            return prev.mediaAssetId == next.mediaAssetId && Math.Abs(next.sourceIn - prev.sourceOut) <= 0.05;
        }

        /// <summary>
        /// Turns a source position of <paramref name="clipId"/> into a timeline moment.
        /// Zero / negative values are the platform's "player has not started" placeholder, never a
        /// real frame to snap onto, so the clock is left untouched for them.
        /// </summary>
        private double TimelineToClock(string clipId, double sourceSeconds)
        {
            if (sourceSeconds < PlaybackSync.AudioUnknownBelowSeconds) return _clock;
            var clip = FindClip(clipId);
            if (clip == null) return _clock;
            return clip.timelineStart + (sourceSeconds - clip.sourceIn);
        }

        /// <summary>Source time for the lane, held just inside the clip's decodable range.</summary>
        private double DecodableSourceTime(VideoSlot slot)
        {
            double source = slot.SourceTime;
            if (!slot.HasMedia || slot.Kind != MediaKind.Video) return source;
            var clip = FindClip(slot.ClipId);
            if (clip == null) return source;
            double lastDecodable = Math.Max(clip.sourceIn, clip.sourceOut - EndGuardSeconds);
            return Math.Min(source, lastDecodable);
        }

        /// <summary>
        /// Keeps a timeline clock position out of the unreachable tail of the clip it lands in.
        /// </summary>
        private double ClampToDecodable(double clock)
        {
            var slot = PlaybackSchedule.ResolveVideo(_document, clock);
            if (!slot.HasMedia) return clock;
            var clip = FindClip(slot.ClipId);
            if (clip == null) return clock;
            double limit = clip.TimelineEnd - EndGuardSeconds;
            return clock > limit ? Math.Max(clip.timelineStart, limit) : clock;
        }

        private TimelineClip FindClip(string clipId)
        {
            if (_document?.videoClips == null) return null;
            for (int i = 0; i < _document.videoClips.Count; i++)
            {
                var clip = _document.videoClips[i];
                if (clip != null && clip.id == clipId) return clip;
            }
            return null;
        }

        /// <summary>
        /// Warms the clip that plays next once the current one is close to its end, so
        /// crossing the boundary does not stall the clock. Only video clips are warmed
        /// here; nothing is prepared while stopped or paused so no decoder is idle-held.
        /// </summary>
        private void PrefetchUpcoming(VideoSlot slot)
        {
            if (_lane == null || !IsPlaying || _document?.videoClips == null) return;

            // How much of the current clip is left? Only warm the next one when the
            // boundary is close, so no decoder sits idle for the whole clip.
            double remaining = double.MaxValue;
            for (int i = 0; i < _document.videoClips.Count; i++)
            {
                var clip = _document.videoClips[i];
                if (clip == null || clip.id != slot.ClipId) continue;
                remaining = Math.Max(0, clip.TimelineEnd - _clock);
                break;
            }

            if (remaining > PrefetchLeadSeconds)
            {
                _lane.ClearStandby(); // moved away from the boundary again
                return;
            }

            double nextTime = _clock + remaining + 0.001;
            var next = PlaybackSchedule.ResolveVideo(_document, nextTime);
            if (next.HasMedia && next.Kind == MediaKind.Image)
            {
                // Decode the next image off the main thread now, so the cut only swaps a texture in.
                PrefetchImage(next.MediaAssetId);
                _lane.ClearStandby();
                return;
            }
            if (!next.HasMedia || next.Kind != MediaKind.Video)
            {
                _lane.ClearStandby(); // next up is not a video; nothing to warm
                return;
            }
            // Same file continuing straight on needs no second decoder; a source jump does.
            if (next.MediaAssetId == slot.MediaAssetId && IsContiguous(slot.ClipId, next.ClipId)) return;

            string nextPath = ResolveMediaPath(next.MediaAssetId);
            if (nextPath == null) return;
            _lane.Prepare(nextPath);
            // Park the warm decoder/player on the next clip's first frame so the swap is seek-free.
            _lane.PrimeStandby(nextPath, DecodableSourceTime(next));
        }

        // Images preloaded for an upcoming cut. Decoding a phone photo on the main thread at the cut froze
        // the frame (and so the playhead); a preloaded texture makes the cut a plain texture swap.
        private readonly Dictionary<string, Texture2D> _imageCache = new Dictionary<string, Texture2D>();
        private readonly HashSet<string> _imageLoading = new HashSet<string>();
        private const int ImageCacheLimit = 3;

        private bool SyncImage(string assetId)
        {
            if (_imageAssetId != assetId)
            {
                ReleaseImage();
                if (_imageCache.TryGetValue(assetId, out var cached) && cached != null)
                {
                    _imageTexture = cached;
                    _imageAssetId = assetId;
                    _missingReported = false;
                    Debug.Log($"[AyahDbg] image {assetId}: shown from preload (no decode at the cut)");
                }
                else
                {
                    string path = ResolveMediaPath(assetId);
                    if (path == null) return ReportMissing();

                    try
                    {
                        float started = Time.realtimeSinceStartup;
                        var texture = new Texture2D(2, 2);
                        if (!texture.LoadImage(File.ReadAllBytes(path)))
                        {
                            UnityEngine.Object.Destroy(texture);
                            return ReportMissing();
                        }
                        _imageTexture = texture;
                        _imageAssetId = assetId;
                        _missingReported = false;
                        Debug.Log($"[AyahDbg] image {assetId}: decoded on the main thread in " +
                                  $"{(Time.realtimeSinceStartup - started) * 1000f:0} ms ({texture.width}x{texture.height})");
                    }
                    catch (Exception)
                    {
                        return ReportMissing();
                    }
                }
            }

            Blit(_imageTexture);
            return true;
        }

        /// <summary>Starts decoding an image off the main thread so a later cut to it costs nothing.</summary>
        private void PrefetchImage(string assetId)
        {
            if (string.IsNullOrEmpty(assetId) || _imageAssetId == assetId ||
                _imageCache.ContainsKey(assetId) || _imageLoading.Contains(assetId)) return;
            string path = ResolveMediaPath(assetId);
            string url = path != null ? FileUrl(path) : null;
            if (url == null) return;
            _imageLoading.Add(assetId);
            StartCoroutine(LoadImageAsync(assetId, url));
        }

        private IEnumerator LoadImageAsync(string assetId, string url)
        {
            float started = Time.realtimeSinceStartup;
            // The decode runs on a worker thread; only the final texture upload touches the main thread.
            using (var request = UnityWebRequestTexture.GetTexture(url, true))
            {
                yield return request.SendWebRequest();
                _imageLoading.Remove(assetId);
                if (request.result != UnityWebRequest.Result.Success) yield break;
                var texture = DownloadHandlerTexture.GetContent(request);
                if (texture == null) yield break;
                TrimImageCache();
                _imageCache[assetId] = texture;
                Debug.Log($"[AyahDbg] image {assetId}: preloaded in {(Time.realtimeSinceStartup - started) * 1000f:0} ms " +
                          $"({texture.width}x{texture.height})");
            }
        }

        /// <summary>Keeps the cache small: drops entries that are not the one on screen when it is full.</summary>
        private void TrimImageCache()
        {
            if (_imageCache.Count < ImageCacheLimit) return;
            string drop = null;
            foreach (var pair in _imageCache)
                if (pair.Key != _imageAssetId) { drop = pair.Key; break; }
            if (drop == null) return;
            if (_imageCache[drop] != null) UnityEngine.Object.Destroy(_imageCache[drop]);
            _imageCache.Remove(drop);
        }

        private bool SyncAudio(double time, bool mayRun)
        {
            var slots = PlaybackSchedule.ResolveAudio(_document, time);
            bool ready = true;

            foreach (var channel in _channels)
            {
                if (channel.ClipId == null) continue;
                bool wanted = false;
                for (int i = 0; i < slots.Count; i++)
                    if (slots[i].ClipId == channel.ClipId) { wanted = true; break; }
                if (!wanted && !IsUpcomingAudio(channel.ClipId)) ReleaseChannel(channel);
            }

            for (int i = 0; i < slots.Count; i++)
            {
                var slot = slots[i];
                AudioChannel channel = null;
                foreach (var c in _channels)
                    if (c.ClipId == slot.ClipId) { channel = c; break; }

                if (channel == null)
                {
                    channel = AcquireChannel();
                    if (channel == null)
                    {
                        // Beyond the channel pool: this clip stays silent, and the user is told once.
                        if (slots.Count > MaxAudioChannels && !_channelLimitReported)
                        {
                            _channelLimitReported = true;
                            Blocked?.Invoke($"Only {MaxAudioChannels} audio clips can play at the same time. " +
                                            "Extra stacked audio is silent in the preview.");
                        }
                        continue;
                    }
                    channel.ClipId = slot.ClipId;
                    channel.PendingSeek = slot.SourceTime;
                    StartCoroutine(LoadAudioClip(channel, slot.MediaAssetId));
                }

                if (channel.Failed)
                {
                    // A clip that cannot decode is silent; the picture and the other clips keep
                    // going. It is dropped while paused so the next Play retries the load.
                    ReportAudioFailed();
                    if (!Playing) ReleaseChannel(channel);
                }
                else if (!channel.Ready)
                {
                    if (Playing) channel.Waited += Time.unscaledDeltaTime;
                    if (channel.Waited < AudioHoldSeconds) ready = false;
                    else channel.PendingSeek = slot.SourceTime;
                }
                else ready &= DriveSource(channel, slot.SourceTime, mayRun);
            }

            PreloadUpcomingAudio(time, slots);
            return ready;
        }

        /// <summary>
        /// Loads audio clips that start within the prefetch lead into a parked channel, so a clip
        /// is already decoded when the head reaches it and the boundary needs no load wait.
        /// Never affects the clock: a channel that is still loading here does not hold it.
        /// </summary>
        private void PreloadUpcomingAudio(double time, List<AudioSlot> current)
        {
            if (!IsPlaying || _document?.audioClips == null) return;
            for (int i = 0; i < _document.audioClips.Count; i++)
            {
                var clip = _document.audioClips[i];
                if (clip == null || clip.timelineStart <= time) continue;
                if (clip.timelineStart - time > PrefetchLeadSeconds) continue;
                bool have = false;
                foreach (var c in _channels)
                    if (c.ClipId == clip.id) { have = true; break; }
                if (have) continue;
                var channel = AcquireChannel();
                if (channel == null) return;
                channel.ClipId = clip.id;
                channel.PendingSeek = clip.sourceIn;
                StartCoroutine(LoadAudioClip(channel, clip.mediaAssetId));
            }
        }

        private bool IsUpcomingAudio(string clipId)
        {
            if (!IsPlaying || _document?.audioClips == null) return false;
            for (int i = 0; i < _document.audioClips.Count; i++)
            {
                var clip = _document.audioClips[i];
                if (clip == null || clip.id != clipId) continue;
                double delta = clip.timelineStart - _clock;
                return delta > 0 && delta <= PrefetchLeadSeconds;
            }
            return false;
        }

        /// <summary>Local file:// decode into an AudioClip. A generation counter discards
        /// a load whose channel was reused or released while the request was in flight.</summary>
        private IEnumerator LoadAudioClip(AudioChannel channel, string assetId)
        {
            int generation = channel.LoadGeneration;
            AudioClip clip = null;
            string path = ResolveMediaPath(assetId);
            string url = path == null ? null : FileUrl(path);

            if (url != null)
            {
                var request = UnityWebRequestMultimedia.GetAudioClip(
                    url, MediaImportPlanner.AudioTypeFor(Path.GetFileName(path)));
                request.SendWebRequest();
                float started = Time.realtimeSinceStartup;
                // Long playback copies (WAV) need longer than 60 s to read on a slow phone: +1 s per 10 MB.
                long bytes = 0;
                try { bytes = new FileInfo(path).Length; } catch (Exception) { }
                float deadline = started + AudioLoadTimeoutSeconds + bytes / 10_000_000f;
                while (!request.isDone && Time.realtimeSinceStartup < deadline)
                    yield return null;
                if (request.isDone && request.result == UnityWebRequest.Result.Success)
                    clip = DownloadHandlerAudioClip.GetContent(request);
                Debug.Log($"[AyahDbg] audio load {Path.GetFileName(path)}: done={request.isDone} " +
                          $"result={request.result} len={(clip != null ? clip.length : -1f):0.0}s " +
                          $"{(Time.realtimeSinceStartup - started) * 1000f:0} ms");
                if (!request.isDone) request.Abort();
                request.Dispose();
            }

            if (channel.LoadGeneration != generation || clip == null || clip.length <= 0)
            {
                if (clip != null) UnityEngine.Object.Destroy(clip);
                if (channel.LoadGeneration == generation) channel.Failed = true;
                yield break;
            }

            _audioFailReported = false;
            channel.Source.clip = clip;
            channel.Ready = true;
        }

        private bool DriveSource(AudioChannel channel, double expectedSourceTime, bool mayRun)
        {
            AudioSource source = channel.Source;
            if (_scrubbing)
            {
                // Item 5/8: a finger owns the position. Sound is parked and re-anchored from the
                // final position on release, so nothing is heard from a moment the picture has not
                // reached (and no burst of seeks is sent to the platform player).
                if (source.isPlaying) source.Pause();
                channel.PendingSeek = expectedSourceTime;
                _missingReported = false;
                return true;
            }

            if (!mayRun)
            {
                // Clock held: park on the position the clock will resume at.
                if (source.isPlaying) source.Pause();
                channel.PendingSeek = expectedSourceTime;
                _missingReported = false;
                return true;
            }

            if (channel.PendingSeek >= 0)
            {
                source.time = (float)channel.PendingSeek;
                channel.PendingSeek = -1;
            }
            else if (PlaybackSync.AudioNeedsSnap(source.time, expectedSourceTime))
            {
                // Item 9: the SOUND is re-anchored on the 0.1 s window - a drift that large is
                // audible against the picture. (The picture lane keeps its wider window: its
                // expected value pins at the clip's decodable end, so a tight window there would
                // re-seek forever; see ResyncToleranceSeconds.)
                source.time = (float)Math.Max(0d, expectedSourceTime);
            }

            source.volume = ClipGain(channel.ClipId);
            if (Playing && !source.isPlaying)
            {
                AudioListener.pause = false;
                AudioListener.volume = 1f;
                source.Play();
                Debug.Log($"[AyahDbg] audio play: isPlaying={source.isPlaying} vol={source.volume:0.0} " +
                          $"mute={source.mute} time={source.time:0.00} expected={expectedSourceTime:0.00} " +
                          $"clip={(source.clip != null ? source.clip.length : -1f):0.0}s");
            }
            else if (!Playing && source.isPlaying) source.Pause();

            _missingReported = false;
            return true;
        }

        /// <summary>Clip volume / mute of a video or audio clip (1 when it is not found).</summary>
        private float ClipGain(string clipId)
        {
            if (_document == null || clipId == null) return 1f;
            return Gain(_document.videoClips) ?? Gain(_document.audioClips) ?? 1f;

            float? Gain(List<TimelineClip> list)
            {
                if (list == null) return null;
                for (int i = 0; i < list.Count; i++)
                    if (list[i] != null && list[i].id == clipId) return list[i].Gain;
                return null;
            }
        }

        private void ReleaseChannel(AudioChannel channel)
        {
            channel.LoadGeneration++;
            channel.ClipId = null;
            channel.PendingSeek = -1;
            channel.Ready = false;
            channel.Failed = false;
            channel.Waited = 0f;
            channel.Source.Stop();
            if (channel.Source.clip != null)
            {
                UnityEngine.Object.Destroy(channel.Source.clip);
                channel.Source.clip = null;
            }
        }

        private AudioChannel AcquireChannel()
        {
            foreach (var c in _channels)
                if (c.ClipId == null) return c;

            if (_channels.Count >= MaxAudioChannels) return null;

            var channel = new AudioChannel { Source = gameObject.AddComponent<AudioSource>() };
            channel.Source.playOnAwake = false;
            channel.Source.loop = false;
            channel.Source.volume = 1f;
            channel.Source.mute = false;
            channel.Source.spatialBlend = 0f;
            channel.Source.bypassEffects = true;
            channel.Source.bypassListenerEffects = true;
            channel.Source.bypassReverbZones = true;
            channel.Source.priority = 0;
            channel.Source.pitch = Rate;
            _channels.Add(channel);
            return channel;
        }

        private string ResolveMediaPath(string assetId)
        {
            if (_document == null || _repository == null || _document.metadata == null) return null;
            var asset = _document.FindMedia(assetId);
            if (asset == null || string.IsNullOrEmpty(asset.fileName)) return null;
            try
            {
                string full = MediaImportPlanner.SafeCombine(
                    _repository.GetMediaDirectory(_document.metadata.id), asset.PlaybackFile);
                return File.Exists(full) ? full : null;
            }
            catch (ArgumentException)
            {
                return null;
            }
        }

        private static string FileUrl(string absolutePath)
        {
            try { return new Uri(absolutePath).AbsoluteUri; }
            catch (Exception) { return null; }
        }

        private bool _audioFailReported;

        private void ReportAudioFailed()
        {
            if (_audioFailReported) return;
            _audioFailReported = true;
            Blocked?.Invoke("An audio clip could not be loaded, so it is silent. Press play to try again.");
        }

        private bool ReportMissing()
        {
            if (!_missingReported)
            {
                _missingReported = true;
                Blocked?.Invoke("A clip's media file is missing from the project's storage. The other clips still work.");
            }
            Stop();
            return false;
        }

        private void EnsureOutput(AspectRatio ratio)
        {
            ratio.ExportDimensions(PreviewLongEdge, out int width, out int height);
            if (Output != null && Output.width == width && Output.height == height) return;

            if (Output != null)
            {
                _lane.SetOutput(null);
                UnityEngine.Object.Destroy(Output);
            }
            Output = new RenderTexture(width, height, 0);
            Output.Create();
            _blitted = null;
            _blits++;
            _lane.SetOutput(Output);
        }

        /// <summary>
        /// Draws <paramref name="source"/> into the canvas preserving its own aspect ratio,
        /// centred, with the remaining area left at the canvas clear colour. Unlike
        /// Graphics.Blit's scale/offset overload (which stretches), this fits the whole
        /// frame inside the canvas so nothing is ever cropped or distorted.
        /// </summary>
        private void Blit(Texture source)
        {
            if (Output == null || source == null) return;
            if (ReferenceEquals(source, _blitted) && Output.IsCreated()) return;
            _blitted = source;
            _blits++;

            float sourceAspect = source.height > 0 ? (float)source.width / source.height : 0f;
            float targetAspect = Output.height > 0 ? (float)Output.width / Output.height : 0f;

            // Same shape (the normal case): a straight copy fills the canvas exactly.
            if (sourceAspect <= 0f || targetAspect <= 0f ||
                Math.Abs(sourceAspect - targetAspect) <= 0.001f)
            {
                var previous = RenderTexture.active;
                RenderTexture.active = Output;
                GL.Clear(true, true, Color.black);
                RenderTexture.active = previous;
                Graphics.Blit(source, Output);
                return;
            }

            // Different shape: fit the whole frame inside the canvas and centre it.
            float scaleX = 1f, scaleY = 1f;
            if (sourceAspect > targetAspect) scaleY = targetAspect / sourceAspect; // letterbox (bars top/bottom)
            else scaleX = sourceAspect / targetAspect;                             // pillarbox (bars left/right)

            var previousTarget = RenderTexture.active;
            RenderTexture.active = Output;
            GL.Clear(true, true, Color.black);
            GL.PushMatrix();
            GL.LoadPixelMatrix(0, Output.width, Output.height, 0);
            float drawWidth = Output.width * scaleX;
            float drawHeight = Output.height * scaleY;
            var rect = new Rect((Output.width - drawWidth) * 0.5f,
                (Output.height - drawHeight) * 0.5f, drawWidth, drawHeight);
            Graphics.DrawTexture(rect, source);
            GL.PopMatrix();
            RenderTexture.active = previousTarget;
        }

        /// <summary>Wipes the preview canvas to black (letterbox bars must never show an older frame).</summary>
        private void ClearOutputBlack()
        {
            if (Output == null) return;
            _blitted = null;
            _blits++;
            var previous = RenderTexture.active;
            RenderTexture.active = Output;
            GL.Clear(true, true, Color.black);
            RenderTexture.active = previous;
        }

        private void ReleaseImage()
        {
            // A texture that lives in the preload cache stays alive for the next cut.
            if (_imageTexture != null && !_imageCache.ContainsValue(_imageTexture))
                UnityEngine.Object.Destroy(_imageTexture);
            _imageTexture = null;
            _imageAssetId = null;
        }

        private void OnDestroy()
        {
            if (_lane != null) _lane.Dispose();
            ReleaseImage();
            foreach (var cached in _imageCache.Values)
                if (cached != null) UnityEngine.Object.Destroy(cached);
            _imageCache.Clear();
            if (Output != null) UnityEngine.Object.Destroy(Output);
            if (_black != null) UnityEngine.Object.Destroy(_black);
        }
    }
}
