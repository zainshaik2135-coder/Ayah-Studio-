using System;
using UnityEngine;
using UnityEngine.Video;

namespace AyahStudio.Media.Playback
{
    /// <summary>
    /// Editor/desktop video lane: the Unity VideoPlayer path moved verbatim out of
    /// TimelinePlayer so both platforms share one Drive contract.
    /// </summary>
    public sealed class UnityVideoLane : IVideoLaneBackend
    {
        private readonly VideoPlayer _video;
        private readonly AudioSource _videoAudio;

        private double _pendingSeek = -1;
        private long _frameSeen = -1;
        private float _stallSeconds;
        private RenderTexture _output;

        /// <summary>
        /// Set when a seek was commanded. The VideoPlayer's position updates a few frames
        /// after the assignment, so Play()/un-mute must wait for it - otherwise the sound
        /// starts from the pre-seek position while the picture is already at the target.
        /// </summary>
        private bool _seekSettling;
        private float _seekSettleSeconds;

        /// <summary>Audio-only re-alignment in flight (drift repair).</summary>
        private bool _audioResettling;
        private float _audioSettleSeconds;

        private const double SeekLandToleranceSeconds = PlaybackSync.VideoLandToleranceSeconds;
        private const double AudioSyncWindowSeconds = PlaybackSync.AudioSyncWindowSeconds;
        private const float SeekSettleTimeoutSeconds = 1.0f;
        private const float ReseekGuardSeconds = 1.5f;
        /// <summary>How long a manual seek may keep re-issuing its target before giving up.</summary>
        private const float ManualSeekTimeoutSeconds = 0.75f;
        /// <summary>Longest a standing drift repair may keep re-issuing its target, in real time.</summary>
        private const float RepairTimeoutSeconds = 0.5f;
        private double _lastSeekTarget = -1;
        private float _lastSeekSeconds = 999f;

        public UnityVideoLane(VideoPlayer video, AudioSource videoAudio)
        {
            _video = video;
            _videoAudio = videoAudio;
        }

        public void Open(string absolutePath)
        {
            _video.Stop();
            _video.url = FileUrl(absolutePath);
            _pendingSeek = -1;
            _frameSeen = -1;
            _stallSeconds = 0f;
            _seekSettling = false;
            _audioResettling = false;
            _manualSeek = false;
            _video.Prepare();
        }

        public void Close()
        {
            if (_video != null) _video.Stop();
            _pendingSeek = -1;
            _frameSeen = -1;
            _stallSeconds = 0f;
            _seekSettling = false;
            _audioResettling = false;
            _manualSeek = false;
            // A VideoPlayer-owned AudioSource keeps running when the video pauses, and an
            // external Pause() gets overridden again by the player. Stopping and muting is
            // what actually silences it; Drive unmutes on resume.
            if (_videoAudio != null)
            {
                _videoAudio.Stop();
                _videoAudio.mute = true;
            }
        }

        /// <summary>
        /// Set while a manual seek was commanded. The VideoPlayer adopts `time` a few frames later
        /// and, if it is PLAYING, may simply override the assignment with the old position. That is
        /// what swallowed seeks in the editor: the target never landed, the lane kept playing from
        /// where it was, and the preview showed a frame from a position the clock had left.
        /// </summary>
        private bool _manualSeek;
        private float _manualSeekSeconds;
        private float _manualSeekTimeout;
        private double _manualSeekTarget = -1;
        private float? _manualSeekClock;
        private float? _repairFrom;
        private float _settleClock;

        /// <summary>
        /// Forward to a manual position. Accepts a real seek at any time, including while playing:
        /// the transport only calls it with the single position the user just asked for (a scrub
        /// preview move, a release, a play edge), never as per-frame drift repair.
        /// </summary>
        public void Seek(double seconds)
        {
            _pendingSeek = seconds;
            _lastSeekTarget = seconds;
        }

        public bool Drive(bool playing, double expectedSourceTime)
        {
            if (!_video.isPrepared) return false;

            // 0. A target queued by Seek() takes the picture first: it is armed as a MANUAL seek so
            //    the loop below re-issues it until the player really adopts it.
            if (_pendingSeek >= 0)
            {
                SeekBoth(_pendingSeek);
                _lastSeekTarget = _pendingSeek;
                _manualSeek = true;
                _manualSeekTarget = _pendingSeek;
                _manualSeekSeconds = 0f;
                _manualSeekClock = null;
                _manualSeekTimeout = ManualSeekTimeoutSeconds;
                _pendingSeek = -1;
            }
            else if (PlaybackSync.ShouldCommandSeek(_video.time, expectedSourceTime, _lastSeekTarget,
                         _lastSeekSeconds, TimelinePlayer.ResyncToleranceSeconds, ReseekGuardSeconds))
            {
                // Re-seek only when the position drifted to a place we have NOT just seeked to.
                // Some players never report a position (`time` stays 0), and re-seeking those
                // every frame would hold the transport forever - the guard breaks the loop and
                // lets the clock run from the seek that was already commanded.
                SeekBoth(expectedSourceTime);
                _lastSeekTarget = expectedSourceTime;
                _lastSeekSeconds = 0f;
            }

            // 1. A manual seek must actually stick. The VideoPlayer adopts `time` a few frames after
            //    the assignment, and while it is PLAYING it can simply keep running from the old
            //    position. Re-issue the SAME target every frame until it lands, bounded by REAL
            //    time: unpacked the player would otherwise keep playing from a position the clock
            //    has left, which is the "picture breaks while the audio runs" symptom.
            bool aimed = _manualSeek;
            if (_manualSeek)
            {
                _manualSeekSeconds += Time.realtimeSinceStartup - (_manualSeekClock ?? 0f);
                _manualSeekClock = Time.realtimeSinceStartup;
                if (Math.Abs(_video.time - _manualSeekTarget) <= SeekLandToleranceSeconds ||
                    _manualSeekSeconds >= _manualSeekTimeout)
                {
                    _manualSeek = false;
                    _manualSeekClock = null;
                }
                else
                {
                    if (_video.isPlaying) _video.Pause();
                    SeekBoth(_manualSeekTarget);
                }
            }

            // 2. Standing drift repair, only once no manual seek owns the picture. It never issues a
            //    seek while it is still settling (that is the ping-pong guard) and it is bounded by
            //    real time too, so a stubborn player can never hold the transport hostage.
            if (!aimed && !_manualSeek)
            {
                bool drifting = PlaybackSync.ShouldCommandSeek(_video.time, expectedSourceTime,
                    _lastSeekTarget, _lastSeekSeconds, TimelinePlayer.ResyncToleranceSeconds,
                    ReseekGuardSeconds);
                if (drifting && _repairFrom == null) _repairFrom = Time.realtimeSinceStartup;
                if (drifting && Time.realtimeSinceStartup - _repairFrom.Value < RepairTimeoutSeconds)
                {
                    // Re-seek only when the position drifted to a place we have NOT just seeked to.
                    // Some players never report a position (`time` stays 0), and re-seeking those
                    // every frame would hold the transport forever - the guard breaks the loop and
                    // lets the clock run from the seek that was already commanded.
                    SeekBoth(expectedSourceTime);
                    _lastSeekTarget = expectedSourceTime;
                    _lastSeekSeconds = 0f;
                    _seekSettling = true;
                    _seekSettleSeconds = 0f;
                    _audioResettling = false;
                }
                else if (!drifting)
                {
                    _repairFrom = null;
                }
            }

            // The player needs a few frames to adopt a new position. Holding Play() until it
            // has is what keeps the soundtrack's first sample at the requested position
            // instead of wherever the source was left. Measured in REAL time: `unscaledDeltaTime`
            // can legitimately be 0 on some frames, and a timeout that never advances is no
            // timeout at all.
            float now = Time.realtimeSinceStartup;
            float frameSeconds = Mathf.Max(0f, now - _settleClock);
            _settleClock = now;
            _lastSeekSeconds += frameSeconds;
            bool landed = !_seekSettling || Math.Abs(_video.time - expectedSourceTime) <= SeekLandToleranceSeconds;
            if (_seekSettling)
            {
                _seekSettleSeconds += frameSeconds;
                if (landed || _seekSettleSeconds >= SeekSettleTimeoutSeconds)
                {
                    _seekSettling = false;
                    landed = true; // never hold the transport hostage for a stubborn seek
                }
            }

            if (playing && landed && !_video.isPlaying) _video.Play();
            else if (!playing && _video.isPlaying) _video.Pause();

            // The VideoPlayer does not pause its AudioSource with the video; follow the
            // transport state so a paused or seeking preview is never audible. While a seek is
            // still unconfirmed the soundtrack stays muted: better one silent moment than sound
            // from a position the picture has not reached.
            bool seekUnconfirmed = _lastSeekSeconds < SeekSettleTimeoutSeconds &&
                Math.Abs(_video.time - _lastSeekTarget) > SeekLandToleranceSeconds;
            _videoAudio.mute = !(playing && landed && !seekUnconfirmed);
            if (!playing && _videoAudio.clip != null && _videoAudio.isPlaying) _videoAudio.Stop();

            // Drift repair: a video-owned AudioSource can run ahead/behind after a seek.
            // Re-seek the audio ONLY (the picture is already correct) so the repair can
            // never move the frame the user is watching. A VideoPlayer-owned AudioSource has
            // no clip asset, so it exposes no readable time in the editor - then there is
            // nothing to measure and the video clock stays the single source of truth.
            bool audioMeasurable = _videoAudio != null && _videoAudio.clip != null;
            if (playing && landed && !_seekSettling && audioMeasurable)
            {
                double audioTime = _videoAudio.time;
                if (_audioResettling)
                {
                    _audioSettleSeconds += Time.unscaledDeltaTime;
                    if (Math.Abs(audioTime - expectedSourceTime) <= AudioSyncWindowSeconds ||
                        _audioSettleSeconds >= SeekSettleTimeoutSeconds)
                    {
                        _audioResettling = false;
                    }
                }
                else if (Math.Abs(audioTime - expectedSourceTime) > TimelinePlayer.ResyncToleranceSeconds)
                {
                    _videoAudio.time = Math.Max(0f, (float)expectedSourceTime);
                    _audioResettling = true;
                    _audioSettleSeconds = 0f;
                }
            }

            if (playing && landed)
            {
                long frame = _video.frame;
                if (frame == _frameSeen)
                {
                    _stallSeconds += Time.unscaledDeltaTime;
                    if (_stallSeconds >= StallReprepareSeconds)
                    {
                        _stallSeconds = 0f;
                        _frameSeen = -1;
                        _pendingSeek = expectedSourceTime;
                        _lastSeekTarget = -1;   // the fresh player must seek from scratch
                        _lastSeekSeconds = 999f;
                        _seekSettling = false;
                        _video.Stop();
                        _video.Prepare();
                        return false; // the clock holds until real frames flow again
                    }
                }
                else
                {
                    _frameSeen = frame;
                    _stallSeconds = 0f;
                }
            }

            return landed;
        }

        /// <summary>
        /// Moves the video AND its audio source to the same position in the same tick, so the
        /// two can never be left pointing at different moments.
        /// </summary>
        private void SeekBoth(double seconds)
        {
            double target = Math.Max(0, seconds);
            _video.time = target;
            // A VideoPlayer-owned source (no clip asset) is driven by the player itself and
            // must not be moved manually; only a real clip can be seeked here.
            if (_videoAudio != null && _videoAudio.clip != null)
                _videoAudio.time = Math.Max(0f, (float)target);
        }

        public double PositionSeconds => _video.isPrepared ? _video.time : 0;

        // The Unity VideoPlayer owns a single player instance, so there is no second
        // decoder to warm. Prefetch is a deliberate no-op here: the transport falls back
        // to Open(), which is the behaviour every Windows test already exercises.
        public void Prepare(string absolutePath) { }

        public bool HasStandby => false;

        public bool PromoteStandby(string absolutePath) => false;

        public void ClearStandby() { }

        public void ClearSeekHold()
        {
            // The editor player adopts positions a few frames after assignment; dropping the
            // settling flag lets the next requested target be commanded straight away. A manual
            // seek is released too: the transport has stopped waiting for it.
            _seekSettling = false;
            _seekSettleSeconds = 0f;
            _manualSeek = false;
        }

        public void SetRate(float rate)
        {
            if (_video != null) _video.playbackSpeed = rate;
        }

        public void SetVolume(float volume)
        {
            if (_videoAudio != null) _videoAudio.volume = volume;
        }

        public void SetOutput(RenderTexture output)
        {
            _output = output;
            if (_video != null) _video.targetTexture = output;
        }

        public void Dispose()
        {
            Close();
        }

        // Android can steal the hardware codec from a paused player; kept so the shared
        // watchdog semantics match the native lane.
        private const float StallReprepareSeconds = 1.25f;

        private static string FileUrl(string absolutePath)
        {
            try { return new Uri(absolutePath).AbsoluteUri; }
            catch (Exception) { return null; }
        }
    }
}
